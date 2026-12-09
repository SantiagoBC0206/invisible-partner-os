# Aceptación del producto

Recorrido de 9 pasos del roadmap y dónde verificarlo.

| # | Paso | Cómo probarlo | Resultado esperado |
|---|---|---|---|
| 1 | Ingresar desde el portátil y ver dashboard | Login → Dashboard | KPIs y gráfica cargan; la PWA se puede instalar |
| 2 | Registrar asociación | Creadores → nuevo; Asociaciones → nuevo; Productos → nuevo | Se crean ficha, versión 1 y producto vinculado |
| 3 | Conectar Hotmart | Configuración → URL de webhook; Ventas → Sincronizar | Llegan ventas sin duplicados; las desconocidas van a revisión |
| 4 | Controlar operaciones | Finanzas → movimientos y cuentas | Se ve el ingreso, comisiones, gastos y saldo por cuenta |
| 5 | Calcular ganancias | Asociación → vista previa; Liquidaciones → calcular | Reparto operador/creador reproducible con el ejemplo del roadmap |
| 6 | Realizar liquidación | Detalle → Aprobar → Registrar pago | Egreso, comprobante y bloqueo de segundo pago |
| 7 | Consultar desde el celular | Abrir la misma URL en Android | Misma cuenta, datos sincronizados, navegación responsive |
| 8 | Proteger la información | Configuración → descargar; agente `verify` y `restore` | Archivo íntegro, descifra y extrae tablas |
| 9 | Analizar el negocio | Dashboard y asociaciones | ROI, ROAS, margen, top productos y evolución mensual |

## Caso numérico de referencia

Con ventas netas USD 10.000, gastos deducibles USD 2.000, recuperación de
capital USD 1.000 y reparto 40/60:

| Concepto | Valor |
|---|---|
| Distribuible | 7.000 |
| Operador 40% | 2.800 |
| Creador 60% | 4.200 |
| Reembolso gastos al operador | 2.000 |
| **Total operador** | **4.800** |
| **Total a pagar al creador** | **4.200** |

Este caso está cubierto por `supabase/tests/financial_engine.test.sql` y por la
validación automatizada del motor.

## Pruebas de rechazo

- [ ] Crear otra liquidación que se cruce con una vigente → bloqueado.
- [ ] Pagar dos veces la misma liquidación → bloqueado.
- [ ] Editar un asiento del libro → bloqueado.
- [ ] Registrar venta sin producto → bandeja de revisión.
- [ ] Registrar gasto en USD sin TRM → error que pide cargar la tasa.
- [ ] Invitar a un usuario sin rol admin → rechazado por RLS.
- [ ] Consultar el workspace de otro usuario → 0 filas.

## Firma

| Rol | Nombre | Fecha |
|---|---|---|
| Operador | | |
| Auditor | | |
