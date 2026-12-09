# Reglas financieras

Este documento es la fuente de verdad. Cualquier cambio en
`supabase/migrations/0003_financial_engine.sql` debe reflejarse aquí y en las
pruebas.

## 1. Unidades

- Dinero: enteros en centavos. Nunca `float`.
- Porcentajes: puntos base (`10000 = 100%`).
- Tasa: unidades de destino por 1 unidad de origen.

## 2. Registro de una venta

```
net = gross − fee − affiliate
```

Al aprobarse:

| Asiento | Dirección | Monto |
|---|---|---|
| `sale_income` | entrada | bruto |
| `platform_fee` | salida | comisión plataforma |
| `affiliate_fee` | salida | comisión afiliado |

Al reembolsarse o producirse contracargo:

| Asiento | Dirección | Monto |
|---|---|---|
| `refund` | salida | bruto |
| `platform_fee` | entrada | comisiones devueltas |

El ingreso original **no se borra**. El saldo neto de la venta queda en cero.

Idempotencia: `(workspace_id, source, external_id)` y un índice único para
`sale_income` por venta.

## 3. Conversión

```
convert(amount, from, to, date) =
  amount × fx(from→to, fecha)
```

1. Busca la tasa directa más reciente con `effective_date <= fecha`.
2. Si no existe, usa la inversa.
3. Si tampoco, compone vía moneda base.
4. Si no hay ninguna, **falla** con un mensaje que pide cargar la tasa.

Nunca se aproxima silenciosamente.

## 4. Gastos

- `kind`: `expense` (P&L), `investment` (capital), `income` (otro ingreso).
- Solo `expense` con `deductible = true` entra a la liquidación.
- `paid_by`: `operator`, `creator` o `shared` (50/50).
- Si hay cuenta, se registra la salida del libro.
- Si no hay cuenta (devengo), queda el registro para reembolso.

## 5. Liquidación

Periodo `[desde, hasta]` inclusive.

### 5.1 Ventas del periodo

- Bruto: ventas con `approved_at` dentro del periodo, **sin importar su estado
  actual**.
- Reembolsos: ventas con `refunded_at` dentro del periodo.
- Comisiones: las de ventas aprobadas, menos las devueltas por reembolsos del
  periodo.
- Todo convertido a la moneda del acuerdo con la fecha del evento.

```
net_sales = Σ gross_aprobado − Σ gross_reembolsado − Σ fees_netas
```

### 5.2 Gastos deducibles

```
expenses = Σ gastos deducibles del periodo
operator_reimbursement = gastos pagados por operador + 50% de compartidos
creator_reimbursement  = gastos pagados por creador  + 50% de compartidos
```

### 5.3 Recuperación de capital

```
operator_unrecovered = max(0, capital_operador − recuperado_previo − recuperado_en_liquidaciones_pagadas)
creator_unrecovered  = max(0, capital_creador  − recuperado_previo − recuperado_en_liquidaciones_pagadas)

recovery = min(operator_unrecovered + creator_unrecovered,
               max(0, net_sales − expenses))
```

Se reparte proporcionalmente al capital pendiente de cada parte.

### 5.4 Utilidad distribuible

```
distributable = max(0, net_sales − expenses − recovery)
```

### 5.5 Reparto

Cada producto tiene un porcentaje efectivo:

```
operator_bps = product.operator_share_bps_override
               ?? partnership_version.operator_share_bps
```

El distribuible se asigna por producto en proporción a su aporte neto positivo
(método del mayor resto para que la suma sea exacta). Luego:

```
operator_share = round(line_pool × operator_bps / 10000)
creator_share  = line_pool − operator_share
```

### 5.6 Totales a pagar

```
operator_total = operator_share + operator_reimbursement
creator_total  = creator_share  + creator_reimbursement
```

El pago al creador es `creator_total`. La parte del operador permanece en el
negocio y no genera egreso.

### 5.7 Ejemplo del roadmap

| Concepto | Valor |
|---|---|
| Ventas netas | 10.000 |
| Gastos deducibles | 2.000 |
| Recuperación de inversión | 1.000 |
| Distribuible | 7.000 |
| Operador 40% | 2.800 |
| Creador 60% | 4.200 |

## 6. Estados de una liquidación

```
draft ──approve──► approved ──pay──► paid
  │                    │
  └──────void──────────┘
```

- `draft`: editable solo creando otra; se puede anular.
- `approved`: bloqueada; pendiente de pago; suma a “por pagar”.
- `paid`: no se paga dos veces ni se anula. Corrección = ajuste o reliquidación.
- `void`: conserva el registro con motivo.

## 7. Libro inmutable

- `UPDATE` y `DELETE` sobre `ledger_entries` lanzan excepción.
- Corrección: `reverse_ledger_entry` crea el asiento contrario con
  `movement_type = 'adjustment'` y `reverses_entry_id`.
- Un reverso no puede reversarse.

## 8. Reglas de oro

1. Ningún cálculo económico se hace solo en el navegador.
2. Cambiar una tasa no altera operaciones pasadas.
3. Cambiar un porcentaje crea una nueva versión; no reescribe liquidaciones.
4. Una venta sin producto va a revisión; nunca se asigna “a ojo”.
5. Dos pagos de la misma liquidación están bloqueados por estado e índice único.
