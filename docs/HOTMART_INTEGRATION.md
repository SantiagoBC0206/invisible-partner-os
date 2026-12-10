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

Se obtienen en **Hotmart → Herramientas → API** (Client ID y Client Secret).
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
  - `PURCHASE_REFUNDED` → reembolsada.
  - `PURCHASE_CHARGEBACK` → contracargo.
  - `PURCHASE_CANCELED`, `SUBSCRIPTION_CANCELLATION` → cancelada.
  - `PURCHASE_OUT_OF_SHOPPING_CART` → ignorado.

El evento se guarda antes de procesarse. Si falla el procesamiento, se marca
`failed` y se devuelve 500 para que Hotmart reintente. Los reintentos no
duplican la venta porque `event_id` y `external_id` son únicos.

## Sincronización

Botón **Ventas → Sincronizar Hotmart**. Llama a la función con `from`, `to` y
`workspace_id`, autenticado con la sesión del usuario y verificado contra
`workspace_members`.

La función:

1. Obtiene token OAuth (`client_credentials`).
2. Consulta `sales/history` paginando con `page_token`.
3. Mapea cada transacción y llama `register_sale`.
4. Registra el resultado en `sync_runs`.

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

- La forma exacta del payload puede variar por versión de la API. El mapeo es
  defensivo y guarda el payload original en `sales.raw` y `hotmart_events`.
- Los campos de comisión y afiliado pueden venir vacíos según el tipo de venta;
  en ese caso se registran en cero y se corrigen por importación o ajuste.
- La facturación electrónica DIAN es un proyecto aparte.
