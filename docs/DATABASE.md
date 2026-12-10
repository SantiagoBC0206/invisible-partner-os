# Base de datos

## Diagrama entidad-relación

```mermaid
erDiagram
  profiles ||--o{ workspace_members : "pertenece"
  workspaces ||--o{ workspace_members : "tiene"
  workspaces ||--o{ creators : "contiene"
  creators ||--o{ partnerships : "firma"
  partnerships ||--o{ partnership_versions : "versiona"
  partnerships ||--o{ products : "agrupa"
  products ||--o{ sales : "genera"
  partnerships ||--o{ sales : "atribuye"
  sales }o--|| financial_accounts : "afecta"
  financial_accounts ||--o{ ledger_entries : "registra"
  workspaces ||--o{ expenses : "gasta"
  partnerships ||--o{ expenses : "deduce"
  partnerships ||--o{ settlements : "liquida"
  settlements ||--o{ settlement_lines : "detalla"
  settlements ||--o{ documents : "comprobante"
  workspaces ||--o{ fx_rates : "tasa"
  workspaces ||--o{ audit_log : "audita"
```

## Tablas principales

| Tabla | Propósito | Notas |
|---|---|---|
| `workspaces` | Espacio de trabajo | Moneda base, datos legales |
| `workspace_members` | Roles por usuario | owner/admin/operator/viewer |
| `creators` | Creadores | JSON de redes sociales |
| `partnerships` | Acuerdos | Shares en bps, capital, moneda |
| `partnership_versions` | Condiciones históricas | Una vigente por asociación |
| `products` | Catálogo | `hotmart_product_id` único por workspace |
| `sales` | Ventas | `net_cents` generado; unique por fuente+externo |
| `hotmart_events` | Idempotencia de webhooks | unique (workspace, event_id) |
| `sync_runs` | Historial de sincronización | estados y contadores |
| `financial_accounts` | Cuentas | Saldo inicial + movimientos |
| `ledger_entries` | Libro financiero | Inmutable; reversos |
| `expenses` | Gastos/inversiones | Vínculo al asiento contable |
| `settlements` | Liquidaciones | Snapshot JSON del cálculo |
| `settlement_lines` | Detalle por producto | Reparto congelado |
| `fx_rates` | Tasas históricas | unique por par/fuente/fecha |
| `documents` | Documentos internos | Consecutivo automático |
| `audit_log` | Auditoría | before/after en JSON |
| `security_events` | Eventos de seguridad | exportaciones, invitaciones |
| `sale_refund_events` | Eventos individuales de reembolso | Fecha real y asiento |
| `offline_operations` | Idempotencia de reintentos | Clave por workspace + UUID |
| `portfolios` / `portfolio_assets` | Cartera manual | Sin broker |
| `portfolio_transactions` | Operaciones de cartera | Escritura solo por RPC |
| `payables` / `payments` | Obligaciones y pagos | Escritura solo por RPC |

## Convenciones monetarias

- `*_cents`: `bigint` en unidades menores. `97.50 USD` → `9750`.
- `*_bps`: puntos base. `40%` → `4000`.
- `fx_rate`: unidades de la moneda destino por 1 de la origen.
- `base_amount_cents`: valor convertido a la moneda base del workspace en el
  momento del asiento.

## Vistas

- `account_balances`: saldo por cuenta = saldo inicial + entradas − salidas.
  Usa `security_invoker` para respetar RLS.

## Funciones clave

| Función | Entrada | Salida |
|---|---|---|
| `register_sale` | workspace, producto, estado, montos | UUID venta |
| `update_sale_status` | venta, nuevo estado | — |
| `reassign_sale` | venta, producto | — |
| `import_sales` | workspace, array JSON | conteos y errores |
| `create_expense` | datos del gasto + `p_operation_id` | UUID |
| `register_movement` | cuenta, dirección, tipo, monto + `p_operation_id` | UUID asiento |
| `post_transfer` | cuentas, monto, tasa | UUID grupo |
| `reverse_ledger_entry` | asiento, motivo | UUID reverso |
| `settlement_preview` | asociación, desde, hasta | JSON completo |
| `create_settlement` | asociación, desde, hasta | UUID borrador |
| `approve_settlement` | id | — |
| `pay_settlement` | id, cuenta, referencia, fecha | UUID asiento |
| `void_settlement` | id, motivo | — |
| `dashboard_summary` | workspace, desde, hasta | JSON KPIs |
| `create_workspace` | nombre, moneda | UUID |
| `seed_demo_data` | workspace | resumen JSON |
| `update_sale_funding` | venta, estado, fecha | — |

## Migraciones

| Archivo | Contenido |
|---|---|
| `0001_schema.sql` | Enums, tablas, índices, triggers, onboarding |
| `0002_rls.sql` | Políticas RLS, helpers, vista de saldos |
| `0003_financial_engine.sql` | Libro, ventas, gastos, liquidaciones |
| `0004_reporting.sql` | Dashboard, creación de workspace, grants |
| `0005_collaboration.sql` | Versiones de asociación, reclasificación |
| `0006_grants.sql` | Grants explícitos de API y bloqueo de escritura financiera directa |
| `0007_demo.sql` | Datos de demostración |
| `0008_funding.sql` | Hitos de fondeo Hotmart |
| `0009_mfa.sql` | Exigencia de AAL2 para usuarios con 2FA |
| `0010_hardening.sql` | Endurecimiento de funciones y permisos |
| `0011_partial_refund_status.sql` | Agrega el estado `partially_refunded` al enum de ventas en una transacción aislada |
| `0012_roadmap_v2.sql` | Acceso privado, cartera, pagos, borrado seguro, Hotmart multicuenta, asistente, branding, FX de mercado, reembolsos parciales y bucket de comprobantes |
| `0013_audit_fixes.sql` | Reversos de venta, tombstones, reembolsos por periodo, idempotencia offline, auditoría de cartera/pagos, RLS y confirmación atómica |

Regla: todo cambio de esquema se hace con una migración nueva; nunca se edita
una migración ya aplicada en producción.
