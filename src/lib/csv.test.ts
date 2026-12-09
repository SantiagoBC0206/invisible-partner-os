import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('parses comma separated values with quoted fields', () => {
    const rows = parseCsv('fecha,producto,valor\n2026-01-01,"Curso, avanzado",97.00\n');
    expect(rows).toHaveLength(1);
    expect(rows[0].producto).toBe('Curso, avanzado');
  });

  it('supports semicolon separators and CRLF', () => {
    const rows = parseCsv('a;b\r\n1;2\r\n');
    expect(rows[0]).toEqual({ a: '1', b: '2' });
  });

  it('handles escaped quotes', () => {
    const rows = parseCsv('nombre,nota\n"Juan ""JP""",ok\n');
    expect(rows[0].nombre).toBe('Juan "JP"');
  });

  it('ignores blank lines', () => {
    const rows = parseCsv('a,b\n\n1,2\n\n');
    expect(rows).toHaveLength(1);
  });

  it('normalises headers to lowercase', () => {
    const rows = parseCsv('Fecha,Valor_Bruto\n2026-01-01,10\n');
    expect(Object.keys(rows[0])).toContain('valor_bruto');
  });
});
