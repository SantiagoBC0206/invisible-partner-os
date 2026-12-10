# Estado del roadmap funcional 2.0

**Versión:** 2.0.2
**Fecha:** 2026-12-10
**Alcance:** roadmap de 19 fases (0–18) del documento maestro.

Leyenda:

- ✅ Implementado y validado en el código o en pruebas automatizadas.
- ⚠️ Implementado con una limitación explícita.
- ⛔ Fuera de alcance por definición del propio roadmap.

---

## Etapa I — Fundación y experiencia

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 0. Reglas del negocio | ✅ | Moneda base, datos fiscales, país, zona horaria, locale, marca, prefijo documental, participación en bps, capital, deducibilidad, reglas de conversión y borrado seguro. | Migraciones `0011`–`0013`; `workspaces`, `app_settings`, `partnership_versions`, `safe_delete`; pruebas PGlite. |
| 1. Acceso y usuarios | ✅ | Login rediseñado, recuperación, 2FA TOTP, cierre global y de otras sesiones, invitaciones privadas, roles owner/admin/operator/viewer, eventos de seguridad. Sin registro público. | `LoginPage`, `ResetPasswordPage`, `MfaGate`, `admin-invite` con preautorización, `handle_new_user`, RLS con JWT reales. |
| 2. Workspace | ✅ | Multiworkspace, datos generales, moneda, zona horaria, preferencias, notificaciones, logo y color, cambio entre espacios. | `WorkspaceProvider`, `SettingsPage`, migración 0012. |
| 3. Interfaz y UX | ✅ | Sistema visual unificado, modo claro/oscuro/sistema, barra lateral inteligente con pin y móvil, búsqueda global Ctrl/Cmd+K, traducción “Sistema Operativo de Socio Invisible”, estados de carga/vacío/error. | `theme.tsx`, `layout.tsx`, `GlobalSearch.tsx`, `index.html`, `tailwind.config.ts`. |

## Etapa II — Núcleo empresarial

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 4. Creadores | ✅ | CRUD, estados, contacto, redes, historial de asociaciones/ventas, archivo y borrado seguro con dependencias. | `CreatorsPage`, `CreatorDetailPage`, `safe_delete`. |
| 5. Asociaciones | ✅ | Participaciones, capital, moneda, fechas, versiones inmutables, rentabilidad, archivo y borrado seguro. | `PartnershipsPage`, `PartnershipDetailPage`, `partnership_versions`. |
| 6. Productos | ✅ | Tipos, asociación, creador, ID Hotmart, precio, moneda, override de reparto, historial y borrado seguro. | `ProductsPage`, `products`, `safe_delete`. |

## Etapa III — Operación comercial

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 7. Hotmart | ✅ | Múltiples conexiones por workspace, credenciales cifradas con PGP, webhook por conexión, sync por rango, historial de sincronizaciones, deduplicación, reembolsos/contracargos/cancelaciones y conciliación por hitos de fondos. | `hotmart-sync`, `hotmart-webhook`, `hotmart_connections`, `sync_runs`, `hotmart_events`. |
| 8. Ventas | ✅ | Manual, CSV, webhook, filtros, exportación, cupones, reembolsos totales y parciales, contracargos, cancelaciones, revisión de desconocidas, historial y anulación/borrado seguro. | `SalesPage`, `register_sale`, `register_sale_refund`, `reassign_sale`, `sales_classification_guard`, `safe_delete`. |

## Etapa IV — Administración financiera

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 9. Centro financiero | ✅ | Cuentas multidivisa, ingresos, gastos con comprobante adjunto, aportes, transferencias, cartera de acciones, pagos y obligaciones. | `FinancePage`, `InvestmentsPage`, `PaymentsPage`, bucket privado `receipts`, RPCs de 0012. |
| 9.5. Cartera | ✅ | Carteras, activos, compras, ventas, dividendos, comisiones, precio manual, valoración, P&L realizado/no realizado y vencimiento de valoración. Sin broker. | `portfolio_positions`, `register_portfolio_transaction`, `update_portfolio_price`, `void_portfolio_transaction`. |
| 10. Motor financiero | ✅ | Libro inmutable, asientos automáticos, reversos, ajustes, saldos por cuenta/moneda, consolidación, auditoría y bloqueo de duplicados. | `0003_financial_engine.sql`, triggers, `reverse_ledger_entry`, `account_balances`. |
| 11. Pagos y obligaciones | ✅ | Pagos totales/parciales, anticipos, vencimientos, comprobante PDF del pago, anulación con reverso, protección contra doble pago. Apartado de liquidaciones eliminado de la navegación. | `payables`, `payments`, `pay_payable`, `void_payment`; rutas `/liquidaciones` redirigen a `/pagos`. |
| 12. Divisas | ✅ | TRM oficial, cotizaciones de mercado, cruces a moneda base, caché, reintentos, historial, vigencia y alertas de antigüedad. | `fx-rates`, `fx_rate_status`, `useFxAuto`, `fx.ts`. |

## Etapa V — Documentos e inteligencia

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 13. Documentos | ⚠️ | Facturas internas, cotizaciones, recibos, contratos, conceptos, impuestos, notas, asociaciones, numeración por workspace, estados, logo/color, impresión y PDF del navegador. | `DocumentsPage`, `DocumentPrintPage`, `set_document_number`. Limitación: una plantilla visual corporativa, sin editor libre de plantillas. |
| 14. Dashboard | ✅ | Ventas, ingresos, utilidad, gastos, inversiones, cartera, disponible, por cobrar/pagar, margen, ROI, ROAS, ticket, reembolsos, evolución, comparativos, top productos y alertas. | `DashboardPage`, `dashboard_summary`, alertas de tasas y valoraciones. |

## Etapa VI — Asistente

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 15. Asistente IA | ✅ | Widget flotante, historial, contexto de pantalla, consultas en español, preparación y confirmación de ventas, gastos, ingresos, cartera, pagos, clasificación y documentos. LLM opcional con clave cifrada. | `AssistantWidget`, `assistant/index.ts`, `assistant_actions`. |

El asistente:

- respeta RLS y roles porque usa el cliente del usuario;
- exige confirmación antes de ejecutar;
- no paga ni transfiere sin confirmación;
- no compra acciones reales;
- registra la acción en auditoría;
- no recibe credenciales de Hotmart.

## Etapa VII — Multidispositivo

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 16. PWA y offline | ✅ | Instalable, responsive, caché de consultas en IndexedDB y Workbox, indicador de conexión, cola offline de gastos e ingresos, reintentos y sincronización al volver. | `vite.config.ts`, `offline.ts`, `queryClient.ts`, `OfflineBanner`. |

## Etapa VIII — Respaldos

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 17. Respaldos | ✅ | Export completo, descarga, restauración en workspace nuevo, verificación de integridad, agente Windows AES-256-GCM, retención e instrucciones. | `backup-export`, `backup-restore`, `agent/backup_agent.py`. |

Los respaldos automáticos se programan con el Programador de tareas de Windows;
no hay un cron en la nube.

## Etapa IX — Calidad

| Fase | Estado | Implementación | Evidencia |
|---|---|---|---|
| 18. Correcciones y lanzamiento | ⚠️ | TypeScript estricto, migraciones validadas en PGlite, pruebas funcionales de los flujos críticos, RLS con claims JWT, reversos, tombstones, reembolsos por periodo, idempotencia offline, CSP/CORS y build reproducible. | `npm run typecheck`, `npm run db:validate`, pgTAP y CI. La aceptación final en producción la ejecuta el operador con [`ACCEPTANCE.md`](ACCEPTANCE.md). |

---

## Exclusiones confirmadas

| Elemento | Estado |
|---|---|
| Registro público de usuarios | ⛔ Deshabilitado por diseño. |
| Broker de inversiones | ⛔ No conectado. Estructura preparada. |
| Cotizaciones en tiempo real | ⛔ Precio manual con fecha y fuente. |
| Facturación electrónica DIAN | ⛔ Integración externa independiente. |
| Pagos o transferencias automáticas | ⛔ Solo registro y confirmación humana. |

---

## Validación ejecutada

| Prueba | Resultado |
|---|---|
| `tsc -b --force` | ✅ Sin errores |
| Instalación completa 0001–0013 en PGlite | ✅ |
| Instalación incremental 0011 + 0012 + 0013 sobre 0001–0010 | ✅ |
| Bootstrap privado y bloqueo de registro | ✅ |
| Venta + libro + comisiones | ✅ |
| Reembolso parcial + reembolso total | ✅ |
| Venta Hotmart desconocida → revisión → reclasificación | ✅ |
| Cartera, precio manual y P&L | ✅ |
| Obligación, pago parcial y anulación | ✅ |
| Comprobante de pago emitido y anulado | ✅ |
| Cifrado/descifrado de credenciales Hotmart | ✅ |
| Numeración documental | ✅ |
| Borrado seguro con archivado | ✅ |
| Estado y antigüedad de tasas FX | ✅ |
| Anulación de venta y resync sin resurrección | ✅ |
| Pago, anulación y repago de liquidación | ✅ |
| Reembolsos parciales atribuidos por mes | ✅ |
| Idempotencia de gastos y movimientos offline | ✅ |
| Invitación preautorizada antes de crear Auth user | ✅ |
| RLS viewer/operator/workspace ajeno con claims JWT | ✅ |
| Auditoría de cartera, obligaciones y pagos | ✅ |
| Typecheck de Edge Functions (transpilación) | ✅ |
| `vite build` | ⚠️ No ejecutable en el contenedor de autoría por restricción `noexec`; Cloudflare Pages lo ejecuta en cada despliegue. |
