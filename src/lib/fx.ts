import type { FxRateStatus } from '@/types/models';

/**
 * Latest-rate lookup with direct, inverse and USD triangulation. It never
 * invents a rate: when no path exists the caller must show the amount as
 * unconverted instead of silently mixing currencies.
 */
export function makeRateLookup(rates: FxRateStatus[]) {
  const find = (base: string, quote: string) =>
    rates.find((item) => item.base_currency === base && item.quote_currency === quote);

  return (from: string, to: string): number | null => {
    if (from === to) return 1;
    const direct = find(from, to);
    if (direct) return Number(direct.rate);
    const inverse = find(to, from);
    if (inverse) return 1 / Number(inverse.rate);

    const fromUsd = from === 'USD' ? 1 : Number(find(from, 'USD')?.rate ?? 0) || null;
    const toUsd = to === 'USD' ? 1 : Number(find(to, 'USD')?.rate ?? 0) || null;
    const fromUsdInverse = fromUsd ? null : find('USD', from);
    const toUsdInverse = toUsd ? null : find('USD', to);
    const resolvedFromUsd = fromUsd ?? (fromUsdInverse ? 1 / Number(fromUsdInverse.rate) : null);
    const resolvedToUsd = toUsd ?? (toUsdInverse ? 1 / Number(toUsdInverse.rate) : null);
    return resolvedFromUsd && resolvedToUsd ? resolvedToUsd / resolvedFromUsd : null;
  };
}
