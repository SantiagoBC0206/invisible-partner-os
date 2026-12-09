# Agente local de respaldos (Windows)

Descarga el export completo del espacio de trabajo, lo cifra con AES-256-GCM y
aplica retención local. El descifrado solo ocurre en tu equipo; la frase secreta
nunca viaja a Supabase.

## Instalación

```powershell
cd agent
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python backup_agent.py init
```

Edita `backup_agent.json`:

- `supabase_url` y `supabase_anon_key`: Project Settings → API.
- `email`: cuenta dedicada con rol **admin** en el espacio de trabajo.
- `workspace_id`: aparece en la URL de la aplicación o en Configuración.
- `output_dir`: por ejemplo `C:\IPO-Backups`.

Define las credenciales como variables de usuario (no en el archivo):

```powershell
setx IPO_SUPABASE_PASSWORD "tu-contraseña"
setx IPO_BACKUP_PASSPHRASE "frase-secreta-larga-y-unica"
```

Cierra y abre la terminal para que las variables estén disponibles.

## Ejecución manual

```powershell
python backup_agent.py run --verify
python backup_agent.py list
python backup_agent.py verify C:\IPO-Backups\ipo-20260115T030000Z.ipo
```

## Programar cada 24 horas

1. Abre **Programador de tareas** → **Crear tarea básica**.
2. Nombre: `IPO Backup`.
3. Desencadenador: **Diariamente**, 03:00.
4. Acción: **Iniciar un programa**.
   - Programa: `C:\...\agent\.venv\Scripts\python.exe`
   - Argumentos: `backup_agent.py run --verify`
   - Iniciar en: `C:\...\agent`
5. Marca **Ejecutar aunque el usuario no haya iniciado sesión**.
6. En **Condiciones**, desmarca “Iniciar solo si el equipo está conectado a la red eléctrica” si es un portátil.

## Restauración controlada

```powershell
python backup_agent.py restore C:\IPO-Backups\ipo-20260115T030000Z.ipo --out C:\IPO-Restore
```

El comando **no** escribe en la base de datos: extrae los JSON para revisión y
carga controlada. Una copia que nunca se ha restaurado no cuenta como estrategia
de recuperación verificada; haz una prueba trimestral.

## Retención

- Diaria: 14 días.
- Semanal: se conserva el primer respaldo de cada semana, 8 semanas.
- Mensual: se conserva el primero de cada mes, 12 meses.

Los límites se configuran en `retention_days`, `weekly_weeks` y `monthly_months`.
