import { expect, test } from 'playwright/test';

// TEMP-DIAG etapa C: surface failure as a GitHub annotation (removed before merge).
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    const detail = testInfo.errors.map(e => (e.message || '').replace(/\s+/g, ' ')).join(' | ').slice(0, 600);
    console.log(`::error title=E2EFAIL::${testInfo.title} :: ${detail}`);
  }
});

test.describe('owner auth callback', () => {
  test('supports direct refresh, cleans invalid parameters, and never follows external redirect', async ({ page }) => {
    const consoleMessages: string[] = [];
    page.on('console', (message) => consoleMessages.push(message.text()));

    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());

    await page.goto(
      '/auth/callback?error=access_denied&error_description=sensitive&redirect=https://evil.example',
      { waitUntil: 'load' }
    );

    await expect(page.getByRole('heading', { name: 'Nao foi possivel confirmar seu email' })).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/callback$/);
    expect(page.url()).not.toContain('evil.example');
    expect(consoleMessages.join('\n')).not.toMatch(/access_denied|sensitive|evil\.example/);
  });
});
