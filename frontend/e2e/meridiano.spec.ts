import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const adminEmail = 'admin@meridiano.test';
const viewerEmail = 'lector@meridiano.test';
const demoPassword = process.env.E2E_DEMO_PASSWORD ?? 'MeridianoDemo2026!';
const evidencePath = process.env.E2E_EVIDENCE_DIR;

async function login(page: Page, email = adminEmail) {
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(demoPassword);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Resumen', exact: true })).toBeVisible();
}

async function navigate(page: Page, label: string) {
  await page.getByRole('navigation').getByText(label, { exact: true }).click();
}

async function capture(page: Page, name: string) {
  if (!evidencePath) return;
  await mkdir(evidencePath, { recursive: true });
  await page.screenshot({ path: resolve(evidencePath, `${name}.png`), animations: 'disabled', fullPage: true });
}

async function downloadText(download: Download) {
  const path = await download.path();
  expect(path).toBeTruthy();
  return readFile(path!, 'utf8');
}

async function temporaryProject(page: Page) {
  await navigate(page, 'Proyectos');
  const projectKey = `QA${Date.now().toString(36).slice(-8).toUpperCase()}`;
  const projectName = `Proyecto de verificación ${projectKey}`;
  const projectCard = page.getByRole('article').filter({ hasText: projectKey });
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Crear proyecto' });
  await dialog.getByLabel('Nombre', { exact: true }).fill(projectName);
  await dialog.getByLabel(/^Clave/).fill(projectKey);
  await dialog.getByLabel('Presupuesto (€)').fill('250');
  await dialog.getByRole('button', { name: 'Crear proyecto', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  return { projectCard, projectName };
}

async function removeProject(page: Page, card: Locator) {
  await navigate(page, 'Proyectos');
  await card.getByRole('button', { name: /^Eliminar / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar proyecto' }).click();
  await expect(card).toHaveCount(0);
}

test('la sesión persiste al recargar y se cierra desde la interfaz', async ({ page }) => {
  await login(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Resumen', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Menú de cuenta' }).click();
  await page.getByText('Cerrar sesión', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
});

test('el tablero mueve una actividad, la guarda y refleja el cambio en el historial', async ({ page }) => {
  await login(page);
  await navigate(page, 'Tablero');
  const issueTitle = 'Preparar pruebas de accesibilidad';
  const origin = page.getByTestId('kanban-column-todo');
  const destination = page.getByTestId('kanban-column-in_progress');
  const issueCard = page.getByTestId(/^issue-card-/).filter({ hasText: issueTitle });
  await expect(origin.getByRole('button', { name: issueTitle })).toBeVisible();
  await capture(page, '02-tablero-escritorio');
  try {
    await issueCard.dragTo(destination, {
      sourcePosition: { x: 10, y: 12 }, targetPosition: { x: 25, y: 20 },
    });
    await expect(destination.getByRole('button', { name: issueTitle })).toBeVisible();
    await page.reload();
    await expect(destination.getByRole('button', { name: issueTitle })).toBeVisible();
    await navigate(page, 'Historial');
    await expect(page.getByRole('heading', { name: 'Historial', exact: true })).toBeVisible();
    await expect(page.getByText(/ATL-8/).first()).toBeVisible();
  } finally {
    await navigate(page, 'Tablero');
    if (await destination.getByRole('button', { name: issueTitle }).isVisible()) {
      await issueCard.getByRole('combobox', { name: 'Cambiar estado de ATL-8' }).selectOption('todo');
      await expect(origin.getByRole('button', { name: issueTitle })).toBeVisible();
    }
  }
});

test('una tarea se planifica desde backlog, registra horas y conserva su dependencia', async ({ page }) => {
  await login(page);
  const taskName = `Tarea de verificación ${Date.now()}`;
  const sprintName = `Sprint de verificación ${Date.now()}`;
  const entryNote = 'Verificación de horas desde el navegador';
  const issue = page.getByRole('button', { name: taskName, exact: true });
  const dialog = page.getByRole('dialog');

  try {
    await navigate(page, 'Sprints');
    await page.getByRole('button', { name: 'Nuevo sprint', exact: true }).click();
    await dialog.getByLabel('Nombre del sprint').fill(sprintName);
    await dialog.getByRole('button', { name: 'Guardar sprint' }).click();
    await expect(page.getByRole('heading', { name: sprintName })).toBeVisible();

    await navigate(page, 'Tablero');
    await page.getByRole('button', { name: 'Experiencia de reserva', exact: true }).click();
    await dialog.getByRole('button', { name: 'Crear tarea', exact: true }).click();
    await expect(dialog.getByRole('combobox', { name: 'Tipo', exact: true })).toHaveValue('task');
    await dialog.getByLabel('Título').fill(taskName);
    await dialog.getByLabel('Horas estimadas').fill('4');
    await dialog.getByRole('button', { name: 'Guardar actividad' }).click();
    await expect(dialog).toHaveCount(0);

    await navigate(page, 'Backlog');
    await issue.click();
    await dialog.getByRole('combobox', { name: 'Sprint', exact: true }).selectOption({ label: sprintName });
    await dialog.getByRole('button', { name: 'Guardar actividad' }).click();
    await expect(issue).toHaveCount(0);

    await navigate(page, 'Sprints');
    const sprint = page.getByRole('article').filter({ has: page.getByRole('heading', { name: sprintName }) });
    await sprint.getByRole('button', { name: taskName }).click();
    await dialog.getByRole('button', { name: 'Registrar horas' }).click();
    await dialog.getByLabel('Horas', { exact: true }).fill('2.5');
    await dialog.getByLabel('Nota', { exact: true }).fill(entryNote);
    await dialog.getByRole('button', { name: 'Guardar horas' }).click();
    await expect(dialog.getByRole('heading', { name: 'Horas registradas 2,5 h' })).toBeVisible();
    await expect(dialog.getByText(entryNote)).toBeVisible();

    await dialog.getByRole('button', { name: 'Añadir dependencia' }).click();
    await dialog.getByRole('combobox', { name: 'Depende de', exact: true }).selectOption({ label: 'ATL-5 · Definir regla de cancelación' });
    await dialog.getByRole('button', { name: 'Guardar dependencia' }).click();
    await expect(dialog.getByRole('button', { name: /ATL-5.*Definir regla de cancelación/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cerrar diálogo' }).click();
    await page.reload();
    await sprint.getByRole('button', { name: taskName }).click();
    await expect(dialog.getByRole('button', { name: /ATL-5.*Definir regla de cancelación/ })).toBeVisible();
    await expect(dialog.getByText(entryNote)).toBeVisible();
  } finally {
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Cerrar diálogo' }).click();
    await navigate(page, 'Tablero');
    if (await issue.isVisible()) {
      await issue.click();
      await dialog.getByRole('button', { name: 'Eliminar actividad' }).click();
      await dialog.getByRole('button', { name: 'Confirmar eliminación' }).click();
      await expect(issue).toHaveCount(0);
    }
    await navigate(page, 'Sprints');
    const editSprint = page.getByRole('button', { name: `Editar sprint ${sprintName}` });
    if (await editSprint.isVisible()) {
      await editSprint.click();
      await dialog.getByRole('button', { name: 'Eliminar sprint' }).click();
      await dialog.getByRole('button', { name: 'Confirmar eliminación' }).click();
      await expect(editSprint).toHaveCount(0);
    }
  }
});

test('el panel responde a filtros, el tema se conserva y se puede navegar al cronograma', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Horas por semana' })).toBeVisible();
  await capture(page, '01-resumen-escritorio');
  const fourWeeks = page.getByRole('button', { name: 'Últimas 4 semanas' });
  const eightWeeks = page.getByRole('button', { name: 'Últimas 8 semanas' });
  await fourWeeks.click();
  await expect(fourWeeks).toHaveAttribute('aria-pressed', 'true');
  await eightWeeks.click();
  await expect(eightWeeks).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Cambiar a modo claro' })).toBeVisible();
  await navigate(page, 'Cronograma');
  await expect(page.getByRole('heading', { name: 'Cronograma', exact: true })).toBeVisible();
  const timeline = page.getByRole('region', { name: 'Cronograma desplazable' });
  await expect(timeline.getByText('ATL-3', { exact: true })).toBeVisible();
  const days = page.getByRole('button', { name: 'Días', exact: true });
  await days.click();
  await expect(days).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Ir a hoy', exact: true }).click();
  await expect.poll(() => timeline.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await capture(page, '03-cronograma-oscuro');
});

test('la transferencia descarga y vuelve a importar archivos JSON y CSV reales', async ({ page }) => {
  await login(page);
  await navigate(page, 'Importar y exportar');
  const [json] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar JSON', exact: true }).click(),
  ]);
  expect(json.suggestedFilename()).toMatch(/\.json$/);
  if (process.env.E2E_REPORT_EXPORT) await json.saveAs(process.env.E2E_REPORT_EXPORT);
  const jsonText = await downloadText(json);
  const exported = JSON.parse(jsonText);
  expect(JSON.stringify(exported)).toContain('Integrar avisos de reserva');
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar CSV', exact: true }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const csvText = await downloadText(csv);
  expect(csvText).toContain('Integrar avisos de reserva');
  expect(csvText.trim().split(/\r?\n/).length).toBeGreaterThan(2);

  const { projectCard } = await temporaryProject(page);
  try {
    await projectCard.getByRole('button', { name: 'Abrir proyecto', exact: true }).click();
    await navigate(page, 'Importar y exportar');
    for (const [format, content] of [['json', jsonText], ['csv', csvText]]) {
      await page.getByLabel('Archivo de importación').setInputFiles({
        name: `actividades.${format}`,
        mimeType: format === 'json' ? 'application/json' : 'text/csv',
        buffer: Buffer.from(content),
      });
      await page.getByRole('button', { name: 'Importar datos', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Importación completada' }))
        .toContainText(`${exported.issues.length} elementos`);
    }
    await navigate(page, 'Tablero');
    await expect(page.getByRole('button', { name: 'Integrar avisos de reserva', exact: true })).toHaveCount(2);
  } finally {
    await removeProject(page, projectCard);
  }
});

test('el administrador crea, abre, edita y retira un proyecto de prueba', async ({ page }) => {
  await login(page);
  const { projectCard, projectName } = await temporaryProject(page);
  const renamed = `${projectName} editado`;
  try {
    await expect(projectCard.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
    await projectCard.getByRole('button', { name: 'Abrir proyecto', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Resumen', exact: true })).toBeVisible();
    await navigate(page, 'Proyectos');
    await projectCard.getByRole('button', { name: `Editar ${projectName}`, exact: true }).click();
    const edit = page.getByRole('dialog', { name: 'Editar proyecto' });
    await edit.getByLabel('Nombre', { exact: true }).fill(renamed);
    await edit.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(projectCard.getByRole('heading', { name: renamed, exact: true })).toBeVisible();
  } finally {
    await removeProject(page, projectCard);
  }
});

test('el perfil de lectura puede ver el tablero y sus controles respetan el rol', async ({ page }) => {
  await login(page, viewerEmail);
  await expect(page.getByRole('navigation').getByText('Usuarios', { exact: true })).toHaveCount(0);
  await navigate(page, 'Tablero');
  await expect(page.getByRole('button', { name: 'Integrar avisos de reserva' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nueva actividad', exact: true })).toHaveCount(0);
});

test('desactivar una cuenta corta el acceso de su sesión activa', async ({ page, browser }) => {
  await login(page);
  const viewerContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const viewerPage = await viewerContext.newPage();
    await login(viewerPage, viewerEmail);
    await navigate(page, 'Usuarios');
    const row = page.getByRole('row').filter({ hasText: viewerEmail });
    const edit = row.getByRole('button', { name: /^Editar a / });
    const dialog = page.getByRole('dialog', { name: 'Editar usuario' });
    await edit.click();
    await dialog.getByLabel('Cuenta activa').uncheck();
    await dialog.getByRole('button', { name: 'Guardar cambios' }).click();
    try {
      await expect(row.getByText('Desactivada', { exact: true })).toBeVisible();
      await viewerPage.reload();
      await expect(viewerPage.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
    } finally {
      await edit.click();
      await dialog.getByLabel('Cuenta activa').check();
      await dialog.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(row.getByText('Activa', { exact: true })).toBeVisible();
    }
  } finally {
    await viewerContext.close();
  }
});

test('el acceso de un miembro cambia de editor a lector y se revoca desde el proyecto', async ({ page, browser }) => {
  await login(page);
  const { projectCard, projectName } = await temporaryProject(page);
  const viewerContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    await navigate(page, 'Accesos del proyecto');
    await page.getByRole('button', { name: 'Añadir miembro', exact: true }).click();
    const add = page.getByRole('dialog', { name: 'Añadir miembro' });
    await add.getByLabel('Correo electrónico').fill(viewerEmail);
    await add.getByLabel('Rol del proyecto').selectOption('editor');
    await add.getByRole('button', { name: 'Añadir miembro', exact: true }).click();
    const member = page.getByRole('row').filter({ hasText: viewerEmail });
    await expect(member.getByText('Editor', { exact: true })).toBeVisible();

    const viewerPage = await viewerContext.newPage();
    await login(viewerPage, viewerEmail);
    await navigate(viewerPage, 'Proyectos');
    await viewerPage.getByRole('article').filter({ hasText: projectName }).getByRole('button', { name: 'Abrir proyecto' }).click();
    await expect(viewerPage.getByRole('button', { name: 'Nueva actividad', exact: true })).toBeVisible();

    await member.getByRole('button', { name: /^Cambiar rol de / }).click();
    const change = page.getByRole('dialog', { name: /^Cambiar el acceso de / });
    await change.getByLabel('Rol del proyecto').selectOption('viewer');
    await change.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(member.getByText('Lector', { exact: true })).toBeVisible();
    await viewerPage.reload();
    await expect(viewerPage.getByRole('button', { name: 'Proyecto actual' })).toContainText(projectName);
    await expect(viewerPage.getByRole('button', { name: 'Buscar actividades' })).toBeEnabled();
    await expect(viewerPage.getByRole('button', { name: 'Nueva actividad', exact: true })).toHaveCount(0);

    await member.getByRole('button', { name: /^Quitar acceso a / }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Quitar acceso', exact: true }).click();
    await expect(member).toHaveCount(0);
    await viewerPage.reload();
    await expect(viewerPage.getByRole('button', { name: 'Buscar actividades' })).toBeEnabled();
    await expect(viewerPage.getByRole('button', { name: 'Proyecto actual' })).not.toContainText(projectName);
  } finally {
    await viewerContext.close();
    await removeProject(page, projectCard);
  }
});

test.describe('viewport móvil', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('el resumen mantiene los controles visibles dentro del ancho de pantalla', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
    await capture(page, '04-acceso-movil');
    await login(page);
    await expect(page.getByRole('heading', { name: 'Horas por semana' })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      screen: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.screen + 1);
    await capture(page, '05-resumen-movil');
    await page.getByRole('button', { name: 'Abrir navegación' }).click();
    await navigate(page, 'Tablero');
    await expect(page.getByRole('heading', { name: 'Tablero', exact: true })).toBeVisible();
    await expect(page.getByTestId('kanban-column-todo')).toBeVisible();
    const boardWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(boardWidth).toBeLessThanOrEqual(dimensions.screen + 1);
    await capture(page, '06-tablero-movil');
    await page.getByRole('button', { name: 'Abrir navegación' }).click();
    await navigate(page, 'Sprints');
    await expect(page.getByRole('heading', { name: 'Sprints del proyecto', exact: true })).toBeVisible();
    const sprintWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sprintWidth).toBeLessThanOrEqual(dimensions.screen + 1);
  });
});
