# Changelog

## 2.0.2 — 2026-12-10

### Correcciones críticas de integridad

- Cancelar o anular una venta reversa `sale_income`, `platform_fee` y
  `affiliate_fee`; dashboard, reportes y `settlement_preview` excluyen la venta.
- Las ventas eliminadas conservan `deleted_at` como lápida y una sincronización
  con el mismo `external_id` no las reactiva.
- `record_settlement_payment` usa comparación enum segura y el pago histórico de
  liquidaciones vuelve a funcionar. Se permite repagar después de anular el pago.
- Cada reembolso parcial genera un evento con su fecha real; los reportes
  mensuales ya no acumulan todos los reembolsos en el primer mes.
- La cola offline envía un UUID de operación y el servidor evita duplicados en
  gastos y movimientos.
- `admin-invite` preinserta `authorized_emails` antes de crear el usuario Auth.
- Supabase Auth local queda con registro desactivado; se añade script para
  desactivarlo en producción mediante Management API.

### Seguridad y calidad

- Pruebas RLS/roles con claims JWT reales para viewer, operator y workspaces
  aislados; pruebas de regresión pgTAP para anulación, reembolsos, pagos,
  invitaciones e idempotencia.
- Confirmación del asistente con transición atómica `pending → executing`.
- CORS configurable con `ALLOWED_ORIGINS`/`APP_URL` y CSP en Cloudflare Pages.
- Auditoría explícita de cartera, obligaciones y pagos.
- Fuente de respaldo para cotizaciones FX y alertas de caída de ingresos y
  sincronización fallida en el dashboard.
- Gestión visible de sesiones: dispositivo actual y cierre de las demás sesiones.
- Vitest excluye `e2e/**`; CI ejecuta validadores de base, build y E2E.

## 2.0.1 — 2026-12-10

### Integración de la base oficial 1.1.2

- Se incorpora el estado `partially_refunded` y el campo acumulado
  `refund_cents` de la versión 1.1.2, con migración 0011 aislada para el enum.
- Hotmart reconoce `PARTIALLY_REFUNDED`, usa `full_price` como valor bruto y no
  inventa el importe del reembolso cuando el webhook no lo entrega.
- El libro financiero registra únicamente el incremento acumulado del reembolso,
  por lo que reintentos y conciliaciones no duplican movimientos.
- Dashboard y liquidaciones restan el importe parcial real, no el valor bruto
  completo de la venta.
- `install-2.0.sql` aplica 0011 + 0012 en transacciones separadas para bases
  1.1.x existentes.
- Invitaciones privadas y exportación de respaldos incorporan las correcciones
  de validación y paginación de 1.1.2.

## 2.0.0 — 2026-12-10

### Acceso y experiencia

- Registro público deshabilitado con autorización previa por correo y trigger
  `handle_new_user`; invitaciones privadas con roles.
- Login y recuperación de contraseña rediseñados, con mostrar/ocultar contraseña,
  estados de carga y mensajes claros.
- Tema claro/oscuro/sistema persistente, sin recarga y aplicado a toda la app.
- Barra lateral inteligente con auto-ocultado, pin y botón móvil.
- Denominación “Sistema Operativo de Socio Invisible” y búsqueda global Ctrl/Cmd+K.

### Módulos nuevos

- Cartera de inversiones sin broker: posiciones, compra, venta, dividendos,
  comisiones, precio manual, valoración y P&L realizado/no realizado.
- Pagos y obligaciones con pagos parciales, vencimiento, anulación y reverso.
- Se retira Liquidaciones de la navegación; las rutas antiguas redirigen a Pagos.
- Hotmart multicuenta con credenciales cifradas y webhook por conexión.
- Asistente de IA con consultas, preparación y confirmación de acciones.
- Export completo, restauración en workspace nuevo y agente Windows AES-256-GCM.
- PWA con caché de consultas en IndexedDB y cola offline de gastos e ingresos.

### Finanzas

- Eliminación segura con verificación de dependencias, archivado y auditoría.
- Reembolsos parciales y totales con trazabilidad en el libro.
- Anulación de ventas, gastos y operaciones de cartera mediante reverso.
- Comprobantes de pago con numeración y anulación automática.
- Adjuntos privados de comprobantes de gastos.
- Cotizaciones de mercado y cruces automáticos a la moneda base.
- Estado de antigüedad de tasas y valoraciones en el dashboard.
- Numeración documental por workspace y datos de marca en la impresión.

### Calidad

- TypeScript estricto sin errores.
- Migraciones 0011 y 0012 validadas en PGlite (instalación completa, incremental y flujos).
- `npm audit --omit=dev` sin vulnerabilidades.
- Actualización a React Router 7.18.7.

## 1.1.1 — 2026-12-07

### Seguridad

- Se revocó el acceso público a funciones internas del motor (`ensure_account`,
  `post_sale_ledger`, `convert_cents`, `fx_rate_lookup`, `user_has_verified_mfa`
  y helpers de permisos). Solo quedan expuestas las RPC de negocio autorizadas.

### Despliegue

- Soporte completo para **GitHub Pages** sin Cloudflare: base path automático,
  `404.html` para rutas SPA y workflow `.github/workflows/deploy-pages.yml`.
- Iconos y manifest PWA adaptados al subdirectorio del repositorio.
- Redirección de recuperación de contraseña con el base path correcto.

## 1.1.0 — 2026-12-07

### Añadido

- Instalador único `supabase/install.sql` para pegar en el SQL Editor.
- Datos de demostración desde **Configuración** (2 creadores, 2 asociaciones, 4 productos, 60 ventas, gastos y liquidación pagada).
- Hitos de fondeo Hotmart: pendiente, liquidada, retirada y recibida en banco.
- Autenticación de dos factores (TOTP) con exigencia de sesión AAL2 en RLS.
- Scripts `deploy:supabase` y `deploy:pages`.
- Cabeceras de seguridad para Cloudflare Pages (`_headers`).
- Guía de despliegue en español (`docs/DEPLOY_ES.md`).

### Mejorado

- El dashboard convierte productos y asociaciones a la moneda correcta.
- Se bloquean liquidaciones solapadas y la edición directa de ventas/gastos.
- Los porcentajes de asociación solo cambian mediante una nueva versión.
- Se limpia la caché de la API al cerrar sesión.

## 1.0.0 — 2026-12-06

Primera versión completa del producto portable.

### Añadido

- Autenticación, recuperación de contraseña y onboarding automático de workspace.
- Roles owner/admin/operator/viewer con RLS en 19 tablas.
- Creadores con redes sociales y estados.
- Asociaciones con capital, porcentajes y versionado de condiciones.
- Productos con ID Hotmart, precio, moneda y override de reparto.
- Ventas manuales, CSV, webhook y sincronización Hotmart.
- Bandeja de revisión y reclasificación.
- Libro financiero inmutable con reversos y auditoría.
- Cuentas multidivisa, transferencias y gastos deducibles.
- Motor de liquidaciones con snapshot, aprobación, pago y comprobante.
- Divisas históricas, TRM automática y conversor.
- Documentos internos imprimibles.
- Dashboard con ROI, ROAS, margen, ticket, reembolsos y alertas.
- PWA instalable y cola offline de gastos.
- Export completo y agente Windows cifrado.
- Documentación de arquitectura, reglas financieras, seguridad, respaldos y pruebas.

### Seguridad

- `service_role` solo en Edge Functions.
- Webhook validado por token.
- Libro financiero bloqueado contra UPDATE/DELETE.
- Idempotencia por `event_id` y `external_id`.

### Limitaciones conocidas

- Facturación electrónica DIAN no incluida.
- Offline limitado a consulta y gastos.
- La API de Hotmart debe validarse con credenciales reales.
