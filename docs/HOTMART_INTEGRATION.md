# Integración Hotmart

## Componentes

| Componente | Archivo | Función |
|---|---|---|
| Webhook | `supabase/functions/hotmart-webhook/index.ts` | Recibe eventos en tiempo real |
| Sincronización | `supabase/functions/hotmart-sync/index.ts` | Recupera historial por rango |
| Mapeo | `supabase/functions/_shared/hotmart.ts` | Normaliza el payload |
| Ventas | `register_sale` (PostgreSQL) | Upsert idempotente + asiento |
| Eventos | `hotmart_events` | Idempotencia y diagnóstico |
| Historial | `sync_runs` | Conteos y errores |

## Credenciales

Se obtienen en **Hotmart → Herramientas → Credenciales Developers** (Client ID, Client Secret y Basic). El servidor usa el flujo documentado por Hotmart: `client_id` y `client_secret` en la query de OAuth y el valor Basic en `Authorization`; nunca se envían al navegador.
Se guardan como secretos de Supabase:

```bash
npx supabase secrets set HOTMART_CLIENT_ID=... HOTMART_CLIENT_SECRET=... HOTMART_WEBHOOK_TOKEN=...
```

## Webhook

URL:

```
https://<PROJECT>.supabase.co/functions/v1/hotmart-webhook?ws=<WORKSPACE_UUID>
```

- Método: `POST`.
- Header obligatorio: `X-HOTMART-HOTTOK: <HOTMART_WEBHOOK_TOKEN>`.
- Eventos soportados:
  - `PURCHASE_APPROVED`, `PURCHASE_COMPLETE` → aprobada.
  - `PURCHASE_DELAYED`, `PURCHASE_BILLET_PRINTED` → pendiente.
  - `PURCHASE_REFUNDED` con estado `REFUNDED` → reembolsada.
- `purchase.status = PARTIALLY_REFUNDED` → reembolso parcial pendiente de conciliación.
  - `purchase.status = PARTIALLY_REFUNDED` → reembolso parcial pendiente de conciliación.
  - `PURCHASE_CHARGEBACK` → contracargo.
  - `PURCHASE_CANCELED`, `SUBSCRIPTION_CANCELLATION` → cancelada.
  - `PURCHASE_OUT_OF_SHOPPING_CART` → ignorado.

El evento se reclama antes de procesarse. Si falla, se marca `failed` y se
devuelve un error recuperable para permitir reintentos. Un evento ya procesado
se reconoce como duplicado; uno fallido se vuelve a procesar. La operación
financiera permanece protegida por la clave única de transacción y el libro
contable idempotente.

## Sincronización

Botón **Ventas → Sincronizar Hotmart**. Llama a la función con `from`, `to` y
`workspace_id`, autenticado con la sesión del usuario y verificado contra
`workspace_members`.

La función:

1. Obtiene token OAuth (`client_credentials`) con el encabezado Basic y los parámetros documentados por Hotmart.
2. Consulta `sales/history` por cada `transaction_status` documentado y pagina usando `page_info.next_page_token`.
3. Deduplica transacciones y llama `register_sale`.
4. Registra el resultado en `sync_runs`.

La API de historial devuelve por defecto solo `APPROVED` y `COMPLETE`; por eso la sincronización solicita explícitamente los demás estados.

Úsala para recuperar eventos perdidos o cargar historial. Es idempotente.

## Cómo se asocia una venta

1. Busca `products.hotmart_product_id`.
2. Si existe, el trigger completa asociación y creador.
3. Si no existe, la venta se crea con `classification_status = 'review'` y
   aparece en **Ventas → Por revisar**.
4. Al asignar el producto, se recalcula la clasificación.

Una venta que no se puede identificar **nunca** se atribuye automáticamente.

## Conciliación de dinero

Hotmart maneja varios momentos. El sistema los separa:

| Concepto | Campo |
|---|---|
| Venta realizada | `sale_date` |
| Venta aprobada | `status = approved`, `approved_at` |
| Reembolsada | `status = refunded`, `refunded_at` |
| Liquidada por Hotmart | `hotmart_funding_status = settled`, `settled_at` |
| Retirada | `withdrawn`, `withdrawn_at` |
| Recibida en banco | `banked`, `banked_at` |

La UI actual expone estado y fuente; los hitos de fondeo se actualizan por API o
SQL controlado. Se recomienda un proceso mensual de conciliación contra el
extracto de Hotmart.

## Pruebas recomendadas

1. Compra de prueba aprobada → una venta, tres asientos.
2. Reenvío del mismo webhook → 200 duplicado, sin cambios.
3. Reembolso → asiento de salida y devolución de comisiones.
4. Producto desconocido → bandeja de revisión.
5. Sincronización de 30 días → sin duplicados.
6. Webhook con token inválido → 401.

## Limitaciones

- Hotmart documenta el estado `PARTIALLY_REFUNDED`, pero el webhook Purchase V2
  consultado no documenta un campo específico con el importe reembolsado. Por
  seguridad contable, el sistema no estima ese importe a partir del precio total.
  La venta queda identificada para conciliación.
- La forma exacta del payload puede variar por versión de la API. El mapeo es
  defensivo y guarda el payload original en `sales.raw` y `hotmart_events`.
- Los campos de comisión y afiliado pueden venir vacíos según el tipo de venta;
  en ese caso se registran en cero y se corrigen por importación o ajuste.
- La facturación electrónica DIAN es un proyecto aparte.

## Conciliación manual de reembolsos parciales

Hotmart documenta el estado `PARTIALLY_REFUNDED`, pero la documentación de
Purchase Webhook V2 consultada no documenta un importe específico devuelto.
La integración guarda el estado y el payload original sin convertir el precio
total en un reembolso supuesto. Cuando el operador verifique el importe real en
Hotmart, puede abrir la acción **Conciliar importe del reembolso parcial** en la
venta e introducir el importe acumulado devuelto. El motor contabiliza solo la
diferencia respecto del total previamente conciliado. No revierte comisiones
de Hotmart o afiliados automáticamente porque no hay un importe de comisión
devuelta documentado y verificado en el evento consultado. Un importe acumulado no
puede reducirse ni superar el valor bruto de la venta.

Las migraciones `0011_partial_refund_status.sql` y
`0012_refund_accounting.sql` incorporan el estado, el importe acumulado y la RPC
protegida `record_partial_refund`. Aplicarlas después de verificar respaldo y
`npx supabase db push --dry-run --remote`.

## Revisión de datos históricos

La corrección impide que nuevas cancelaciones generen devoluciones contables.
No modifica automáticamente asientos históricos, porque el libro es inmutable y
una cancelación antigua pudo coincidir con una devolución real. Para auditar
casos previos, ejecutar en SQL Editor una consulta de solo lectura:

```sql
select s.id, s.transaction_code, s.status, s.gross_cents,
       coalesce(sum(le.amount_cents) filter (where le.movement_type = 'refund'
         and le.direction = 'outflow'), 0) as refund_posted_cents
from public.sales s
left join public.ledger_entries le
  on le.reference_type = 'sale' and le.reference_id = s.id
where s.source = 'hotmart' and s.status = 'canceled'
group by s.id;
```

Cualquier ajuste histórico debe registrarse mediante un asiento de reverso o
ajuste aprobado; nunca se deben borrar o editar movimientos del libro.
