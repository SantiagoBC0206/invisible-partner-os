# Estado del desarrollo

**Versión:** 1.1.2
**Fecha:** 2026-12-07
**Estado:** Correcciones Hotmart preparadas; pendientes de validación local, migraciones 0011–0012 y pruebas de integración con credenciales del operador.

## Evidencia incluida

| Área | Evidencia |
|---|---|
| Base de datos | 12 migraciones SQL con esquema, RLS, motor, reportes, hardening y conciliación de reembolsos |
| Backend | 5 Edge Functions (Hotmart webhook, sync, TRM, backup, invite) |
| Frontend | 13 pantallas + sistema de diseño + PWA |
| Agente | Script Python con cifrado, retención y restauración |
| Pruebas | Vitest + Playwright configurados; se añadieron pruebas del normalizador Hotmart |
| Documentación | 11 documentos técnicos y funcionales |

## Pendiente para producción

1. **Crear proyecto Supabase** y aplicar migraciones.
2. **Configurar credenciales Hotmart** y validar el payload real.
3. **Cargar TRM** antes de operar en USD.
4. **Desplegar frontend** en Cloudflare Pages.
5. **Crear usuario propietario** y confirmar correo.
6. **Programar agente Windows** y probar restauración.
7. **Auditoría final** de RLS con un usuario viewer.
8. **Prueba de aceptación** de los 9 recorridos del roadmap.

## Validación ejecutada en la entrega

| Prueba | Resultado |
|---|---|
| TypeScript (`tsc -b`, modo estricto) | ✅ Sin errores |
| Instalador único `install.sql` (0001–0012) | Generado; no ejecutado contra producción |
| Onboarding automático (workspace, cuentas, categorías) | ✅ |
| Conversión USD→COP y error por tasa faltante | ✅ |
| Venta aprobada: ingreso + comisiones en el libro | ✅ |
| Bandeja de revisión y reclasificación | ✅ |
| Liquidación 40/60 con gastos y recuperación (ejemplo del roadmap) | ✅ 2.800 / 4.200 |
| Reparto por producto sin pérdida por redondeo | ✅ |
| Aprobación, pago, comprobante y bloqueo de doble pago | ✅ |
| Reembolso y reverso de asientos | ✅ |
| Inmutabilidad del libro (UPDATE bloqueado) | ✅ |
| Aislamiento RLS entre dos usuarios | ✅ |
| Datos de demostración completos (60 ventas, liquidación pagada) | ✅ |
| 2FA: AAL1 bloqueado y AAL2 permitido con factor verificado | ✅ |
| Funciones internas no ejecutables por anon/authenticated | ✅ |
| Build base path para GitHub Pages | ✅ Configurado y verificado con TypeScript |
| Hito de fondos Hotmart | ✅ |
| Cambio de porcentajes solo por versión | ✅ |
| Bloqueo de liquidaciones solapadas | ✅ |
| Edge Functions (transpilación sintáctica TS) | ✅ 8 archivos del paquete base; revisión actual Hotmart pendiente de ejecución Deno |
| Tailwind (compilación del CSS) | ✅ |
| `vite build` y Vitest de esta revisión | ⚠ No ejecutados: la instalación de dependencias no pudo completarse en el entorno de autoría. Ejecutar `npm.cmd ci`, `npm.cmd run typecheck`, `npm.cmd test` y `npm.cmd run build` en Windows antes de desplegar. |

## Registro de pruebas

| Fecha | Prueba | Resultado | Responsable |
|---|---|---|---|
| — | Build de producción | Pendiente | Operador |
| — | Unitarias | Pendiente | Operador |
| — | Restauración de respaldo | Pendiente | Operador |
| — | Webhook Hotmart sandbox | Pendiente | Operador |

## Riesgos abiertos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Cambios en la API de Hotmart | Medio | Mapeo defensivo + payload crudo + sync |
| Proyecto Free pausado por inactividad | Alto | Monitoreo semanal + plan pago al crecer |
| Frase de respaldo perdida | Alto | Guardarla en gestor de contraseñas separado |
| Ventas sin producto | Medio | Bandeja de revisión obligatoria |
| Falta de tasa de cambio | Alto | El motor bloquea la operación con mensaje claro |
| Complejidad de DIAN | Alto | Integración separada con proveedor habilitado |

## Validación pendiente de la versión 1.1.2

1. Ejecutar typecheck, Vitest y build en Windows.
2. Aplicar migraciones 0011 y 0012 únicamente después de revisar el dry-run y confirmar respaldo.
3. Desplegar `hotmart-webhook` y `hotmart-sync` después de validar las pruebas sintéticas.
4. Conectar las credenciales reales del cliente y probar primero en Hotmart Sandbox.
5. Confirmar conciliación de reembolsos parciales con un importe verificado; el webhook V2 consultado no documenta ese importe.

## Próxima iteración sugerida

1. Conciliación bancaria por extracto CSV.
2. Notificaciones por correo/Telegram de alertas.
3. Adjuntar contratos y recibos a Supabase Storage.
4. Reliquidaciones asistidas.
5. Pruebas de integración SQL automatizadas con pgTAP.
