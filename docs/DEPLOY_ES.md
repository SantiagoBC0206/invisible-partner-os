# Despliegue de Invisible Partner OS 2.0.2

Esta guía actualiza una instalación existente (1.1.x) que ya está conectada a
GitHub y publicada en Cloudflare Pages. También sirve para una instalación nueva.

Al terminar tendrás:

- Base de datos con las migraciones `0011`, `0012` y `0013` aplicadas.
- Edge Functions de la versión 2.0.2 desplegadas.
- Frontend reconstruido en Cloudflare Pages.
- Acceso privado, cartera, pagos, asistente y respaldos operativos.

> **Antes de empezar:** confirma que la app publicada sigue usando la misma URL
> y la misma clave pública de Supabase. Si cambiaste o rotaste las claves, el
> frontend debe reconstruirse con la clave nueva. Una clave revocada produce
> `Invalid API key` y no es un problema de RLS ni de contraseña.

---

## 0. Resumen de archivos que intervienen

| Archivo / función | Para qué sirve |
|---|---|
| `supabase/install-2.0.2.sql` | Aplica las correcciones de auditoría sobre una base 2.0.1. **No borra datos.** |
| `supabase/install-2.0.sql` | Actualiza una base 1.1.x a 2.0. **No borra datos.** |
| `supabase/install.sql` | Instalación completa desde cero. |
| `supabase/functions/assistant` | Asistente de IA y ejecución confirmada de acciones. |
| `supabase/functions/backup-restore` | Restaura un respaldo en un workspace nuevo. |
| `supabase/functions/backup-export` | Genera el export completo. |
| `supabase/functions/hotmart-sync` | Sincroniza ventas por conexión. |
| `supabase/functions/hotmart-webhook` | Recibe eventos de Hotmart (sin JWT). |
| `supabase/functions/fx-rates` | TRM oficial y cotizaciones de mercado. |
| `supabase/functions/admin-invite` | Invita o agrega usuarios autorizados. |

---

## 1. Aplicar la base de datos

### Caso A1 — base en 2.0.1

1. Abre **Supabase → SQL Editor → New query**.
2. Copia completo `supabase/install-2.0.2.sql`.
3. Ejecuta y confirma `Success. No rows returned`.

Verifica:

```sql
select to_regclass('public.sale_refund_events') as refund_events,
       to_regclass('public.offline_operations') as offline_operations;
-- Ambos deben tener valor
```

### Caso A2 — ya tienes datos y la app funcionaba en 1.1.x

1. Abre **Supabase → SQL Editor → New query**.
2. Abre `supabase/install-2.0.sql` y copia **todo** el contenido.
3. Pégalo y pulsa **Run**. Incluye `0011`, `0012` y `0013`.
4. Debe terminar con `Success. No rows returned`.

La migración es idempotente en su mayoría, pero **ejecútala una sola vez**.
Incluye tres transacciones separadas (0011, 0012 y 0013): si algo falla, no deja
cambios a medias.

Verifica en el SQL Editor:

```sql
select count(*) from information_schema.tables
where table_schema = 'public'
  and table_name in ('portfolios','portfolio_assets','portfolio_transactions',
                     'payables','payments','assistant_threads','hotmart_connections');
-- Debe devolver 7

select * from fx_rate_status limit 5;
```

Si `portfolios` no existe, la app seguirá mostrando errores al abrir Inversiones
y Pagos.

### Caso B — base vacía o proyecto nuevo

1. Abre `supabase/install.sql`.
2. Pégalo completo en **SQL Editor** y ejecútalo.
3. Crea el primer usuario desde **Authentication → Users → Add user**. Ese
   primer usuario será owner de su workspace.

> Si usas la CLI: `npx supabase link --project-ref <REF>` y
> `npx supabase db push`.

---

## 2. Configurar autenticación

En **Supabase → Authentication**:

### 2.1. Desactivar registro público

**Authentication → Providers → Email**:

- Deja **Enable email provider** activo (necesario para login e invitaciones).
- Desactiva **Allow new users to sign up**.

El trigger `handle_new_user` de la migración 0012 también bloquea registros no
invitados. La desactivación del panel es una segunda barrera.

> Las invitaciones enviadas por un owner/admin con `inviteUserByEmail` siguen
> funcionando aunque el registro público esté desactivado.

También puedes desactivarlo mediante Management API:

```bash
SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=suwzxbfspfjqzhwowdit \
  npm run security:disable-signup
```

### 2.2. URLs

**Authentication → URL Configuration**:

- **Site URL**:
  `https://invisible-partner-os.pages.dev`
- **Redirect URLs** (una por línea):
  ```
  https://invisible-partner-os.pages.dev
  https://invisible-partner-os.pages.dev/restablecer
  ```
- Si tienes dominio propio, agrega también sus dos variantes.

Sin estas URLs, el enlace de recuperación de contraseña abre una página de error.

### 2.3. Correo

Para producción configura SMTP propio en **Authentication → Emails → SMTP
Settings** (Resend, SendGrid, Amazon SES o similar). El SMTP de prueba de
Supabase tiene límites muy bajos y las invitaciones pueden no llegar.

---

## 3. Desplegar las Edge Functions

Necesitas la **CLI de Supabase** y un **Personal Access Token** creado en
https://supabase.com/dashboard/account/tokens. No pegues ese token en el chat ni
lo guardes en el repositorio.

```bash
cd invisible-partner-os
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase functions deploy hotmart-webhook --no-verify-jwt
npx supabase functions deploy hotmart-sync
npx supabase functions deploy fx-rates
npx supabase functions deploy backup-export
npx supabase functions deploy backup-restore
npx supabase functions deploy admin-invite
npx supabase functions deploy assistant
```

Define la URL pública para que las invitaciones apunten al frontend y restringe CORS:

```bash
npx supabase secrets set \
  APP_URL=https://invisible-partner-os.pages.dev \
  ALLOWED_ORIGINS=https://invisible-partner-os.pages.dev
```

`ALLOWED_ORIGINS` acepta una lista separada por comas. La primera entrada se usa
como origen permitido por las funciones; añade aquí el dominio propio si lo usas.

También puedes ejecutar todo con:

```bash
SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... SUPABASE_DB_PASSWORD=... \
  CONFIRM_SUPABASE_DEPLOY=DEPLOY \
  npm run deploy:supabase
```

### 3.1. Verificar que las funciones existen

En **Supabase → Edge Functions** deben aparecer las siete funciones. Si el
asistente responde `Failed to send a request to the Edge Function`, la función
`assistant` no está desplegada o el proyecto no tiene las migraciones 0011–0013.

### 3.2. Secretos opcionales

- **Hotmart:** ya no es obligatorio configurar credenciales globales. Cada
  conexión se crea en **Configuración → Hotmart** y guarda sus credenciales
  cifradas por workspace. Las variables `HOTMART_*` solo sirven para conexiones
  antiguas con `?ws=<workspace>`.
- **IA:** la clave del proveedor se guarda desde **Configuración → IA** y se
  cifra en la base. No se configura como secreto de Edge Function.

---

## 4. Publicar el frontend en Cloudflare Pages

### 4.1. Variables de entorno

En **Cloudflare Pages → tu proyecto → Settings → Environment variables**:

```
VITE_SUPABASE_URL=https://suwzxbfspfjqzhwowdit.supabase.co
VITE_SUPABASE_ANON_KEY=<clave pública vigente>
```

La clave pública se copia de **Supabase → Project Settings → API Keys**
(`anon` o `sb_publishable_…`). No uses `service_role`.

Si la app muestra `Invalid API key`, la clave configurada en Cloudflare no
coincide con la vigente en Supabase. Cópiala de nuevo y vuelve a desplegar; no
basta con cambiar el valor si el build quedó en caché.

### 4.2. Build

En **Settings → Build & deployments**:

- Framework preset: **Vite**
- Build command: `npm run build`
- Build output directory: `dist`
- Node version: **24** (o la indicada por `.nvmrc`)

Cada push a `main` reconstruye el sitio. Si el repositorio tiene el código
anterior, reemplaza el contenido con esta entrega y haz commit.

### 4.3. Subida manual (alternativa)

Si no quieres tocar el repositorio desde la terminal:

1. Descomprime el ZIP de la entrega.
2. En GitHub, abre el repositorio conectado a Cloudflare Pages.
3. Reemplaza los archivos del proyecto (se puede arrastrar una carpeta completa
   en la web de GitHub).
4. Haz commit en `main`.

No subas `node_modules/`, `dist/` ni archivos `.env`.

---

## 5. Primer acceso y usuarios

1. Abre la URL publicada.
2. Inicia sesión con el usuario owner existente.
3. Si la base estaba vacía, el primer registro crea el workspace.
4. Para dar acceso a otra persona: **Configuración → Equipo → Invitar**.
   - Si la cuenta no existe, se envía una invitación de Supabase.
   - Si la cuenta ya existe, se habilita directamente en el workspace.
   - El rol se asigna en el mismo paso.

No existe registro público. Si alguien intenta crear una cuenta sin invitación,
el trigger lo bloquea.

---

## 6. Prueba de aceptación rápida (10–15 minutos)

Haz estas pruebas en producción, en este orden:

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Login y logout | Entra sin errores; el logout vuelve al login |
| 2 | Recuperar contraseña | Llega el correo y el enlace abre `/restablecer` |
| 3 | Cambiar tema | Claro/oscuro/sistema cambia al instante y persiste al recargar |
| 4 | Barra lateral | Se oculta, aparece al pasar por la esquina superior izquierda y se fija |
| 5 | Crear creador, asociación y producto | Se guardan y aparecen en las listas |
| 6 | Registrar venta manual | Se crea la venta y el asiento en el libro |
| 7 | Crear cartera y comprar 2 acciones | Posición visible con precio manual y P&L |
| 8 | Crear obligación y pagar parcialmente | Saldo pendiente correcto; segundo pago permitido |
| 9 | Anular el pago | El saldo vuelve y queda auditoría |
| 10 | Emitir documento | Numeración `IPO-…` y vista de impresión |
| 11 | Preguntar al asistente “¿Cuánto hemos ganado este mes?” | Respuesta con datos reales |
| 12 | Pedir “Registra un gasto de 200.000 pesos en publicidad” | Prepara la acción y pide confirmación |
| 13 | Descargar respaldo y restaurarlo | Se crea un workspace nuevo con los datos |
| 14 | Desconectar internet y registrar un gasto | Queda pendiente y se sincroniza al volver |

El detalle completo está en [`ACCEPTANCE.md`](ACCEPTANCE.md).

---

## 7. Problemas frecuentes

### `Invalid API key`

- La clave pública del build no es la vigente en Supabase.
- Revisa **Project Settings → API Keys**, copia la clave pública y actualiza la
  variable de Cloudflare Pages.
- Fuerza un nuevo deployment (no solo “Retry deployment”: cambia una variable o
  haz un commit vacío).

### `404 PGRST205` en `portfolios` o `payables`

- Las migraciones `0011` y `0012` no están aplicadas. Ejecuta `supabase/install-2.0.sql`
  (base 1.1.x) o `supabase/install-2.0.2.sql` (base 2.0.1).

### `new row violates row-level security policy`

- El usuario no tiene rol owner/admin/operator para esa operación.
- Revisa **Configuración → Equipo**.
- Si ocurre al crear el primer workspace, la base no estaba vacía y el registro
  público está bloqueado: invita al usuario desde una cuenta owner.

### El asistente no responde

- Verifica que `assistant` esté desplegada.
- Sin clave de IA, el asistente sigue respondiendo consultas deterministas y
  preparando acciones; el LLM solo mejora preguntas abiertas.
- Si la función devuelve 401, la sesión expiró: vuelve a iniciar sesión.

### El webhook de Hotmart devuelve 401

- El header `X-HOTMART-HOTTOK` debe coincidir exactamente con el token de esa
  conexión.
- La URL debe incluir `?connection=<UUID>`; no la de un workspace antiguo.

### La PWA muestra una versión vieja

- Cierra todas las pestañas, vuelve a abrir y espera la actualización automática.
- En móvil: ajustes del sitio → borrar datos del sitio, o desinstala/reinstala.

---

## 8. Respaldos

### Export manual

**Configuración → Respaldos → Descargar respaldo**. Genera un JSON con todas las
tablas del workspace.

### Restauración

**Configuración → Respaldos → Restaurar**. Crea un **workspace nuevo** y remapea
todas las referencias. No modifica el workspace original.

No se restauran por seguridad:

- miembros y roles,
- credenciales de Hotmart,
- claves de IA,
- registros de auditoría,
- correos autorizados.

Los archivos binarios de comprobantes adjuntos tampoco se copian (solo su
referencia histórica); vuelve a subirlos en el workspace restaurado si los
necesitas.

### Agente Windows

Carpeta `agent/`:

```powershell
pip install -r requirements.txt
python backup_agent.py init
python backup_agent.py run
python backup_agent.py verify <archivo.ipo>
python backup_agent.py restore <archivo.ipo> --out C:\restore
```

Programa `python backup_agent.py run` en el Programador de tareas de Windows para
respaldos automáticos. El archivo se cifra con AES-256-GCM y se verifica antes de
guardarse.

---

## 9. Checklist final

- [ ] `install-2.0.2.sql` (o `install-2.0.sql` para 1.1.x) ejecutado sin errores.
- [ ] Registro público desactivado.
- [ ] Site URL y Redirect URLs configuradas.
- [ ] SMTP propio configurado (recomendado).
- [ ] Siete Edge Functions desplegadas y redesplegadas tras 2.0.2.
- [ ] `APP_URL` y `ALLOWED_ORIGINS` definidos.
- [ ] Cloudflare Pages con las variables correctas y build en `dist`.
- [ ] Login, tema, sidebar y búsqueda probados.
- [ ] Venta, cartera, pago, documento y asistente probados.
- [ ] Respaldo descargado y restaurado en un workspace de prueba.
