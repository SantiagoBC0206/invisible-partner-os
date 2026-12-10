# Aceptación del producto 2.0.2

Recorrido de aceptación en producción. Marca cada casilla solo si el resultado
observado coincide con lo esperado.

## 1. Acceso y experiencia

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 1 | Abrir la URL en escritorio | Login moderno, sin registro público visible | ☐ |
| 2 | Iniciar sesión | Entra al dashboard sin recargar manualmente | ☐ |
| 3 | Mostrar/ocultar contraseña | El campo alterna y conserva el valor | ☐ |
| 4 | Recuperar contraseña | Llega el correo; el enlace abre `/restablecer` | ☐ |
| 5 | Cambiar contraseña | Se guarda y permite entrar con la nueva | ☐ |
| 6 | Activar 2FA | QR + código de 6 dígitos; siguiente login pide AAL2 | ☐ |
| 7 | Cambiar tema | Claro/oscuro/sistema se aplica al instante y persiste | ☐ |
| 8 | Barra lateral | Se oculta, aparece al pasar por la esquina superior izquierda y se fija | ☐ |
| 9 | Móvil | Menú por botón, sin hover, diseño responsive | ☐ |
| 10 | Búsqueda global | Ctrl/Cmd+K encuentra creadores, productos, ventas y documentos | ☐ |

## 2. Núcleo del negocio

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 11 | Crear creador | Se guarda y aparece en la lista | ☐ |
| 12 | Editar creador | Los cambios persisten | ☐ |
| 13 | Crear asociación | Genera versión 1 con porcentajes y capital | ☐ |
| 14 | Nueva versión de acuerdo | Las operaciones históricas conservan la versión anterior | ☐ |
| 15 | Crear producto | Queda vinculado a asociación y creador | ☐ |
| 16 | Desactivar producto | No se puede vender, pero conserva historial | ☐ |

## 3. Ventas y Hotmart

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 17 | Venta manual aprobada | Crea venta y asiento de ingreso/comisión | ☐ |
| 18 | Importar CSV | Filas válidas se crean; desconocidas van a revisión | ☐ |
| 19 | Clasificar venta desconocida | Hereda producto, asociación y creador | ☐ |
| 20 | Reembolso | Estado y asiento de reverso correctos | ☐ |
| 21 | Anular venta | Pide motivo y deja auditoría; no reaparece en sync | ☐ |
| 22 | Hotmart multicuenta | Dos conexiones del mismo workspace no se mezclan | ☐ |
| 23 | Webhook por conexión | Token incorrecto → 401; correcto → evento recibido | ☐ |
| 24 | Sincronización por rango | No duplica ventas existentes | ☐ |

## 4. Finanzas

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 25 | Crear cuenta | Aparece con saldo inicial | ☐ |
| 26 | Registrar gasto | Afecta saldo y libro | ☐ |
| 27 | Transferencia entre cuentas | Dos asientos enlazados y saldos correctos | ☐ |
| 28 | Reverso de asiento | Crea el contrario; el original permanece | ☐ |
| 29 | Editar/borrar asiento | Bloqueado por el motor inmutable | ☐ |
| 30 | Borrar cuenta con movimientos | Se archiva, no se borra | ☐ |

## 5. Cartera de inversiones

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 31 | Crear cartera | Visible en Inversiones | ☐ |
| 32 | Comprar 2 NVDA a USD 180 | Posición con costo y cantidad correctos | ☐ |
| 33 | Actualizar precio manual | P&L no realizado y valor actual cambian | ☐ |
| 34 | Vender parte | P&L realizado y cantidad restante correctos | ☐ |
| 35 | Registrar dividendo | Se refleja en el historial y rendimiento | ☐ |
| 36 | Anular operación | Genera reverso y deja auditoría | ☐ |

## 6. Pagos y obligaciones

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 37 | Crear obligación | Estado pendiente y vencimiento | ☐ |
| 38 | Pago parcial | Saldo pendiente se reduce | ☐ |
| 39 | Segundo pago | Permitido hasta completar | ☐ |
| 40 | Anular pago | Restaura saldo y estado | ☐ |
| 41 | Pago duplicado | Bloqueado por referencia | ☐ |
| 42 | Rutas antiguas de liquidaciones | Redirigen a Pagos | ☐ |

## 7. Divisas

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 43 | Abrir la app con conexión | TRM y tasas se actualizan sin botón manual | ☐ |
| 44 | Ver estado | Muestra fuente, vigencia y antigüedad | ☐ |
| 45 | Operación histórica | Conserva la tasa aplicada | ☐ |
| 46 | Fuente caída | Conserva última tasa y advierte | ☐ |

## 8. Documentos y dashboard

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 47 | Emitir factura interna | Numeración `IPO-FAC-…` y estado emitido | ☐ |
| 48 | Imprimir/PDF | Logo, color y datos fiscales correctos | ☐ |
| 49 | Anular documento emitido | Conserva historial | ☐ |
| 50 | Borrar borrador | Se elimina con confirmación | ☐ |
| 51 | Dashboard | KPIs, gráficas y alertas coherentes con los datos | ☐ |
| 52 | Comparativo mensual | Variación correcta | ☐ |

## 9. Asistente

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 53 | “¿Cuánto hemos ganado este mes?” | Respuesta con datos reales | ☐ |
| 54 | “Registra un gasto de 200.000 pesos en publicidad” | Prepara acción y pide confirmación | ☐ |
| 55 | Cancelar acción | No se ejecuta nada | ☐ |
| 56 | Confirmar acción | Se ejecuta y queda en auditoría | ☐ |
| 57 | Pedir pago | Exige confirmación y cuenta válida | ☐ |
| 58 | Usuario viewer | No puede ejecutar acciones financieras | ☐ |

## 10. Offline, respaldos y seguridad

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 59 | Desconectar internet | Indicador offline visible | ☐ |
| 60 | Registrar gasto offline | Queda pendiente y se sincroniza al volver | ☐ |
| 61 | Consultar datos cacheados | Se ven datos previamente sincronizados | ☐ |
| 62 | Descargar respaldo | JSON completo del workspace | ☐ |
| 63 | Restaurar respaldo | Workspace nuevo con datos remapeados | ☐ |
| 64 | Verificar archivo del agente | Integridad correcta | ☐ |
| 65 | Usuario de otro workspace | 0 filas y sin acceso | ☐ |
| 66 | Registro público | Bloqueado | ☐ |

## 11. Regresiones 2.0.2

| # | Prueba | Resultado esperado | ✓ |
|---|---|---|---|
| 67 | Cancelar una venta aprobada | El saldo vuelve, el libro muestra reversos y la venta no cuenta en dashboard/liquidación | ☐ |
| 68 | Sincronizar de nuevo la venta cancelada | Permanece cancelada; no reaparece como ingreso | ☐ |
| 69 | Eliminar una venta con movimientos | Queda anulada con `deleted_at`, se reversa el libro y una sync no la resucita | ☐ |
| 70 | Pagar una liquidación aprobada | Crea un único pago y comprobante; un segundo intento se bloquea | ☐ |
| 71 | Anular el pago de una liquidación y volver a pagar | La liquidación vuelve a aprobada y el repago funciona sin duplicar el activo | ☐ |
| 72 | Dos reembolsos parciales en meses distintos | Cada mes reporta solo su reembolso | ☐ |
| 73 | Invitar un correo nuevo | La autorización se crea antes que el usuario; la cuenta recibe su rol | ☐ |
| 74 | Reintentar un gasto offline con la respuesta perdida | Se crea una sola fila | ☐ |
| 75 | Reintentar un movimiento offline | Se crea un solo asiento | ☐ |
| 76 | Viewer intenta un gasto o borrado | Recibe error de permisos | ☐ |
| 77 | Consultar un workspace ajeno | 0 filas y dashboard rechazado | ☐ |
| 78 | Confirmar dos veces una acción del asistente | Solo la primera ejecución procede; la segunda recibe 409 | ☐ |
| 79 | Abrir la app con CSP activa | Login, tema, gráficos, adjuntos y funciones cargan sin errores de consola | ☐ |
| 80 | Caída de open.er-api.com | Frankfurter responde o se conserva la última tasa con advertencia | ☐ |

---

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

Este caso está cubierto por `supabase/tests/financial_engine.test.sql` y por
`scripts/validate-functional.mjs`.

## Pruebas de rechazo

- [ ] Venta sin producto Hotmart → bandeja de revisión.
- [ ] Gasto USD sin TRM → error que pide cargar la tasa.
- [ ] Editar asiento del libro → bloqueado.
- [ ] Pagar dos veces la misma referencia → bloqueado.
- [ ] Viewer intentando crear venta → denegado por RLS.
- [ ] Consultar workspace ajeno → 0 filas.
- [ ] Registro sin invitación → bloqueado.
- [ ] Webhook con token incorrecto → 401.

## Firma

| Rol | Nombre | Fecha |
|---|---|---|
| Operador | | |
| Auditor | | |
