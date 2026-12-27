import { expect, test } from '@playwright/test';

test('el teclado mueve una tarjeta y el tablero conserva su estado', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('admin@meridiano.test');
  await page.getByLabel('Contraseña', { exact: true }).fill(process.env.E2E_DEMO_PASSWORD ?? 'MeridianoDemo2026!');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.getByRole('navigation').getByText('Tablero', { exact: true }).click();

  const title = 'Prueba de navegación con teclado ' + Date.now();
  const dialog = page.getByRole('dialog');
  const issue = page.getByTestId(/^issue-card-/).filter({ hasText: title });
  await page.getByRole('button', { name: 'Nueva actividad', exact: true }).click();
  await dialog.getByLabel('Título', { exact: true }).fill(title);
  await dialog.getByRole('button', { name: 'Guardar actividad' }).click();

  try {
    await expect(page.getByTestId('kanban-column-todo').getByRole('button', { name: title })).toBeVisible();
    const status = issue.getByRole('combobox', { name: /^Cambiar estado/ });
    await status.focus();
    await expect(status).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const destination = page.getByTestId('kanban-column-in_progress');
    await expect(destination.getByRole('button', { name: title })).toBeVisible();
    await expect(status).toBeFocused();
    await page.reload();
    await expect(destination.getByRole('button', { name: title })).toBeVisible();
  } finally {
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Cerrar diálogo' }).click();
    if (await issue.isVisible()) {
      await issue.getByRole('button', { name: title }).click();
      await dialog.getByRole('button', { name: 'Eliminar actividad' }).click();
      await dialog.getByRole('button', { name: 'Confirmar eliminación' }).click();
      await expect(issue).toHaveCount(0);
    }
  }
});
