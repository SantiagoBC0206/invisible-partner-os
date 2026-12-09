# Despliegue paso a paso (Español)

Esta guía deja **INVISIBLE PARTNER OS** funcionando en producción con cuentas
gratuitas. Tiempo estimado: 25–40 minutos.

## Lo que necesitas

- Cuenta en **Supabase** (gratis).
- Cuenta en **GitHub** (gratis).
- Cuenta en **GitHub** (gratis).
- Opcional: cuenta en **Cloudflare** (gratis) si prefieres Pages en lugar de GitHub Pages.
- Opcional: credenciales de API de **Hotmart** (Client ID y Client Secret).

No necesitas servidor propio ni tarjeta de crédito para empezar.

---

## 1. Crear el proyecto en Supabase

1. Entra a https://supabase.com/dashboard y pulsa **New project**.
2. Nombre: `invisible-partner-os`.
3. Región: la más cercana (por ejemplo `South America (São Paulo)`).
4. Guarda la **contraseña de la base de datos** en un lugar seguro.
5. Espera 1–2 minutos hasta que el proyecto esté listo.

Anota:

- **Project URL**: `https://<REF>.supabase.co`
- **Anon public key**: la encuentras en **Project Settings → API**.
- **Project Ref**: el identificador de la URL.

> La `anon key` es pública por diseño; la seguridad real la da RLS. La
> `service_role` **nunca** se pone en el frontend.

---

## 2. Instalar la base de datos

### Opción A — SQL Editor (la más simple, sin CLI)

1. En Supabase abre **SQL Editor → New query**.
2. Abre el archivo `supabase/install.sql` del proyecto.
3. Copia **todo** el contenido y pégalo en el editor.
4. Pulsa **Run**. Debe terminar sin errores.
5. Verifica en **Table Editor** que existan:
   `workspaces`, `creators`, `partnerships`, `products`, `sales`,
   `ledger_entries`, `settlements`, `documents`, entre otras.

El instalador crea esquema, RLS, motor financiero, reportes y datos de
demostración (la función, no los datos).

### Opción B — CLI

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push
```

---

## 3. Configurar autenticación

En **Authentication → URL Configuration**:

- **Site URL**: `https://<tu-proyecto>.pages.dev` (o tu dominio).
- **Redirect URLs**:
  - `https://<tu-proyecto>.pages.dev`
  - `https://<tu-proyecto>.pages.dev/restablecer`
  - `http://localhost:5173` (solo desarrollo)
  - `http://localhost:5173/restablecer`

En **Authentication → Providers → Email**:

- Deja **Enable email provider** activo.
- Para pruebas rápidas puedes desactivar **Confirm email**.
- Para producción configura un SMTP propio (Resend, SendGrid, Amazon SES) en
  **Authentication → Emails → SMTP Settings**.

---

## 4. Desplegar las Edge Functions

Instala la CLI si no la tienes:

```bash
npm install -g supabase
supabase login
supabase link --project-ref <PROJECT_REF>
```

Guarda los secretos:

```bash
supabase secrets set \
  HOTMART_CLIENT_ID=tu_client_id \
  HOTMART_CLIENT_SECRET=tu_client_secret \
  HOTMART_WEBHOOK_TOKEN=una_frase_larga_y_unica \
  APP_URL=https://<tu-proyecto>.pages.dev
```

Si aún no tienes Hotmart, puedes omitir las tres primeras y configurarlas luego.

Despliega:

```bash
supabase functions deploy hotmart-webhook --no-verify-jwt
supabase functions deploy hotmart-sync
supabase functions deploy fx-rates
supabase functions deploy backup-export
supabase functions deploy admin-invite
```

> `hotmart-webhook` valida su propio token `X-HOTMART-HOTTOK`; por eso se
> despliega sin JWT. Las demás exigen sesión de usuario.

También puedes usar el script incluido:

```bash
export SUPABASE_ACCESS_TOKEN=...
export SUPABASE_PROJECT_REF=...
export SUPABASE_DB_PASSWORD=...
export HOTMART_CLIENT_ID=...
export HOTMART_CLIENT_SECRET=...
export HOTMART_WEBHOOK_TOKEN=...
npm run deploy:supabase
```

---

## 5. Conectar Hotmart (opcional)

1. En Hotmart: **Herramientas → API** → crea credenciales.
2. Configura el webhook en Hotmart con la URL:

```
https://<REF>.supabase.co/functions/v1/hotmart-webhook?ws=<WORKSPACE_UUID>
```

3. Header: `X-HOTMART-HOTTOK: <HOTMART_WEBHOOK_TOKEN>`.
4. El `<WORKSPACE_UUID>` aparece en **Configuración → Conexión Hotmart** dentro
   de la app (la URL completa se puede copiar allí).

Eventos recomendados: compra aprobada, completada, reembolsada, contracargo y
cancelada. No actives “carrito abandonado”: el sistema lo ignora.

---

## 6. Publicar el frontend

### Opción A — GitHub Pages (sin Cloudflare, recomendada si ya tienes GitHub)

Requisitos: repositorio **público** (GitHub Free permite Pages en repos públicos).

1. Crea un repositorio público en GitHub, por ejemplo `invisible-partner-os`.
2. Sube el proyecto:

```bash
git init
git add .
git commit -m "INVISIBLE PARTNER OS v1.1.2"
git branch -M main
git remote add origin https://github.com/<usuario>/invisible-partner-os.git
git push -u origin main
```

3. En el repositorio: **Settings → Pages → Build and deployment → Source:
   GitHub Actions**.
4. En **Settings → Secrets and variables → Actions → Variables** crea:
   - `VITE_SUPABASE_URL` = `https://<REF>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = tu publishable/anon key
5. Ve a **Actions → Deploy GitHub Pages → Run workflow** (o haz un push a
   `main`).
6. La URL será:

```
https://<usuario>.github.io/invisible-partner-os/
```

7. En Supabase **Authentication → URL Configuration**:
   - Site URL: `https://<usuario>.github.io/invisible-partner-os/`
   - Redirect URL: `https://<usuario>.github.io/invisible-partner-os/restablecer`

El workflow calcula automáticamente el base path con el nombre del repositorio,
genera `404.html` para que las rutas de React funcionen al recargar y publica la
PWA. No necesitas Cloudflare.

### Opción B — GitHub + Cloudflare Pages

1. Crea un repositorio vacío en GitHub, por ejemplo `invisible-partner-os`.
2. Desde la carpeta del proyecto:

```bash
git init
git add .
git commit -m "INVISIBLE PARTNER OS v1.1.2"
git branch -M main
git remote add origin https://github.com/<usuario>/invisible-partner-os.git
git push -u origin main
```

3. En Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**.
4. Selecciona el repositorio.
5. Configuración de build:
   - Framework preset: **Vite**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Variable `NODE_VERSION`: `20`
6. Variables de entorno:
   - `VITE_SUPABASE_URL=https://<REF>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<anon key>`
7. **Save and Deploy**. En 2–3 minutos tendrás una URL `*.pages.dev`.

Cada push a `main` vuelve a desplegar automáticamente.

### Opción C — Subida directa con Wrangler

```bash
npm ci
npm run build
npx wrangler pages deploy dist --project-name invisible-partner-os
```

Requiere `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`. También puedes usar
`npm run deploy:pages`.

> El proyecto incluye `public/_redirects` para que las rutas de React funcionen
> al recargar y `public/_headers` con cabeceras de seguridad.

---

## 7. Primer acceso y validación

1. Abre la URL de Pages.
2. Crea tu cuenta (correo + contraseña).
3. Se crea automáticamente **Mi negocio** con cuentas y categorías.
4. Ve a **Configuración → Datos de demostración** y pulsa **Cargar demostración**.
5. Revisa **Dashboard**, **Ventas**, **Finanzas** y **Liquidaciones**.
6. Cuando termines, crea un espacio nuevo o elimina los registros demo (el
   cargador solo funciona en espacios vacíos).

### Cargar la TRM

Antes de registrar ventas en USD con base COP:

1. **Divisas → Actualizar TRM**.
2. Verifica que aparezca `USD → COP`.

Si falta una tasa, el motor bloquea la operación con un mensaje claro. Es
intencional: nunca inventa conversiones.

---

## 8. Respaldos

1. **Configuración → Descargar respaldo** para una copia manual.
2. Instala el agente Windows (`agent/README.md`).
3. Programa la tarea diaria.
4. Haz una restauración de prueba:

```powershell
python backup_agent.py restore C:\IPO-Backups\ipo-YYYYMMDDTHHMMSSZ.ipo --out C:\IPO-Restore
```

---

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---|---|---|
| La app dice “Falta conectar Supabase” | Variables de build ausentes | Configúralas en Cloudflare y vuelve a desplegar |
| Login falla con “Email not confirmed” | Confirmación activa sin SMTP | Confirma el correo o desactiva temporalmente |
| Error 401 en funciones | Falta sesión o función sin JWT | Revisa `Authorization` y `verify_jwt` |
| Error CORS | Función sin cabeceras | Redespliega la función actualizada |
| “Falta la tasa USD → COP” | No hay TRM cargada | Divisas → Actualizar TRM |
| RLS devuelve 0 filas | Usuario sin membresía | Revisa `workspace_members` o vuelve a iniciar sesión |
| El webhook responde 401 | Token distinto | Iguala `HOTMART_WEBHOOK_TOKEN` y el header |
| El agente no descarga | Usuario sin rol admin | Usa una cuenta admin del espacio |
| Página 404 al recargar | Falta `_redirects` | Verifica que `dist/_redirects` exista |

## Checklist de seguridad antes de datos reales

- [ ] Email confirmado y contraseña fuerte.
- [ ] RLS activo (lo aplica el instalador).
- [ ] `service_role` solo en Supabase, nunca en el frontend.
- [ ] `HOTMART_WEBHOOK_TOKEN` largo y único.
- [ ] Redirect URLs limitadas a tu dominio.
- [ ] Backup descargado y restaurado en un proyecto de prueba.
- [ ] Usuario `viewer` de prueba no puede escribir.
- [ ] Revisión de `Authentication → Rate Limits`.

## Costos iniciales

| Servicio | Plan | Costo |
|---|---|---|
| Supabase | Free | $0 |
| Cloudflare Pages | Free | $0 |
| GitHub | Free | $0 |
| Hotmart API | Según tu cuenta | $0 adicional |
| Dominio propio | Opcional | ~$10–15/año |

Los planes gratuitos cambian con el tiempo; revisa las cuotas antes de crecer.
