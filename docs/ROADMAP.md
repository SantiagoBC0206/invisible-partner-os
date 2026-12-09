# Roadmap y estado

Estado de las 19 fases del roadmap maestro en la versión **1.0.0** de este
repositorio.

Leyenda: ✅ implementado · 🟡 parcial / requiere configuración externa · ⛔ fuera
de alcance de esta entrega.

## ETAPA I — Fundación

| Fase | Estado | Qué se entregó |
|---|---|---|
| 0. Planificación | ✅ | `REQUIREMENTS.md`, `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `FINANCIAL_RULES.md`, `HOTMART_INTEGRATION.md`, `BACKUP_POLICY.md`, `TESTING.md`, este roadmap |
| 1. Infraestructura | ✅ | Vite + React + TS, Supabase config, instalador único, `.env.example`, scripts de despliegue |
| 2. Seguridad y autenticación | ✅ | Auth, recuperación, 2FA TOTP con AAL2, roles, RLS, auditoría, eventos de seguridad |
| 3. Sistema visual | ✅ | Tailwind, componentes reutilizables, layout responsive, estados vacíos/carga/error, modo oscuro del sidebar |

## ETAPA II — Núcleo empresarial

| Fase | Estado | Qué se entregó |
|---|---|---|
| 4. Creadores | ✅ | CRUD, ficha, redes, contacto, estado, búsqueda |
| 5. Asociaciones | ✅ | Condiciones, porcentajes, capital, versiones, vigencia, moneda |
| 6. Productos | ✅ | Catálogo, tipos, precios, ID Hotmart, override de reparto, lanzamiento |

## ETAPA III — Operación comercial

| Fase | Estado | Qué se entregó |
|---|---|---|
| 7. Hotmart | 🟡 | Webhook idempotente con recuperación de eventos fallidos, sincronización OAuth por estados, mapeo V2 y conciliación de reembolsos parciales. Requiere credenciales y prueba en sandbox/cliente |
| 8. Ventas | ✅ | Historial, filtros, estados, reembolsos, contracargos, comisiones, cupones, CSV, bandeja de revisión e hitos de fondeo Hotmart |
| 9. Centro financiero | ✅ | Ingresos, gastos, inversiones, cuentas multidivisa, transferencias, cuentas por pagar |

## ETAPA IV — Inteligencia financiera

| Fase | Estado | Qué se entregó |
|---|---|---|
| 10. Motor financiero | ✅ | Libro inmutable, reversos, saldos, conciliación por referencia, auditoría |
| 11. Liquidaciones | ✅ | Reglas por asociación y producto, gastos, recuperación de capital, aprobación, pago, comprobante, bloqueo anti-doble-pago |
| 12. Divisas | ✅ | Tasas históricas, TRM automática, conversor, política de tasas |
| 13. Documentos | 🟡 | Facturas internas, cotizaciones, recibos, comprobantes, contratos, PDF por impresión. DIAN queda como integración externa |

## ETAPA V — Multidispositivo y resiliencia

| Fase | Estado | Qué se entregó |
|---|---|---|
| 14. Dashboard e inteligencia | ✅ | KPIs, ROI, ROAS, margen, ticket, reembolsos, serie mensual, top productos, asociaciones, alertas |
| 15. PWA y offline | 🟡 | Instalable, caché de consultas, cola offline de gastos, banner de conexión. No hay edición offline de ventas |
| 16. Respaldos | ✅ | Export completo, agente Windows cifrado AES-256-GCM, retención, verificación, restauración a JSON, política documentada |

## ETAPA VI — Lanzamiento

| Fase | Estado | Qué se entregó |
|---|---|---|
| 17. Seguridad avanzada | 🟡 | RLS, auditoría, secretos fuera del frontend, revisión de dependencias pendiente de ejecutar en tu entorno |
| 18. QA y lanzamiento | 🟡 | Pruebas unitarias y E2E incluidas; checklist de aceptación documentado. La ejecución y firma final corresponden al operador |

## Funcionalidades transversales

| Característica | Estado |
|---|---|
| Auditoría desde el inicio | ✅ |
| Seguridad y RLS | ✅ |
| Diseño responsive | ✅ |
| Pruebas automatizadas | ✅ base incluida |
| Documentación | ✅ |
| Control de versiones | ✅ estructura lista |
| Manejo de errores | ✅ toasts + bloques de error |
| Respaldo | ✅ |
| Monitoreo | 🟡 Supabase Logs + `sync_runs` + `security_events` |
| Migraciones | ✅ |

## Hitos

| Hito | Fases | Estado |
|---|---|---|
| 1. Foundation | 0–3 | ✅ |
| 2. Business Core | 4–6 | ✅ |
| 3. Hotmart | 7–8 | 🟡 credenciales |
| 4. Financial Core | 9–12 | ✅ |
| 5. Management | 13–14 | 🟡 DIAN externa |
| 6. Resilient Platform | 15–16 | 🟡 offline parcial |
| 7. Production | 17–18 | 🟡 auditoría final |

## Decisiones abiertas del cliente (Fase 0)

1. ¿Hotmart liquida en cuenta del operador o de los creadores?
   - El sistema asume saldo Hotmart del operador y paga al creador desde una
     cuenta del workspace. Si Hotmart paga directo al creador, usa el estado de
     fondeo y registra solo la comisión del operador.
2. ¿Los porcentajes se calculan sobre utilidad después de todos los gastos?
   - Implementado: después de gastos deducibles y recuperación de capital. Los
     gastos no deducibles no afectan el reparto.
3. ¿Las cuentas bancarias se administran en la app?
   - Implementado con cuentas, saldos y movimientos; la conciliación bancaria
     automática no está incluida.

Estas decisiones están parametrizadas y se pueden cambiar por asociación.
