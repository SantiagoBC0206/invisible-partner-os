# Correcciones de auditoría 2.0.2

Implementación del plan P0, P1 y P2 solicitado sobre Invisible Partner OS
2.0.1. La migración es `supabase/migrations/0013_audit_fixes.sql` y el parche
para producción es `supabase/install-2.0.2.sql`.

## P0 — Bloqueantes corregidos

| Problema | Corrección | Evidencia |
|---|---|---|
| Cancelar/anular no reversaba la venta | `update_sale_status`, `register_sale` y `safe_delete` llaman a `reverse_sale_ledger`; reportes y liquidación excluyen canceladas/eliminadas | `scripts/validate-audit-fixes.mjs` |
| Venta eliminada reaparecía al sincronizar | `register_sale` respeta `deleted_at` y el estado cancelado como lápida | Prueba de resync |
| `pay_settlement` fallaba por enum | Trigger compara `old.status is distinct from 'paid'`; se retiró el índice que impedía repagar tras anular | Prueba pago → anulación → repago |
| Invitaciones nuevas fallaban | `admin-invite` hace upsert en `authorized_emails` antes de `inviteUserByEmail` y revierte si el envío falla | Prueba de trigger con preautorización |
| Reembolsos parciales mal atribuidos | Tabla `sale_refund_events` con un evento por asiento y fecha real | Enero/febrero separados |
| Reintentos offline duplicaban | Cola envía `operationId`; RPC usan `offline_operations` con clave única | Doble llamada con el mismo UUID |
| CI rojo | `vitest.config.ts` excluye `e2e/**`; pgTAP actualizado; CI ejecuta validadores, build y E2E | `.github/workflows/ci.yml` |

## P1 — Antes de certificar

- RLS y roles probados con claims JWT para viewer, operator y workspace ajeno.
- Auditoría explícita en cartera, activos, operaciones, obligaciones y pagos.
- CSP en Cloudflare Pages y CORS restringido por `ALLOWED_ORIGINS`/`APP_URL`.
- Validación de pertenencia al workspace en las RPC financieras y escritura
  directa revocada en cartera, obligaciones y pagos.
- Confirmación atómica de acciones del asistente con estado `executing`.
- Aceptación real en producción: pendiente de ejecución del operador porque
  requiere las credenciales de Supabase, Cloudflare, Hotmart sandbox, SMTP y los
  dispositivos móviles.

## P2 — Mejoras

- Alertas de última sincronización Hotmart fallida y caída de ingresos.
- Fuente de respaldo `api.frankfurter.app` para divisas.
- Gestión visible de sesiones: dispositivo actual, cierre de las demás y cierre
  global.
- Documentación, changelog, estado del roadmap, guía de despliegue y checklist de
  aceptación actualizados.

## Validación local ejecutada

```bash
node scripts/build-install-sql.mjs
node scripts/validate-full-install.mjs
node scripts/validate-functional.mjs
node scripts/validate-audit-fixes.mjs
node ./node_modules/typescript/bin/tsc -b --force
```

La compilación de Vite y Playwright depende de binarios nativos que el entorno
de autoría no puede lanzar; CI y Cloudflare Pages los ejecutan con un entorno
normal.

## Pasos externos obligatorios

1. Ejecutar `supabase/install-2.0.2.sql` en Supabase SQL Editor.
2. Redesplegar `admin-invite`, `assistant`, `fx-rates` y las funciones que usan
   `_shared/http.ts`.
3. Definir `ALLOWED_ORIGINS` y confirmar `APP_URL`.
4. Desactivar el registro público con `npm run security:disable-signup` o en el
   panel de Supabase Auth.
5. Publicar el frontend 2.0.2 en Cloudflare Pages.
6. Ejecutar `docs/ACCEPTANCE.md` en producción, incluida la restauración real.

Descripción sugerida para el repositorio de GitHub:

> Invisible Partner OS — Sistema Operativo de Socio Invisible: plataforma
> privada para administrar negocios digitales, creadores, ventas, finanzas,
> inversiones, documentos y respaldos con Supabase, React y Cloudflare Pages.
