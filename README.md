# INVISIBLE PARTNER OS 2.0.2

**Sistema Operativo de Socio Invisible** — plataforma privada para administrar
negocios digitales, creadores, asociaciones, productos, ventas, finanzas,
inversiones, documentos y respaldos desde un solo lugar.

Aplicación PWA construida con **React + TypeScript + Vite + Tailwind**, backend
**Supabase** (PostgreSQL, Auth, RLS y Edge Functions) y un **agente Python**
opcional para respaldos locales cifrados en Windows.

- **Repositorio:** el que tengas conectado a Cloudflare Pages.
- **Producción de referencia:** https://invisible-partner-os.pages.dev
- **Versión:** 2.0.2 · esquema de base `0011` + `0012` + `0013_audit_fixes.sql`

---

## Novedades de la versión 2.0

- Registro público deshabilitado: solo entran correos autorizados por un owner/admin.
- Login y recuperación de contraseña rediseñados, con mostrar/ocultar contraseña.
- Modo claro, oscuro y automático según el sistema, persistente y sin recarga.
- Barra lateral inteligente que se oculta y aparece al acercar el cursor; se puede
  fijar abierta y tiene botón dedicado en móvil.
- Búsqueda global (Ctrl/Cmd + K) en creadores, productos, ventas y documentos.
- Cartera de inversiones en activos financieros **sin broker**: posiciones,
  compras, ventas, dividendos, precio manual y P&L realizado/no realizado.
- Pagos y obligaciones con pagos parciales, vencimientos, anulación y reverso.
- Eliminación segura con verificación de dependencias, archivado y auditoría.
- Hotmart multicuenta: una conexión independiente por workspace, credenciales
  cifradas y webhook propio por conexión.
- Asistente de IA con herramientas reales: consulta y **prepara** operaciones;
  el usuario confirma antes de ejecutar. Nunca compra acciones reales ni paga
  sin confirmación.
- Divisas automáticas: TRM oficial USD/COP, cotizaciones de mercado, cruces a la
  moneda base, historial y estado de antigüedad de cada tasa.
- Respaldos: export completo, restauración en un workspace nuevo y agente Windows
  con AES-256-GCM.
- PWA con caché de consultas y cola offline para gastos e ingresos.

### Correcciones 2.0.2

- Anular o cancelar una venta ahora reversa ingreso, comisión de plataforma y
  comisión de afiliado; los reportes y liquidaciones excluyen la venta.
- Una venta eliminada queda como lápida y no reaparece en una sincronización.
- Pago de liquidaciones históricas corregido, incluido el repago tras anular el
  pago anterior.
- Reembolsos parciales atribuidos al mes real de cada evento.
- Idempotencia de la cola offline mediante UUID de operación.
- Invitaciones nuevas preautorizan el correo antes de crear la cuenta Auth.
- RLS y roles probados con claims JWT; auditoría de cartera, obligaciones y pagos.
- CSP, CORS restringido, confirmación atómica del asistente y fuente FX de respaldo.

> El detalle de cumplimiento por fase está en
> [`docs/ROADMAP_STATUS.md`](docs/ROADMAP_STATUS.md).

---

## Módulos

| Módulo | Estado |
|---|---|
| Acceso privado, recuperación, 2FA, sesiones y roles | ✅ |
| Workspaces aislados con moneda, país, zona horaria y marca | ✅ |
| Creadores, asociaciones versionadas y productos | ✅ |
| Ventas manuales, CSV, Hotmart multicuenta y bandeja de revisión | ✅ |
| Cuentas, ingresos, gastos, aportes, transferencias y libro inmutable | ✅ |
| Cartera de acciones con valoración manual | ✅ (sin broker ni cotización en vivo) |
| Pagos, obligaciones y pagos parciales | ✅ |
| Divisas automáticas (TRM + mercado) | ✅ |
| Documentos internos con numeración, impresión y PDF del navegador | ✅ |
| Dashboard, alertas, ROI, ROAS, margen y comparativos | ✅ |
| Asistente de IA con confirmación de acciones | ✅ (requiere clave de IA opcional) |
| PWA instalable y trabajo offline | ✅ gastos/ingresos + lectura en caché |
| Respaldos cifrados y restauración | ✅ |
| Facturación electrónica DIAN | ⛔ integración externa independiente |
| Conexión a broker de inversiones | ⛔ fuera de alcance en esta etapa |

---

## Inicio rápido (local)

Requisitos: Node 24 (ver `.nvmrc`), Docker (para Supabase local) y, opcionalmente, Python 3.11+.

```bash
npm install
cp .env.example .env
npx supabase start
npx supabase db reset
```

Copia en `.env` la URL y la clave pública que imprime `supabase start`:

```env
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<anon key>
```

```bash
npm run dev
```

En una base vacía, crea el primer usuario desde **Authentication → Users → Add
user** (o con el mecanismo privado de administración). Ese usuario crea su
workspace con cuentas y categorías iniciales. A partir de ahí, cualquier alta
debe pasar por una invitación desde **Configuración → Equipo**.

### Edge Functions locales

```bash
cp supabase/.env.local.example supabase/.env.local
npx supabase functions serve --env-file supabase/.env.local --no-verify-jwt
```

---

## Despliegue

Guía completa y actualizada: [`docs/DEPLOY_ES.md`](docs/DEPLOY_ES.md).

Resumen para una base que ya está en 2.0.1:

1. Ejecutar `supabase/install-2.0.2.sql` en **Supabase → SQL Editor**.
2. Desplegar las Edge Functions (`assistant`, `backup-restore`, etc.).
3. Configurar `APP_URL`, `ALLOWED_ORIGINS`, la Site URL y las Redirect URLs de Auth.
4. Reconstruir Cloudflare Pages con `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_ANON_KEY`.

Para una base 1.1.x, usar `supabase/install-2.0.sql`.
Si la base está vacía, usar el instalador completo `supabase/install.sql`.

**Nunca** pongas la `service_role` ni la contraseña de la base en el frontend.

---

## Scripts

| Comando | Función |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Typecheck + build de producción |
| `npm run typecheck` | Verificación de TypeScript |
| `npm test` | Pruebas unitarias (Vitest) |
| `npm run e2e` | Pruebas Playwright |
| `npm run db:install-sql` | Regenera `install.sql`, `install-2.0.sql` e `install-2.0.2.sql` |
| `npm run db:validate` | Valida instalación, flujos funcionales, auditoría y RLS en PGlite |
| `npm run functions:deploy` | Despliega todas las Edge Functions |
| `npm run deploy:supabase` | Migraciones, secretos y funciones |
| `npm run deploy:pages` | Build y publicación directa en Cloudflare Pages |
| `npm run security:disable-signup` | Desactiva el registro público vía Management API |

---

## Estructura

```
src/
  components/        Sistema de diseño, layout y navegación
  features/          Módulos por dominio
  lib/               Supabase, API tipada, dinero, CSV, FX, offline y tema
  types/             Modelos de dominio
supabase/
  migrations/        Esquema, RLS, motor financiero, reportes y correcciones 2.0.2
  functions/         Hotmart, FX, respaldos, invitaciones y asistente
  install-2.0.sql    Actualización para bases 1.1.x
  install-2.0.2.sql  Correcciones de auditoría para bases 2.0.1
  install.sql        Instalación completa desde cero
agent/               Agente Python de respaldos para Windows
docs/                Guía de despliegue, estado y aceptación
e2e/                 Pruebas de extremo a extremo
```

---

## Principios

1. **Precisión:** dinero en centavos enteros; porcentajes en puntos base.
2. **Trazabilidad:** libro inmutable, auditoría por fila y versiones de acuerdo.
3. **Servidor primero:** las reglas financieras viven en PostgreSQL.
4. **Aislamiento:** RLS por workspace en todas las tablas de negocio.
5. **Corrección segura:** se revierte y se audita; no se borra historia financiera.
6. **Costo controlado:** Supabase Free + Cloudflare Pages Free son suficientes
   para empezar.

## Licencia

Privado. Uso exclusivo del operador.
