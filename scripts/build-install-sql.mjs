
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('supabase/migrations');

const files = fs
  .readdirSync(dir)
  .filter((file) => file.endsWith('.sql'))
  .sort();

if (files.length === 0) {
  throw new Error('No SQL migrations were found.');
}

const header = `-- ============================================================================
-- INVISIBLE PARTNER OS - Unified SQL installer
-- Generated from supabase/migrations on ${new Date().toISOString()}
-- Run once on a NEW project. Do not use on an existing database.
-- Each migration runs in its own transaction.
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

fs.writeFileSync(
  path.resolve('supabase/install.sql'),
  header + body,
  'utf8'
);

console.log(`supabase/install.sql generated from ${files.length} migrations.`);
