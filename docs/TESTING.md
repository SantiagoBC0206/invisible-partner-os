# Pruebas

## Unitarias (Vitest)

Cubren:

- Parseo de montos en formato colombiano y americano.
- Conversión de centavos y formato por moneda.
- Redondeo de porcentajes en puntos base.
- Parser CSV con comillas y separadores.
- Distribución exacta de un monto (sin perder centavos).
- Fechas y rangos de periodo.

```bash
npm test
```

## Integración financiera (recomendada)

Validación automatizada local:

```bash
npm run db:validate
```

Incluye instalación completa, flujos funcionales, anulación/reverso de ventas,
resync, reembolsos por mes, pago y repago de liquidaciones, idempotencia offline,
invitaciones preautorizadas, auditoría y RLS con claims JWT.

Ejecutar contra Supabase local:

1. Crear workspace y tasa USD→COP.
2. Crear creador, asociación (40/60), producto.
3. Registrar venta de USD 10.000 con fee 500.
4. Registrar gasto deducible de USD 2.000 pagado por el operador.
5. `settlement_preview`:
   - neto = 9.500
   - distribuible = 7.500
   - operador = 3.000
   - creador = 4.500
   - operador total = 5.000 (incluye reembolso)
   - creador total = 4.500
6. Aprobar y pagar; verificar:
   - asiento `settlement_payment` por 4.500,
   - documento `settlement_receipt`,
   - segundo pago rechazado.
7. Reembolsar la venta; verificar asientos y que el histórico no se editó.

## E2E (Playwright)

```bash
npm run e2e
```

Cubre:

- La pantalla de login renderiza y valida campos.
- Redirección a login sin sesión.
- (Con variables de entorno) login real y carga del dashboard.

## Checklist manual por release

- [ ] Registro e inicio de sesión.
- [ ] Recuperación de contraseña.
- [ ] Alta de creador, asociación y producto.
- [ ] Venta manual aprobada y reembolsada.
- [ ] Importación CSV con fila no identificada → revisión.
- [ ] Gasto en efectivo y transferencia entre cuentas.
- [ ] Reverso de un movimiento.
- [ ] Liquidación completa: calcular, aprobar, pagar.
- [ ] Intento de doble pago bloqueado.
- [ ] Documento impreso y guardado como PDF.
- [ ] Dashboard en móvil.
- [ ] PWA instalada en Android y Windows.
- [ ] Gasto sin conexión y sincronización posterior.
- [ ] Reintento de gasto offline sin duplicado.
- [ ] Anulación de venta con reverso y resync sin resurrección.
- [ ] Pago de liquidación, anulación y repago.
- [ ] Reembolsos parciales en dos meses distintos.
- [ ] Invitación de correo nuevo y de cuenta existente.
- [ ] Respaldo descargado, verificado y restaurado.
- [ ] 2FA: activar, cerrar sesión, volver a entrar y verificar que exige código.
- [ ] Hito de fondos: marcar una venta como recibida en banco.

## Datos de ejemplo

No se incluyen datos reales. En un espacio vacío, usa
**Configuración → Datos de demostración**. Carga 2 creadores, 2 asociaciones,
4 productos, 60 ventas, 3 gastos y un pago histórico de demostración. El instalador
`supabase/install.sql` incluye la función `seed_demo_data`.

## Cobertura mínima

- Utilidades monetarias: 100%.
- Motor de liquidaciones: probar al menos 6 escenarios (sin gastos, con gastos,
  con recuperación, con override, con reembolso, con neto negativo).
