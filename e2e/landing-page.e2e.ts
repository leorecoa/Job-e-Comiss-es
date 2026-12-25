import { expect, test } from 'playwright/test';

const sizes = [[390, 844], [768, 1024], [1440, 900]];

for (const [width, height] of sizes) {
  test(`public landing at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.route('https://e2e.supabase.test/**', route => route.abort());

    await page.goto('/');

    await expect(page.getByRole('heading', {
      level: 1,
      name: 'Chega de fechar o mês no caderno.'
    })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Começar agora' }).first())
      .toHaveAttribute('href', '/cadastro');
    await expect(page.getByRole('link', {
      name: 'Ver o agendamento público'
    })).toHaveAttribute('href', '/book');
    await expect(page.getByText('R$ 49,90')).toBeVisible();
    await expect(page.getByText('R$ 79,90')).toBeVisible();
    await expect(page.getByRole('heading', {
      name: 'Grátis durante o piloto.'
    })).toBeVisible();
    await expect(page.getByText('Preciso instalar algo?')).toBeVisible();
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    )).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`landing-${width}.png`),
      fullPage: true
    });
  });
}

test('public entry points keep signup, login and Android start separate', async ({ page }) => {
  await page.route('https://e2e.supabase.test/**', route => route.abort());

  await page.goto('/book');
  await expect(page.getByRole('heading', {
    name: 'Assim seu cliente agenda sozinho.'
  })).toBeVisible();
  await expect(page.getByText('Este link expirou ou está incompleto'))
    .toHaveCount(0);

  await page.goto('/cadastro');
  await expect(page.getByRole('heading', { name: 'Criar acesso' })).toBeVisible();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(page.getByRole('heading', {
    level: 1,
    name: 'Chega de fechar o mês no caderno.'
  })).toBeVisible();

  await page.goto('/entrar');
  await expect(page.getByRole('heading', { name: 'Entrar no painel' })).toBeVisible();

  await page.goto('/?origem=app-android');
  await expect(page.getByRole('heading', { name: 'Entrar no painel' })).toBeVisible();
  await expect(page.getByRole('heading', {
    name: 'Chega de fechar o mês no caderno.'
  })).toHaveCount(0);
});

test('interactive hero: tabs, keyboard and embedded booking demo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://e2e.supabase.test/**', route => route.abort());

  await page.goto('/');

  const hero = page.locator('.landing-hero-visual');
  await expect(hero.getByText('DEMO · dados fictícios')).toBeVisible();

  const agendaTab = hero.getByRole('tab', { name: 'Agenda' });
  await agendaTab.click();
  await expect(agendaTab).toHaveAttribute('aria-selected', 'true');
  await expect(hero.getByRole('tabpanel')).toContainText('Agenda de hoje');

  await agendaTab.press('ArrowRight');
  const commissionsTab = hero.getByRole('tab', { name: 'Comissões' });
  await expect(commissionsTab).toHaveAttribute('aria-selected', 'true');
  await expect(hero.getByRole('tabpanel')).toContainText('Total do dia');
  await expect(hero.getByRole('tabpanel')).toContainText('R$ 512,00');

  // Demonstração embutida: serviço -> profissional -> data e hora -> confirmar
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();
  await hero.getByRole('button', { name: 'Continuar' }).click();
  await expect(hero.getByText('Escolha o profissional')).toBeVisible();
  await hero.getByRole('button', { name: 'Continuar' }).click();
  await expect(hero.getByText('Escolha o dia e o horário')).toBeVisible();
  await hero.getByRole('button', { name: 'Continuar' }).click();
  await hero.getByRole('button', { name: 'Confirmar agendamento' }).click();
  await expect(hero.getByText('Horário reservado na demonstração.'))
    .toBeVisible();

  await hero.getByRole('button', { name: 'Recarregar' }).click();
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();
});

test('interactive hero on mobile: panel hidden, demo mounts on tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://e2e.supabase.test/**', route => route.abort());

  await page.goto('/');

  const hero = page.locator('.landing-hero-visual');
  await expect(hero.locator('.landing-hero-panel')).toBeHidden();
  await expect(hero.getByText('Agendamento público · demonstração'))
    .toBeVisible();
  await hero.getByRole('button', { name: 'Testar o agendamento' }).click();
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();
  expect(await page.evaluate(
    () => document.documentElement.scrollWidth <= innerWidth + 1
  )).toBe(true);
});
