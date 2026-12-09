#!/usr/bin/env python3
"""
INVISIBLE PARTNER OS — Agente local de respaldos para Windows.

Descarga un export completo del espacio de trabajo, lo cifra con AES-256-GCM,
verifica su integridad y aplica la política de retención local.

Uso:
  python backup_agent.py init
  python backup_agent.py run
  python backup_agent.py list
  python backup_agent.py verify <archivo.ipo>
  python backup_agent.py restore <archivo.ipo> --out C:\restore

Requiere: pip install -r requirements.txt
"""
from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import json
import os
import struct
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

MAGIC = b"IPO1"
SALT_LEN = 16
NONCE_LEN = 12
KDF_ITERATIONS = 600_000
CONFIG_NAME = "backup_agent.json"
MANIFEST_NAME = "manifest.jsonl"


# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------
def config_path() -> Path:
    override = os.environ.get("IPO_AGENT_CONFIG")
    if override:
        return Path(override).expanduser()
    return Path(__file__).resolve().parent / CONFIG_NAME


def load_config(required: bool = True) -> dict[str, Any]:
    path = config_path()
    if not path.exists():
        if required:
            raise SystemExit(
                f"No existe {path}. Ejecuta 'python backup_agent.py init' y completa los datos."
            )
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def cmd_init(_: argparse.Namespace) -> None:
    target = config_path()
    if target.exists():
        raise SystemExit(f"Ya existe {target}. Edítalo o muévelo antes de reinicializar.")
    example = Path(__file__).resolve().parent / "backup_agent.example.json"
    target.write_text(example.read_text(encoding="utf-8"), encoding="utf-8")
    print(f"Plantilla creada en {target}")
    print("Completa supabase_url, anon_key, email, workspace_id y output_dir.")
    print("Define la variable de usuario IPO_BACKUP_PASSPHRASE con tu frase secreta.")


def get_passphrase(config: dict[str, Any]) -> str:
    env_name = config.get("passphrase_env", "IPO_BACKUP_PASSPHRASE")
    value = os.environ.get(env_name)
    if value:
        return value
    if sys.stdin.isatty():
        return getpass.getpass("Frase secreta de respaldo: ")
    raise SystemExit(
        f"Falta la variable de entorno {env_name}. En el Programador de tareas defínela "
        "a nivel de usuario."
    )


# ---------------------------------------------------------------------------
# Autenticación y descarga
# ---------------------------------------------------------------------------
def login(config: dict[str, Any], password: str) -> str:
    url = f"{config['supabase_url'].rstrip('/')}/auth/v1/token?grant_type=password"
    response = requests.post(
        url,
        headers={"apikey": config["supabase_anon_key"], "Content-Type": "application/json"},
        json={"email": config["email"], "password": password},
        timeout=60,
    )
    if response.status_code >= 400:
        raise SystemExit(f"Login falló ({response.status_code}): {response.text}")
    return response.json()["access_token"]


def download_dump(config: dict[str, Any], token: str) -> bytes:
    url = (
        f"{config['supabase_url'].rstrip('/')}/functions/v1/backup-export"
        f"?ws={config['workspace_id']}"
    )
    response = requests.get(
        url,
        headers={"Authorization": f"Bearer {token}", "apikey": config["supabase_anon_key"]},
        timeout=600,
    )
    if response.status_code >= 400:
        raise SystemExit(f"Exportación falló ({response.status_code}): {response.text}")
    return response.content


# ---------------------------------------------------------------------------
# Cifrado
# ---------------------------------------------------------------------------
def derive_key(passphrase: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=KDF_ITERATIONS)
    return kdf.derive(passphrase.encode("utf-8"))


def encrypt(data: bytes, passphrase: str) -> bytes:
    salt = os.urandom(SALT_LEN)
    nonce = os.urandom(NONCE_LEN)
    ciphertext = AESGCM(derive_key(passphrase, salt)).encrypt(nonce, data, MAGIC)
    return MAGIC + salt + nonce + ciphertext


def decrypt(blob: bytes, passphrase: str) -> bytes:
    if not blob.startswith(MAGIC):
        raise SystemExit("El archivo no tiene el formato IPO1 esperado.")
    salt = blob[len(MAGIC):len(MAGIC) + SALT_LEN]
    nonce = blob[len(MAGIC) + SALT_LEN:len(MAGIC) + SALT_LEN + NONCE_LEN]
    ciphertext = blob[len(MAGIC) + SALT_LEN + NONCE_LEN:]
    return AESGCM(derive_key(passphrase, salt)).decrypt(nonce, ciphertext, MAGIC)


# ---------------------------------------------------------------------------
# Retención
# ---------------------------------------------------------------------------
def parse_stamp(name: str) -> datetime | None:
    try:
        return datetime.strptime(name.split("-")[1].split(".")[0], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    except (IndexError, ValueError):
        return None


def apply_retention(out_dir: Path, config: dict[str, Any]) -> list[Path]:
    files = sorted(out_dir.glob("ipo-*.ipo"), reverse=True)
    if not files:
        return []

    now = datetime.now(timezone.utc)
    keep: set[Path] = set()
    daily_cutoff = now - timedelta(days=int(config.get("retention_days", 14)))
    weekly: dict[tuple[int, int], Path] = {}
    monthly: dict[tuple[int, int], Path] = {}

    for file in files:
        stamp = parse_stamp(file.name)
        if stamp is None:
            continue
        if stamp >= daily_cutoff:
            keep.add(file)
        week = stamp.isocalendar()[:2]
        weekly.setdefault(week, file)
        monthly.setdefault((stamp.year, stamp.month), file)

    for week_files in sorted(weekly.values(), key=lambda p: p.name, reverse=True)[: int(config.get("weekly_weeks", 8))]:
        keep.add(week_files)
    for month_file in sorted(monthly.values(), key=lambda p: p.name, reverse=True)[: int(config.get("monthly_months", 12))]:
        keep.add(month_file)

    removed = [file for file in files if file not in keep]
    for file in removed:
        file.unlink(missing_ok=True)
        file.with_suffix(".sha256").unlink(missing_ok=True)
    return removed


# ---------------------------------------------------------------------------
# Comandos
# ---------------------------------------------------------------------------
def cmd_run(args: argparse.Namespace) -> None:
    config = load_config()
    out_dir = Path(config["output_dir"]).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)

    password = os.environ.get("IPO_SUPABASE_PASSWORD")
    if not password:
        if not sys.stdin.isatty():
            raise SystemExit("Define IPO_SUPABASE_PASSWORD para ejecución programada.")
        password = getpass.getpass("Contraseña de Supabase: ")

    passphrase = get_passphrase(config)
    print("Autenticando…")
    token = login(config, password)
    print("Descargando export completo…")
    dump = download_dump(config, token)

    # Validación mínima antes de cifrar
    try:
        parsed = json.loads(dump)
    except json.JSONDecodeError as exc:
        raise SystemExit(f"El export no es JSON válido: {exc}")
    if parsed.get("format") != "invisible-partner-os/v1":
        raise SystemExit("Formato de export desconocido; no se guarda la copia.")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    target = out_dir / f"ipo-{stamp}.ipo"
    blob = encrypt(dump, passphrase)
    target.write_bytes(blob)
    digest = hashlib.sha256(blob).hexdigest()
    target.with_suffix(".sha256").write_text(digest, encoding="utf-8")

    rows = sum(len(rows) for rows in parsed.get("tables", {}).values())
    manifest = {
        "file": target.name,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "bytes": len(blob),
        "sha256": digest,
        "rows": rows,
        "workspace_id": config["workspace_id"],
    }
    with (out_dir / MANIFEST_NAME).open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(manifest, ensure_ascii=False) + "\n")

    removed = apply_retention(out_dir, config)
    print(f"Respaldo creado: {target} ({len(blob):,} bytes, {rows:,} filas)")
    print(f"SHA-256: {digest}")
    if removed:
        print(f"Retención: {len(removed)} archivo(s) antiguo(s) eliminado(s).")
    if args.verify:
        verify_file(target, passphrase)


def verify_file(path: Path, passphrase: str) -> None:
    blob = path.read_bytes()
    sidecar = path.with_suffix(".sha256")
    if sidecar.exists():
        expected = sidecar.read_text(encoding="utf-8").strip()
        actual = hashlib.sha256(blob).hexdigest()
        if expected != actual:
            raise SystemExit("El SHA-256 no coincide: el archivo está corrupto o fue alterado.")
    data = decrypt(blob, passphrase)
    parsed = json.loads(data)
    if parsed.get("format") != "invisible-partner-os/v1":
        raise SystemExit("El contenido descifrado no es un respaldo IPO válido.")
    print(f"OK: {path.name} descifra correctamente y contiene {len(parsed.get('tables', {}))} tablas.")


def cmd_verify(args: argparse.Namespace) -> None:
    config = load_config()
    verify_file(Path(args.file), get_passphrase(config))


def cmd_restore(args: argparse.Namespace) -> None:
    config = load_config()
    source = Path(args.file)
    out_dir = Path(args.out).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    data = decrypt(source.read_bytes(), get_passphrase(config))
    parsed = json.loads(data)
    for table, rows in parsed.get("tables", {}).items():
        (out_dir / f"{table}.json").write_text(
            json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    (out_dir / "restore_manifest.json").write_text(
        json.dumps(
            {
                "source": source.name,
                "restored_at": datetime.now(timezone.utc).isoformat(),
                "tables": {name: len(rows) for name, rows in parsed.get("tables", {}).items()},
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Restauración extraída en {out_dir}. Revisa los JSON antes de importar.")


def cmd_list(_: argparse.Namespace) -> None:
    config = load_config()
    out_dir = Path(config["output_dir"]).expanduser()
    files = sorted(out_dir.glob("ipo-*.ipo"), reverse=True)
    if not files:
        print("No hay respaldos locales.")
        return
    for file in files:
        size = file.stat().st_size
        print(f"{file.name}  {size:>12,} bytes")


def main() -> None:
    parser = argparse.ArgumentParser(description="Agente local de respaldos de INVISIBLE PARTNER OS")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("init", help="Crea la plantilla de configuración").set_defaults(func=cmd_init)

    run = sub.add_parser("run", help="Descarga, cifra y aplica retención")
    run.add_argument("--verify", action="store_true", help="Verifica el archivo recién creado")
    run.set_defaults(func=cmd_run)

    verify = sub.add_parser("verify", help="Verifica integridad y descifrado")
    verify.add_argument("file")
    verify.set_defaults(func=cmd_verify)

    restore = sub.add_parser("restore", help="Extrae un respaldo a una carpeta")
    restore.add_argument("file")
    restore.add_argument("--out", required=True)
    restore.set_defaults(func=cmd_restore)

    sub.add_parser("list", help="Lista respaldos locales").set_defaults(func=cmd_list)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
