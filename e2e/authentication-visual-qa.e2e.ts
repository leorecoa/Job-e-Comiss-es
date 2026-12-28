import { expect, test, type Page } from 'playwright/test';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 800 }
];

const assertNoHorizontalOverflow = async (page: Page) => {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
};

test.describe('authentication visual QA', () => {
  test('/cadastro/barbeiro uses the regular authentication entry point', async ({ page }) => {
    await page.goto('/cadastro/barbeiro?role=barber#role=barber');

    await expect(page.getByRole('heading', { name: 'Entrar no painel' })).toBeVisible();
    await expect(page.getByText('Este cadastro cria um acesso de barbeiro.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Criar acesso', exact: true }).click();
    await expect(page.getByText('Sou dono de barbearia')).toBeVisible();
    await expect(page.getByText('Sou barbeiro convidado')).toBeVisible();
    await expect(page.getByRole('radio', { name: /Sou dono de barbearia/ })).toBeChecked();
    await page.getByText('Sou barbeiro convidado').click();
    await expect(page.getByRole('radio', { name: /Sou barbeiro convidado/ })).toBeChecked();
  });

  test('keeps login and signup accessible across required viewports without external fonts', async ({ page }) => {
    await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
    await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
    await page.route('https://e2e.supabase.test/**', (route) => route.abort());

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto('/entrar');
      await expect(page.getByRole('heading', { name: 'Entrar no painel' })).toBeVisible();
      await expect(page.getByLabel('E-mail')).toHaveAttribute('autocomplete', 'email');
      await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('autocomplete', 'current-password');
      await expect(page.getByRole('button', { name: 'Esqueci minha senha' })).toBeVisible();
      await page.getByLabel('Senha', { exact: true }).fill('segredo1');
      await page.getByRole('button', { name: 'Mostrar senha' }).click();
      await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'text');
      await page.getByRole('button', { name: 'Ocultar senha' }).click();
      await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'password');
      await assertNoHorizontalOverflow(page);

      await page.getByRole('button', { name: 'Criar acesso' }).click();
      await expect(page.getByLabel('Nome')).toHaveAttribute('autocomplete', 'name');
      await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
      await expect(page.getByText('Sou dono de barbearia')).toBeVisible();
      await expect(page.getByText('Pelo menos 8 caracteres')).toBeVisible();
      await expect(page.getByText(/Força da senha/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Voltar', exact: true })).toBeVisible();
      await assertNoHorizontalOverflow(page);
    }
  });

  test('password recovery explains the email-link flow with progress and back', async ({ page }) => {
    await page.route('https://e2e.supabase.test/**', (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/entrar');
    await page.getByRole('button', { name: 'Esqueci minha senha' }).click();
    await expect(page.getByRole('heading', { name: 'Recuperar senha' })).toBeVisible();
    await expect(page.getByLabel('Progresso da recuperação de senha')).toBeVisible();
    await expect(page.getByText('Link no email')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Voltar', exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Entrar no painel' })).toBeVisible();
  });

  test('supports keyboard focus and 200 percent zoom without losing the primary action', async ({ page }) => {
    await page.route('https://e2e.supabase.test/**', (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/entrar');

    const emailField = page.getByLabel('E-mail');
    for (let step = 0; step < 8 && !(await emailField.evaluate((element) => element === document.activeElement)); step += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(emailField).toBeFocused();
    await page.setViewportSize({ width: 195, height: 422 });
    await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});
