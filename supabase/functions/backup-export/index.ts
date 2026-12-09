import { badRequest, corsHeaders, handleOptions, json } from '../_shared/http.ts';
import { adminClient, requireUser, requireWorkspaceRole } from '../_shared/supabase.ts';

const TABLES = [
  'workspaces', 'workspace_members', 'creators', 'partnerships', 'partnership_versions',
  'products', 'sales', 'expenses', 'financial_accounts', 'ledger_entries',
  'settlements', 'settlement_lines', 'fx_rates', 'documents', 'audit_log',
  'app_settings', 'expense_categories'
] as const;

const PAGE_SIZE = 1000;
const MAX_ROWS = 300000;
const SETTLEMENT_ID_BATCH_SIZE = 100;

type BackupTable = (typeof TABLES)[number];

async function readPagedRows(
  admin: ReturnType<typeof adminClient>,
  table: BackupTable,
  workspaceId: string
): Promise<unknown[]> {
  const rows: unknown[] = [];
  let from = 0;

  while (true) {
    let query = admin.from(table).select('*').range(from, from + PAGE_SIZE - 1);
    if (table === 'workspaces') {
      query = query.eq('id', workspaceId);
    } else {
      query = query.eq('workspace_id', workspaceId);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

/** settlement_lines has no workspace_id column; its tenant is inherited through settlements. */
async function readSettlementLines(
  admin: ReturnType<typeof adminClient>,
  workspaceId: string
): Promise<unknown[]> {
  const settlementIds: string[] = [];
  let settlementFrom = 0;

  // Read every settlement ID for this workspace without relying on a nonexistent
  // settlement_lines.workspace_id column or changing the production schema.
  while (true) {
    const { data, error } = await admin
      .from('settlements')
      .select('id')
      .eq('workspace_id', workspaceId)
      .range(settlementFrom, settlementFrom + PAGE_SIZE - 1);
    if (error) throw new Error(`No se pudieron consultar las liquidaciones: ${error.message}`);

    const page = data ?? [];
    settlementIds.push(...page.map((row) => row.id as string));
    if (page.length < PAGE_SIZE) break;
    settlementFrom += PAGE_SIZE;
  }

  if (settlementIds.length === 0) return [];

  const rows: unknown[] = [];
  for (let offset = 0; offset < settlementIds.length; offset += SETTLEMENT_ID_BATCH_SIZE) {
    const ids = settlementIds.slice(offset, offset + SETTLEMENT_ID_BATCH_SIZE);
    let from = 0;

    while (true) {
      const { data, error } = await admin
        .from('settlement_lines')
        .select('*')
        .in('settlement_id', ids)
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw new Error(`No se pudieron consultar las líneas de liquidación: ${error.message}`);

      const page = data ?? [];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }
  }

  return rows;
}

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST' && req.method !== 'GET') return badRequest('Método no permitido', 405);

  const url = new URL(req.url);
  const workspaceId = url.searchParams.get('ws') ?? '';
  if (!workspaceId) return badRequest('Falta el parámetro ws.');

  let user;
  try {
    const auth = await requireUser(req);
    user = auth.user;
    await requireWorkspaceRole(user.id, workspaceId, ['owner', 'admin']);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'No autorizado' }, 401);
  }

  const admin = adminClient();
  const tables: Record<string, unknown[]> = {};
  let totalRows = 0;

  for (const table of TABLES) {
    try {
      const rows = table === 'settlement_lines'
        ? await readSettlementLines(admin, workspaceId)
        : await readPagedRows(admin, table, workspaceId);

      totalRows += rows.length;
      if (totalRows > MAX_ROWS) {
        return json({ error: `El respaldo excede el límite de ${MAX_ROWS.toLocaleString('es-CO')} filas.` }, 413);
      }
      tables[table] = rows;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error desconocido';
      return json({ error: `${table}: ${message}` }, 500);
    }
  }

  const { error: auditError } = await admin.from('security_events').insert({
    workspace_id: workspaceId,
    actor_id: user.id,
    event: 'backup.export',
    severity: 'info',
    details: { tables: TABLES.length, rows: totalRows }
  });
  if (auditError) {
    return json({ error: `No se pudo registrar el evento de respaldo: ${auditError.message}` }, 500);
  }

  const dump = {
    format: 'invisible-partner-os/v1',
    generated_at: new Date().toISOString(),
    workspace_id: workspaceId,
    tables
  };

  const filename = `invisible-partner-os-${workspaceId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`;
  return new Response(JSON.stringify(dump, null, 2), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${filename}"`
    }
  });
});
