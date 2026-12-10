# Estado del desarrollo

**Versión:** 2.0.2
**Fecha:** 2026-12-10
**Estado:** Código de correcciones completo y validado localmente. Pendiente
aplicar `install-2.0.2.sql`, redesplegar las Edge Functions afectadas,
desactivar el registro público en Supabase Auth y reconstruir Cloudflare Pages
con las credenciales del operador.

## Qué está incluido

| Área | Evidencia |
|---|---|
| Base de datos | Migraciones 0001–0013; instalador completo, incremental 2.0 y parche 2.0.2. |
| Backend | 7 Edge Functions: Hotmart webhook, Hotmart sync, FX, backup export, backup restore, admin invite y asistente. |
| Frontend | 18 pantallas + sistema de diseño, tema, sidebar inteligente, búsqueda global y PWA. |
| Agente | Script Python con AES-256-GCM, retención, verificación y restauración. |
| Pruebas | TypeScript estricto, Vitest, Playwright y validadores PGlite. |
| Documentación | Despliegue, arquitectura, reglas financieras, seguridad, respaldos, aceptación y estado del roadmap. |

## Pendiente para producción

1. **Aplicar `supabase/install-2.0.2.sql`** en el proyecto Supabase actual.
2. **Redesplegar las Edge Functions afectadas** (`admin-invite`, `assistant`,
   `fx-rates` y las que usan CORS).
3. **Configurar Auth**: registro público desactivado, Site URL, Redirect URLs y
   `ALLOWED_ORIGINS`.
4. **Actualizar las variables de Cloudflare Pages** y reconstruir.
5. **Ejecutar la aceptación** de [`ACCEPTANCE.md`](ACCEPTANCE.md) en producción.
6. **Programar el agente Windows** y probar una restauración real.

## Validación ejecutada en la entrega

| Prueba | Resultado |
|---|---|
| TypeScript (`tsc -b --force`, modo estricto) | ✅ Sin errores |
| `validate-full-install.mjs` (instalación desde cero) | ✅ |
| `validate-functional.mjs` (flujos críticos) | ✅ |
| `validate-audit-fixes.mjs` (anulación, reembolsos, pagos, offline, RLS) | ✅ |
| Bootstrap privado y bloqueo de registro | ✅ |
| Venta + libro + comisiones | ✅ |
| Reembolso parcial y total | ✅ |
| Venta Hotmart desconocida → revisión → reclasificación | ✅ |
| Cartera, precio manual y P&L | ✅ |
| Obligación, pago parcial y anulación | ✅ |
| Comprobante de pago emitido y anulado | ✅ |
| Cifrado/descifrado de credenciales Hotmart | ✅ |
| Numeración documental | ✅ |
| Borrado seguro con archivado | ✅ |
| Estado y antigüedad de tasas FX | ✅ |
| Pago y repago de liquidaciones | ✅ |
| Reembolsos por mes real | ✅ |
| Idempotencia offline | ✅ |
| Invitaciones nuevas preautorizadas | ✅ |
| RLS/roles con claims JWT | ✅ |
| CSP/CORS y confirmación atómica del asistente | ✅ |
| Typecheck de Edge Functions (transpilación) | ✅ |
| `npm audit --omit=dev` | ✅ 0 vulnerabilidades de producción |
| `vite build` | ⚠️ No ejecutable en el contenedor de autoría por restricción `noexec`; Cloudflare Pages lo ejecuta. |

## Limitaciones conocidas

- **Cotizaciones de acciones:** manuales, con fecha y fuente; no hay proveedor en
  vivo ni broker conectado (así lo define el roadmap).
- **DIAN:** no incluida; es una integración externa opcional.
- **Plantillas de documentos:** una plantilla corporativa con logo, color y datos
  del workspace; no hay editor libre de plantillas.
- **Offline:** cola de gastos e ingresos y lectura de consultas en caché; no se
  editan ventas offline.
- **Respaldos automáticos:** se programan con el Programador de tareas de
  Windows; no hay cron en la nube.
- **Build local:** el entorno de autoría no permite ejecutar binarios nativos
  (esbuild). GitHub Actions y Cloudflare Pages sí pueden.

## Registro de pruebas

| Fecha | Prueba | Resultado | Responsable |
|---|---|---|---|
| 2026-12-10 | Validación SQL, funcional, auditoría y RLS PGlite | ✅ | Agente |
| 2026-12-10 | TypeScript estricto | ✅ | Agente |
| — | Build de producción en Cloudflare | Pendiente | Operador |
| — | Aceptación funcional en producción | Pendiente | Operador |
