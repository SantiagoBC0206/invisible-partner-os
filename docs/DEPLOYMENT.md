# Despliegue

## 1. Supabase

1. Crea un proyecto en https://supabase.com (plan Free).
2. Instala la CLI: `npm i -g supabase` o usa `npx supabase`.
3. Vincula el proyecto:

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push --remote
```

4. Verifica en **Authentication → Providers** que Email esté habilitado.
5. En **Authentication → URL Configuration** agrega la URL de producción y
   `https://tu-dominio/restablecer` como redirect permitido.

### Secretos de Edge Functions

```bash
npx supabase secrets set \
  HOTMART_CLIENT_ID=... \
  HOTMART_CLIENT_SECRET=... \
  HOTMART_WEBHOOK_TOKEN=... \
  APP_URL=https://tu-dominio.com
```

`HOTMART_WORKSPACE_ID` es opcional si el webhook siempre recibe `?ws=<uuid>`.

### Funciones

```bash
npx supabase functions deploy hotmart-webhook --no-verify-jwt
npx supabase functions deploy hotmart-sync
npx supabase functions deploy fx-rates
npx supabase functions deploy backup-export
npx supabase functions deploy admin-invite
```

`hotmart-webhook` valida su propio token (`X-HOTMART-HOTTOK`), por eso se
despliega sin JWT. Las demás exigen sesión de usuario.

## 2. Frontend en Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- Node version: 20
- Variables:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_APP_ENV=production`

Configura una regla SPA para que todas las rutas sirvan `index.html`
(Cloudflare Pages ya lo hace con `_redirects`; el proyecto incluye
`public/_redirects` con `/* /index.html 200`).

## 3. Checklist de producción

- [ ] Migraciones aplicadas sin errores.
- [ ] RLS activo en todas las tablas (ver `docs/SECURITY.md`).
- [ ] Usuario propietario creado y correo confirmado.
- [ ] Al menos una tasa USD→COP cargada antes de registrar ventas en USD.
- [ ] Webhook de Hotmart apuntando a `.../functions/v1/hotmart-webhook?ws=<uuid>`.
- [ ] Token del webhook coincide con el header configurado en Hotmart.
- [ ] Respaldo manual descargado y restaurado en un entorno de prueba.
- [ ] Agente Windows programado y verificado.
- [ ] `npm run build` y `npm test` en verde.

## 4. Costos

Plan Free de Supabase: 500 MB de base de datos, 1 GB de storage, 2 Edge
Functions concurrentes. Cloudflare Pages Free: 500 builds/mes y ancho de banda
ilimitado para sitios estáticos. Los límites pueden cambiar; revisa los planes
antes de crecer.
