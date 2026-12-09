## 1.1.2 — Correcciones de integración Hotmart

- Recuperación de eventos webhook previamente fallidos; duplicados ya procesados se reconocen sin repetir asientos.
- Normalización de Purchase Webhook V2 y Sales History; el precio total utiliza `purchase.full_price` cuando está disponible.
- Reconocimiento del estado `PARTIALLY_REFUNDED` sin inventar el importe devuelto.
- Nuevo tratamiento contable acumulativo de reembolsos verificados; cancelaciones no generan devoluciones automáticas y las comisiones no se acreditan sin importe verificado.
- Sincronización histórica por `transaction_status` y paginación `page_info.next_page_token`.
- Ajuste del flujo OAuth a los parámetros documentados y eliminación del parámetro `basic` redundante.
- Pruebas unitarias de normalización de eventos Hotmart.

# Changelog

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
