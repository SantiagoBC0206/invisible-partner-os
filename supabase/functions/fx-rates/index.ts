import { json, badRequest, handleOptions } from '../_shared/http.ts';
import { adminClient, requireUser, requireWorkspaceRole } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return badRequest('Método no permitido', 405);

  let workspaceId = '';
  try {
    const body = await req.json();
    workspaceId = String(body.workspace_id ?? '');
  } catch {
    return badRequest('JSON inválido.');
  }
  if (!workspaceId) return badRequest('workspace_id es obligatorio.');

  try {
    const { user } = await requireUser(req);
    await requireWorkspaceRole(user.id, workspaceId, ['owner', 'admin', 'operator']);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'No autorizado' }, 401);
  }

  try {
    const res = await fetch(
      'https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=1&$order=vigenciadesde%20DESC',
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) throw new Error(`datos.gov.co ${res.status}`);
    const rows = await res.json();
    const row = rows?.[0];
    if (!row?.valor) throw new Error('La respuesta no contiene la TRM.');

    const rate = Number(row.valor);
    const effective = String(row.vigenciadesde ?? new Date().toISOString()).slice(0, 10);
    const admin = adminClient();

    const { error } = await admin.from('fx_rates').upsert({
      workspace_id: workspaceId,
      base_currency: 'USD',
      quote_currency: 'COP',
      rate,
      source: 'trm',
      effective_date: effective
    }, { onConflict: 'workspace_id,base_currency,quote_currency,source,effective_date' });

    if (error) throw new Error(error.message);

    return json({ ok: true, base: 'USD', quote: 'COP', rate, effective_date: effective, source: 'trm' });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});
