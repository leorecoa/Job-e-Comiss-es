import { expect, test } from 'playwright/test';

test.describe('owner auth callback', () => {
  test('supports direct refresh, cleans invalid parameters, and never follows external redirect', async ({ page }) => {
    const consoleMessages: string[] = [];
    page.on('console', (message) => consoleMessages.push(message.text()));

    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());

    await page.goto(
      '/auth/callback?error=access_denied&error_description=sensitive&redirect=https://evil.example',
      { waitUntil: 'load' }
    );

    await expect(page.getByRole('heading', { name: 'Não foi possível confirmar seu e-mail' })).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/auth\/callback$/);
    expect(page.url()).not.toContain('evil.example');
    expect(consoleMessages.join('\n')).not.toMatch(/access_denied|sensitive|evil\.example/);
  });
});
