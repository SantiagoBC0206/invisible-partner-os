const ZERO_DECIMALS = new Set(['COP', 'CLP', 'JPY', 'PYG', 'KRW', 'VND']);

export function formatMoney(cents: number | null | undefined, currency = 'USD', compact = false): string {
  const value = (cents ?? 0) / 100;
  const digits = ZERO_DECIMALS.has(currency.toUpperCase()) ? 0 : 2;
  try {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      notation: compact ? 'compact' : 'standard',
      compactDisplay: 'short'
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString('es-CO', { maximumFractionDigits: digits })}`;
  }
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  return (value ?? 0).toLocaleString('es-CO', { maximumFractionDigits: digits });
}

export function formatPctFromBps(bps: number | null | undefined, digits = 1): string {
  return `${((bps ?? 0) / 100).toLocaleString('es-CO', { maximumFractionDigits: digits })}%`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '--';
  const date = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function monthStartISO(): string {
  const now = new Date();
  return toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
}

export function monthEndISO(): string {
  const now = new Date();
  return toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
}

export function yearStartISO(): string {
  return `${new Date().getFullYear()}-01-01`;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleDateString('es-CO', { month: 'short', year: '2-digit' });
}

/**
 * Parses user input in either Colombian (1.234,56) or US (1,234.56) notation
 * and returns integer cents. Never uses floating point for storage.
 */
export function parseAmountToCents(input: string | number): number {
  if (typeof input === 'number') return Math.round(input * 100);
  const raw = input.trim().replace(/[^\d.,-]/g, '');
  if (!raw) return 0;
  const negative = raw.startsWith('-');
  const body = raw.replace(/-/g, '');
  const lastDot = body.lastIndexOf('.');
  const lastComma = body.lastIndexOf(',');
  let normalized = body;

  if (lastDot !== -1 && lastComma !== -1) {
    const decimalSep = lastDot > lastComma ? '.' : ',';
    const thousandSep = decimalSep === '.' ? ',' : '.';
    normalized = body.split(thousandSep).join('').replace(decimalSep, '.');
  } else if (lastComma !== -1) {
    const decimals = body.length - lastComma - 1;
    normalized = decimals === 3 && body.length > 4 ? body.replace(/,/g, '') : body.replace(',', '.');
  } else if (lastDot !== -1) {
    const decimals = body.length - lastDot - 1;
    normalized = decimals === 3 && body.length > 4 ? body.replace(/\./g, '') : body;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) * (negative ? -1 : 1);
}

export function centsToInput(cents: number | null | undefined): string {
  return ((cents ?? 0) / 100).toFixed(2);
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function relativeDays(dateISO: string): number {
  const target = new Date(`${dateISO}T12:00:00`).getTime();
  return Math.round((target - Date.now()) / 86_400_000);
}
