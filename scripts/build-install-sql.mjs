import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('supabase/migrations');
const files = fs.readdirSync(dir).filter((file) => file.endsWith('.sql')).sort();
const header = `-- ============================================================================
-- INVISIBLE PARTNER OS — instalador único
-- Generado desde supabase/migrations el ${new Date().toISOString()}
-- Pégalo completo en Supabase → SQL Editor y ejecútalo una sola vez.
-- Cada migración se ejecuta en su propia transacción.
-- ============================================================================

`;
const body = files
  .map(
    (file) =>
      `\nbegin;\n\n-- >>> ${file}\n${fs
        .readFileSync(path.join(dir, file), 'utf8')
        .trim()}\n\ncommit;\n`
  )
  .join('\n');
fs.writeFileSync(path.resolve('supabase/install.sql'), header + body);
console.log(`supabase/install.sql generado con ${files.length} migraciones.`);

// Upgrade file for databases that already have 0001–0010 applied.
const upgradeFiles = [
  '0011_partial_refund_status.sql',
  '0012_roadmap_v2.sql',
  '0013_audit_fixes.sql',
];
const upgradeHeader = `-- ============================================================================
-- INVISIBLE PARTNER OS 2.0 — actualización sobre una base 1.1.x
-- Aplica las migraciones 0011, 0012 y 0013. No borra datos existentes.
-- Cada migración se ejecuta en su propia transacción.
-- Generado el ${new Date().toISOString()}
-- Pégalo completo en Supabase → SQL Editor y ejecútalo una sola vez.
-- ============================================================================

`;
const upgradeBody = upgradeFiles
  .map(
    (file) =>
      `begin;\n\n-- >>> ${file}\n${fs
        .readFileSync(path.join(dir, file), 'utf8')
        .trim()}\n\ncommit;\n`
  )
  .join('\n');
fs.writeFileSync(
  path.resolve('supabase/install-2.0.sql'),
  `${upgradeHeader}\n${upgradeBody}`
);
console.log('supabase/install-2.0.sql generado con las migraciones 0011, 0012 y 0013.');

// Focused upgrade for databases already running 2.0.1.
const auditHeader = `-- ============================================================================
-- INVISIBLE PARTNER OS 2.0.2 — correcciones de auditoría
-- Aplica únicamente la migración 0013 sobre una base 2.0.1.
-- No borra datos existentes. Ejecútalo completo en Supabase → SQL Editor.
-- Generado el ${new Date().toISOString()}
-- ============================================================================

`;
fs.writeFileSync(
  path.resolve('supabase/install-2.0.2.sql'),
  `${auditHeader}\nbegin;\n\n-- >>> 0013_audit_fixes.sql\n${fs
    .readFileSync(path.join(dir, '0013_audit_fixes.sql'), 'utf8')
    .trim()}\n\ncommit;\n`
);
console.log('supabase/install-2.0.2.sql generado con la migración 0013.');
