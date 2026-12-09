import { expect, test } from '@playwright/test';

test.skip(!process.env.VITE_SUPABASE_URL, 'Requiere VITE_SUPABASE_URL configurada');

test('muestra la pantalla de acceso o la advertencia de configuración', async ({ page }) => {
  await page.goto('/login');
  const loginHeading = page.getByRole('heading', { name: /inicia sesión/i });
  const setupHeading = page.getByRole('heading', { name: /falta conectar supabase/i });
  await expect(loginHeading.or(setupHeading)).toBeVisible();
});

test('una ruta protegida redirige al acceso', async ({ page }) => {
  await page.goto('/ventas');
  await expect(page).toHaveURL(/\/login|\/$/);
});
