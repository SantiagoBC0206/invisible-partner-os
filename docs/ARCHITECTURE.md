# Arquitectura

## Vista general

```
PWA React + TypeScript (Windows, Android, navegador)
        │  Supabase JS (sesión del usuario, RLS)
        ▼
Supabase Edge Functions  ── Hotmart API / TRM datos.gov.co
        │  service role solo en servidor
        ▼
PostgreSQL + Auth + Storage
   • tablas con RLS
   • funciones SECURITY DEFINER para dinero
   • auditoría por triggers
```

## Capas

1. **Presentación (`src/`)**: PWA con React 18, Vite, Tailwind, TanStack Query, Recharts y Workbox.
2. **Acceso a datos (`src/lib/api.ts`)**: única puerta del frontend a tablas y
   RPC. Ningún componente llama `supabase.from` directamente para escrituras
   financieras.
3. **API de dominio (PostgreSQL)**: funciones `register_sale`,
   `settlement_preview`, `create_settlement`, `approve_settlement`,
   `pay_settlement`, `create_expense`, `post_transfer`, `reverse_ledger_entry`,
   `dashboard_summary`.
4. **Integraciones (Edge Functions)**: Hotmart (webhook + sync), TRM, respaldo,
   invitaciones.
5. **Agente local (Python)**: descarga el export, cifra y aplica retención.

## Por qué el cálculo vive en PostgreSQL

- Una transacción atómica evita ventas a medio registrar.
- `SECURITY DEFINER` permite escribir el libro sin exponer INSERT al cliente.
- Los triggers de auditoría y el bloqueo de mutaciones del libro no se pueden
  saltar desde la UI.
- Cualquier consumidor futuro (móvil nativo, script) obtiene las mismas reglas.

## Flujo de una venta

```
CSV / formulario / webhook / sync
        │
        ▼
register_sale()
  ├─ resuelve producto → asociación → creador
  ├─ si no hay producto: classification_status = 'review'
  ├─ upsert idempotente por (workspace, source, external_id)
  └─ post_sale_ledger()
        ├─ inflow bruto
        ├─ outflow comisión plataforma
        └─ outflow comisión afiliado
```

Un reembolso no borra el ingreso: crea la salida `refund` y devuelve comisiones.

## Flujo histórico de una liquidación

> La sección independiente de Liquidaciones se retiró en 2.0. El motor se
> conserva para cálculos y comprobantes históricos; la operación diaria de
> pagos se realiza en **Pagos y obligaciones**.

```
settlement_preview(partnership, desde, hasta)
  ├─ ventas aprobadas del periodo (convertidas a moneda del acuerdo)
  ├─ reembolsos del periodo
  ├─ gastos deducibles + quién los pagó
  ├─ recuperación de capital pendiente
  ├─ reparto por producto (override opcional)
  └─ utilidad distribuible y totales
        │
create_settlement() → borrador con snapshot JSON
approve_settlement() → bloqueo
pay_settlement() → egreso + comprobante
```

## Decisiones

- **Dinero en `bigint` centavos.** Sin `float`. Los porcentajes usan puntos base.
- **Libro inmutable.** `UPDATE`/`DELETE` bloqueados por trigger; corrección con
  asiento inverso.
- **Snapshot de cálculo.** La liquidación guarda el JSON completo con el que se
  creó; cambiar reglas después no altera el histórico.
- **Idempotencia.** `(workspace_id, source, external_id)` único en ventas y
  eventos de Hotmart.
- **RLS deny-by-default.** Toda tabla tiene políticas explícitas.
- **Service role solo en Edge Functions.** El frontend usa la clave anónima.

## Límites conocidos

- No hay motor de facturación electrónica DIAN.
- El modo offline cubre consulta de caché y cola de gastos; no edita ventas.
- El webhook y la sincronización dependen de la API vigente de Hotmart.
- El plan Free de Supabase puede pausar proyectos inactivos.
