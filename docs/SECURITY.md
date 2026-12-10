# Seguridad

## Modelo de acceso

- **Autenticación:** Supabase Auth (email + contraseña, recuperación por correo).
- **Autorización:** RLS en PostgreSQL + `SECURITY DEFINER` para operaciones
  financieras.
- **Roles:** `owner`, `admin`, `operator`, `viewer`.
- **Registro:** público deshabilitado. Solo un owner/admin puede autorizar un
  correo; el trigger `handle_new_user` rechaza altas no invitadas.

| Operación | viewer | operator | admin | owner |
|---|---:|---:|---:|---:|
| Ver dashboard/catálogo/ventas/finanzas | ✅ | ✅ | ✅ | ✅ |
| Crear/editar creadores, asociaciones, productos | ❌ | ✅ | ✅ | ✅ |
| Registrar ventas, gastos, movimientos | ❌ | ✅ | ✅ | ✅ |
| Aprobar pagos y obligaciones (incluye histórico de liquidaciones) | ❌ | ✅ | ✅ | ✅ |
| Gestionar equipo y configuración | ❌ | ❌ | ✅ | ✅ |
| Eliminar espacio de trabajo | ❌ | ❌ | ❌ | ✅ |
| Exportar respaldo completo | ❌ | ❌ | ✅ | ✅ |

## RLS

Todas las tablas tienen `ENABLE ROW LEVEL SECURITY` y políticas explícitas.

Helpers:

```sql
is_workspace_member(uuid)             -- lectura
has_workspace_role(uuid, workspace_role[]) -- escritura
workspace_role_of(uuid)
```

Son `SECURITY DEFINER` para evitar recursión con `workspace_members`.

### Tablas de solo lectura para el cliente

- `ledger_entries`: sin políticas de INSERT/UPDATE/DELETE. Solo escriben las
  funciones del motor.
- `settlements` y `settlement_lines`: igual.
- `audit_log`: solo SELECT para miembros.
- `hotmart_events`: SELECT para miembros; escritura con service role.

## Secretos

| Secreto | Dónde vive |
|---|---|
| `service_role` | Solo en Edge Functions (variable de entorno) |
| Credenciales Hotmart por conexión | Cifradas con PGP en `hotmart_connections`; se descifran solo en la Edge Function con service role |
| Clave de proveedor de IA | Cifrada con PGP en `private.ai_credentials`; nunca se devuelve al navegador |
| Comprobantes de gastos | Bucket privado `receipts`, con políticas por workspace |
| Contraseña del agente | Variable de usuario de Windows |
| Frase de cifrado | Variable de usuario de Windows (nunca en el repo) |

Nunca se versiona `.env`. `.env.example` solo contiene marcadores.

## Asistente de IA

- Usa el cliente del usuario, por lo que RLS y roles siguen aplicando.
- Solo prepara acciones; el usuario debe confirmarlas.
- No recibe credenciales de Hotmart ni claves de IA.
- Registra cada ejecución en `security_events` y `assistant_actions`.
- No ejecuta compras bursátiles reales ni transferencias.

## Webhook de Hotmart

- Valida el header `X-HOTMART-HOTTOK` contra el secreto.
- Registra cada evento por `event_id` único (idempotencia).
- Responde 200 en duplicados para evitar reintentos infinitos.
- Responde 5xx ante fallos para que Hotmart reintente.
- No confía en `workspace_id` del cuerpo: lo recibe por query string firmada por
  la URL configurada en Hotmart.

## Auditoría

Triggers `audit_row_change` sobre:

`creators`, `partnerships`, `products`, `sales`, `settlements`, `documents`,
`expenses` y `ledger_entries` (INSERT).

Cada registro guarda `actor_id`, `action`, `entity_type`, `entity_id`, `before`
y `after` en JSON.

## Buenas prácticas operativas

1. Usa contraseñas largas y únicas; activa 2FA en Supabase y Cloudflare.
2. Revisa **Authentication → Users** periódicamente.
3. Rota `service_role` si sospechas exposición.
4. No compartas el enlace de restablecimiento.
5. Revisa el registro de actividad ante cambios inesperados.
6. Mantén las dependencias actualizadas (`npm audit`).
7. Prueba la restauración de respaldos cada trimestre.

## Limitaciones conocidas

- El plan gratuito de Supabase no incluye 2FA para usuarios finales; se puede
  añadir con MFA de Supabase Auth en un plan superior.
- La protección contra fuerza bruta depende de Supabase Auth; configura límites
  de tasa en **Authentication → Rate Limits**.
- La facturación electrónica DIAN requiere un proveedor habilitado y no forma
  parte de este repositorio.
- La PWA guarda respuestas de la API en caché del navegador para consulta
  offline. Ese caché contiene información financiera: usa bloqueo de pantalla y
  no compartas el dispositivo. Al cerrar sesión se recomienda limpiar datos del
  sitio.
