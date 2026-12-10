#!/usr/bin/env node

const token = process.env.SUPABASE_ACCESS_TOKEN;
const projectRef = process.env.SUPABASE_PROJECT_REF || process.argv[2];

if (!token || !projectRef) {
  console.error(
    [
      'Falta configuración para desactivar el registro público.',
      'Ejecuta:',
      '  SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... node scripts/disable-public-signup.mjs',
      'o pasa el project ref como argumento y define SUPABASE_ACCESS_TOKEN.',
      'También puedes desactivarlo en Supabase Dashboard → Authentication → Providers → Email → Disable signup.',
    ].join('\n'),
  );
  process.exit(1);
}

const response = await fetch(
  `https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/config/auth`,
  {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ disable_signup: true }),
  },
);

if (!response.ok) {
  const body = await response.text();
  console.error(`Supabase rechazó la configuración (${response.status}): ${body.slice(0, 500)}`);
  process.exit(1);
}

console.log('Registro público desactivado. Las cuentas nuevas requieren el flujo privado de administración.');
