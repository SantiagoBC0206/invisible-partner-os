# INVISIBLE PARTNER OS

**Digital Business & Partnership Management Platform**

Centro de control privado para administrar negocios digitales basados en
asociaciones con creadores: catálogo, ventas de Hotmart, finanzas, liquidaciones,
divisas, documentos, respaldos y analítica ejecutiva.

Aplicación PWA construida con **React + TypeScript + Vite + Tailwind**, backend
**Supabase** (PostgreSQL, Auth, RLS, Edge Functions) y un **agente Python** para
respaldos locales en Windows.

---

## Qué incluye

| Módulo | Estado |
|---|---|
| Autenticación, recuperación de contraseña, roles y RLS | ✅ |
| Creadores con ficha, redes y contactos | ✅ |
| Asociaciones con porcentajes, capital y versionado de condiciones | ✅ |
| Productos con ID de Hotmart, precio y override de reparto | ✅ |
| Ventas manuales, importación CSV, webhook y sincronización Hotmart | ✅ |
| Bandeja de revisión para ventas no identificables | ✅ |
| Libro financiero inmutable con reversos y cuentas multidivisa | ✅ |
| Gastos, inversiones, ingresos y aportes de capital | ✅ |
| Motor de liquidaciones reproducible con aprobación, pago y comprobante | ✅ |
| Divisas con tasas históricas y conversor | ✅ |
| Documentos internos con impresión/PDF | ✅ |
| Dashboard con ROI, ROAS, margen, punto de equilibrio y alertas | ✅ |
| PWA instalable + cola offline para gastos | ✅ |
| Export completo y agente Windows con cifrado AES-256-GCM | ✅ |
| Facturación electrónica DIAN | ⛔ Integración externa separada (no incluida) |

---

## Inicio rápido (local)

Requisitos: Node 20+, Docker (para Supabase local), Python 3.11+.

```bash
npm install
cp .env.example .env
npx supabase start
npx supabase db reset
```

Copia los valores que imprime `supabase start` en `.env`:

```env
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<anon key>
```

```bash
npm run dev
```

Abre http://localhost:5173, crea una cuenta y tu espacio de trabajo se crea
automáticamente con cuentas y categorías por defecto.

### Edge Functions locales

```bash
cp supabase/.env.local.example supabase/.env.local
npx supabase functions serve --env-file supabase/.env.local
```

---

## Despliegue

Guía completa en español: [`docs/DEPLOY_ES.md`](docs/DEPLOY_ES.md).
Incluye **GitHub Pages** (sin Cloudflare) y Cloudflare Pages.

Instalador único de base de datos: `supabase/install.sql` (generado con
`npm run db:install-sql`). Scripts: `npm run deploy:supabase` y
`npm run deploy:pages`.

Resumen:

1. Crear proyecto en Supabase y aplicar migraciones (`npx supabase db push`).
2. Configurar secretos de Edge Functions.
3. Desplegar funciones (`npx supabase functions deploy`).
4. Publicar el frontend en Cloudflare Pages con `npm run build` y `dist/`.

Variables del frontend: solo `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
La `service_role` **nunca** va al navegador.

---

## Scripts

| Comando | Función |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Typecheck + build de producción |
| `npm test` | Pruebas unitarias (Vitest) |
| `npm run e2e` | Pruebas Playwright |
| `npm run db:reset` | Recrea la base local con migraciones |
| `npm run db:types` | Genera tipos desde Supabase local |
| `npm run functions:deploy` | Despliega todas las Edge Functions |

---

## Estructura

```
src/
  components/        Sistema de diseño y layout
  features/          Módulos por dominio
  lib/               Supabase, API tipada, dinero, CSV, offline
  types/             Modelos de dominio
supabase/
  migrations/        Esquema, RLS, motor financiero, reportes
  functions/         Hotmart, TRM, respaldos, invitaciones
agent/               Agente Python para Windows
docs/                Documentación del proyecto
tests/               Pruebas unitarias
e2e/                 Pruebas de extremo a extremo
```

## Principios

1. **Precisión:** dinero en centavos enteros; porcentajes en puntos base.
2. **Trazabilidad:** libro inmutable, auditoría por fila y versiones de contrato.
3. **Servidor primero:** ningún cálculo financiero vive solo en el frontend.
4. **Resiliencia:** export completo, cifrado local y restauración probada.
5. **Costo cero:** Supabase Free + Cloudflare Pages Free.

## Licencia

Privado. Uso exclusivo del operador.
