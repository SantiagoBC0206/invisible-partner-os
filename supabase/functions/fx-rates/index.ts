import { json, badRequest, handleOptions } from '../_shared/http.ts';
import { adminClient, requireUser, requireWorkspaceRole } from '../_shared/supabase.ts';

const CURRENCIES = ['COP', 'EUR', 'MXN', 'GBP', 'BRL', 'CAD', 'ARS', 'CLP', 'PEN'] as const;

async function officialTrm() {
  const res = await fetch(
    'https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=1&$order=vigenciadesde%20DESC',
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) throw new Error(`datos.gov.co ${res.status}`);
  const rows = await res.json();
  const row = rows?.[0];
  const rate = Number(row?.valor);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('La respuesta oficial no contiene una TRM válida.');
  return {
    rate,
    effective_date: String(row.vigenciadesde ?? new Date().toISOString()).slice(0, 10),
    source: 'trm' as const
  };
}

async function marketRates() {
  const sources = [
    {
      name: 'open.er-api.com',
      url: 'https://open.er-api.com/v6/latest/USD',
      parse: (body: any): Record<string, number> | null => {
        if (body?.result !== 'success' || !body?.rates) return null;
        return body.rates;
      }
    },
    {
      name: 'api.frankfurter.app',
      url: 'https://api.frankfurter.app/latest?from=USD',
      parse: (body: any): Record<string, number> | null => {
        if (!body?.rates || typeof body.rates !== 'object') return null;
        return body.rates;
      }
    }
  ];
  const failures: string[] = [];

  for (const source of sources) {
    try {
      const res = await fetch(source.url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`${source.name} ${res.status}`);
      const rates = source.parse(await res.json());
      if (!rates) throw new Error(`${source.name} no devolvió cotizaciones.`);
      return {
        effective_date: new Date().toISOString().slice(0, 10),
        rates
      };
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }

  throw new Error(`Fuentes de mercado no disponibles: ${failures.join(' | ')}`);
}

async function upsertRate(
  admin: ReturnType<typeof adminClient>,
  workspaceId: string,
  base: string,
  quote: string,
  rate: number,
  source: 'trm' | 'market',
  effectiveDate: string
) {
  if (!Number.isFinite(rate) || rate <= 0) return;
  const { error } = await admin.from('fx_rates').upsert({
    workspace_id: workspaceId,
    base_currency: base,
    quote_currency: quote,
    rate: Number(rate.toFixed(10)),
    source,
    effective_date: effectiveDate
  }, { onConflict: 'workspace_id,base_currency,quote_currency,source,effective_date' });
  if (error) throw new Error(error.message);
}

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

  const admin = adminClient();
  const { data: workspace, error: workspaceError } = await admin
    .from('workspaces')
    .select('base_currency')
    .eq('id', workspaceId)
    .single();
  if (workspaceError || !workspace) return badRequest(workspaceError?.message ?? 'Espacio no encontrado.', 404);
  const base = String(workspace.base_currency ?? 'COP').toUpperCase();

  const warnings: string[] = [];
  const written: { base: string; quote: string; rate: number; source: string; effective_date: string }[] = [];

  const [officialResult, marketResult] = await Promise.allSettled([officialTrm(), marketRates()]);
  let official: Awaited<ReturnType<typeof officialTrm>> | null = null;
  let market: Awaited<ReturnType<typeof marketRates>> | null = null;

  if (officialResult.status === 'fulfilled') official = officialResult.value;
  else warnings.push(`TRM oficial no disponible: ${officialResult.reason instanceof Error ? officialResult.reason.message : String(officialResult.reason)}`);

  if (marketResult.status === 'fulfilled') market = marketResult.value;
  else warnings.push(`Cotizaciones de mercado no disponibles: ${marketResult.reason instanceof Error ? marketResult.reason.message : String(marketResult.reason)}`);

  try {
    if (official) {
      await upsertRate(admin, workspaceId, 'USD', 'COP', official.rate, 'trm', official.effective_date);
      written.push({ base: 'USD', quote: 'COP', rate: official.rate, source: 'trm', effective_date: official.effective_date });
    }

    if (market) {
      const usdQuotes: Record<string, number> = {};
      for (const currency of CURRENCIES) {
        const rate = Number(market.rates[currency]);
        if (!Number.isFinite(rate) || rate <= 0) continue;
        usdQuotes[currency] = rate;
        // Do not let a market quote silently replace the official USD/COP TRM.
        if (currency === 'COP' && official) continue;
        await upsertRate(admin, workspaceId, 'USD', currency, rate, 'market', market.effective_date);
        written.push({ base: 'USD', quote: currency, rate, source: 'market', effective_date: market.effective_date });
      }

      // Store cross rates to the workspace base currency so EUR→COP, MXN→COP
      // and similar operations do not depend on manual entries.
      if (base !== 'USD' && usdQuotes[base]) {
        for (const [currency, rate] of Object.entries(usdQuotes)) {
          if (currency === base || currency === 'USD') continue;
          const cross = usdQuotes[base] / rate;
          await upsertRate(admin, workspaceId, currency, base, cross, 'market', market.effective_date);
          written.push({ base: currency, quote: base, rate: cross, source: 'market', effective_date: market.effective_date });
        }
      }
    }

    if (!official && market?.rates?.COP) {
      const fallback = Number(market.rates.COP);
      await upsertRate(admin, workspaceId, 'USD', 'COP', fallback, 'market', market.effective_date);
      written.push({ base: 'USD', quote: 'COP', rate: fallback, source: 'market', effective_date: market.effective_date });
      warnings.push('Se usó la cotización de mercado para USD/COP porque la TRM oficial no respondió.');
    }
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'No se pudieron guardar las tasas.' }, 502);
  }

  if (!written.length) {
    return json({ error: 'Ninguna fuente de tasas respondió. Se conserva la última tasa válida.', warnings }, 502);
  }

  const primary = written.find((item) => item.base === 'USD' && item.quote === 'COP') ?? written[0];
  return json({
    ok: true,
    base,
    rate: primary.rate,
    effective_date: primary.effective_date,
    source: primary.source,
    trm: official,
    rates: written,
    warnings
  });
});
