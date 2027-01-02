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
      name: 'Ver planos'
    })).toHaveAttribute('href', '#planos');
    await expect(page.getByText('R$ 59,90')).toBeVisible();
    await expect(page.getByText('R$ 89,90')).toBeVisible();
    await expect(page.getByText('R$ 129,90')).toBeVisible();
    await expect(page.getByRole('heading', {
      name: '14 dias grátis para testar.'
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
  await expect(hero.getByText('DEMO', { exact: true })).toBeVisible();

  const agendaTab = hero.getByRole('tab', { name: 'Agenda' });
  await agendaTab.click();
  await expect(agendaTab).toHaveAttribute('aria-selected', 'true');
  await expect(hero.getByRole('tabpanel')).toContainText('Agenda de hoje');

  await agendaTab.press('ArrowRight');
  const commissionsTab = hero.getByRole('tab', { name: 'Comissões' });
  await expect(commissionsTab).toHaveAttribute('aria-selected', 'true');
  await expect(hero.getByRole('tabpanel')).toContainText('Total do dia');
  await expect(hero.getByRole('tabpanel')).toContainText('R$ 512,00');

  // Demonstração embutida em etapas dentro do celular: serviço,
  // profissional, data e hora e confirmação, cada etapa cabendo na
  // moldura sem rolagem interna.
  const fitsPhone = async () => expect(await hero
    .locator('.landing-hero-phone-body').evaluate(
      (body) => body.scrollHeight <= body.clientHeight + 1
        && body.scrollWidth <= body.clientWidth + 1
    )).toBe(true);
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();
  await expect(hero.getByRole('button', { name: 'Continuar' })).toBeVisible();
  await expect(hero.getByRole('button', { name: 'Confirmar agendamento' }))
    .toHaveCount(0);
  await fitsPhone();

  await hero.getByRole('button', { name: /Corte 40 min/ }).click();
  await hero.getByRole('button', { name: 'Continuar' }).click();
  await expect(hero.getByText('Escolha o profissional')).toBeVisible();
  await fitsPhone();
  await hero.getByRole('button', { name: /Thiago/ }).click();
  await hero.getByRole('button', { name: 'Continuar' }).click();

  await expect(hero.getByText('Escolha o dia e o horário')).toBeVisible();
  await fitsPhone();
  await hero.getByRole('button', { name: '10:30' }).click();
  await hero.getByRole('button', { name: 'Continuar' }).click();

  await expect(hero.getByText('Confira e confirme')).toBeVisible();
  await expect(hero.getByText(/Corte com Thiago/)).toBeVisible();
  await fitsPhone();
  await hero.getByRole('button', { name: 'Confirmar agendamento' }).click();
  await expect(hero.getByText('Horário reservado na demonstração.'))
    .toBeVisible();
  await hero.getByRole('button', { name: 'Ver de novo' }).click();
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();

  await hero.getByRole('button', { name: 'Recarregar' }).click();
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();
});

test('interactive hero on mobile: panel hidden, demo ready on load', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://e2e.supabase.test/**', route => route.abort());

  await page.goto('/');

  const hero = page.locator('.landing-hero-visual');
  await expect(hero.locator('.landing-hero-panel')).toBeHidden();
  await expect(hero.getByText('Agendamento público · demonstração'))
    .toBeVisible();
  // Sem portão: a demonstração já está montada na carga.
  await expect(hero.getByRole('button', { name: 'Testar o agendamento' }))
    .toHaveCount(0);
  await expect(hero.getByText('Escolha o serviço')).toBeVisible();
  await expect(hero.getByRole('button', { name: 'Continuar' })).toBeVisible();
  // Fluxo inteiro tocável no mobile, etapa por etapa, sem rolagem
  // dentro da moldura.
  for (const heading of [
    'Escolha o profissional',
    'Escolha o dia e o horário',
    'Confira e confirme'
  ]) {
    await hero.getByRole('button', { name: 'Continuar' }).click();
    await expect(hero.getByText(heading)).toBeVisible();
    expect(await hero.locator('.landing-hero-phone-body').evaluate(
      (body) => body.scrollHeight <= body.clientHeight + 1
        && body.scrollWidth <= body.clientWidth + 1
    )).toBe(true);
  }
  await hero.getByRole('button', { name: 'Confirmar agendamento' }).click();
  await expect(hero.getByText('Horário reservado na demonstração.'))
    .toBeVisible();
  expect(await page.evaluate(
    () => document.documentElement.scrollWidth <= innerWidth + 1
  )).toBe(true);
});

for (const [width, height] of [[1440, 900], [1280, 800]] as const) {
  test(`hero composition at ${width}x${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('https://e2e.supabase.test/**', route => route.abort());

    await page.goto('/');

    await expect(page.locator('#splash-screen')).toBeHidden();
    await expect(page.getByRole('heading', {
      level: 1,
      name: 'Chega de fechar o mês no caderno.'
    })).toBeVisible();
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    )).toBe(true);

    const copy = await page.locator('.landing-hero-copy').boundingBox();
    const stage = await page.locator('.landing-hero-stage').boundingBox();
    const panel = await page.locator('.landing-hero-panel').boundingBox();
    const phone = await page.locator('.landing-hero-phone').boundingBox();
    const lastTab = await page.getByRole('tab', { name: 'Comissões' })
      .boundingBox();
    expect(copy && stage && panel && phone && lastTab).toBeTruthy();
    if (copy && stage && panel && phone && lastTab) {
      // Grade real no desktop; abaixo de 1280px, coluna única.
      if (width >= 1280) {
        expect(stage.x - (copy.x + copy.width)).toBeGreaterThanOrEqual(47);
      } else {
        expect(stage.y).toBeGreaterThanOrEqual(copy.y + copy.height);
      }
      // Celular 300x600 sobrepondo no máximo 80px da borda do painel.
      expect(Math.round(phone.width)).toBe(300);
      expect(Math.round(phone.height)).toBe(600);
      expect(panel.x + panel.width - phone.x).toBeLessThanOrEqual(81);
      // Última aba a pelo menos 16px da moldura do celular.
      expect(phone.x - (lastTab.x + lastTab.width))
        .toBeGreaterThanOrEqual(16);
    }

    // Painel sem barra horizontal e coluna Valor fora da área do celular.
    expect(await page.evaluate(() => Array.from(
      document.querySelectorAll('.landing-hero-panel .landing-table-wrap')
    ).every((wrap) => wrap.scrollWidth <= wrap.clientWidth + 1))).toBe(true);
    const valorCell = await page.locator(
      '.landing-hero-panel .landing-table tbody tr:first-child td:last-child'
    ).boundingBox();
    expect(valorCell && phone
      && valorCell.x + valorCell.width <= phone.x - 4).toBe(true);

    // Nota do piloto legível, sem sobreposição com o visual.
    const note = await page.locator('.landing-hero-note').boundingBox();
    expect(note && stage && note.y + note.height <= stage.y + stage.height)
      .toBe(true);
    await expect(page.locator('.landing-hero-note'))
      .toContainText('14 dias grátis no plano Essencial.');

    // Valores dos KPIs sem quebra nem corte.
    const kpiOverflow = await page.evaluate(() => Array.from(
      document.querySelectorAll('.landing-hero-panel .landing-kpis dd')
    ).some((dd) => dd.scrollWidth > dd.clientWidth + 1));
    expect(kpiOverflow).toBe(false);

    // CTAs e botão principal do celular visíveis na primeira tela.
    if (width >= 1280) {
      for (const name of ['Começar agora', 'Ver planos']) {
        const box = await page.getByRole('link', { name }).first()
          .boundingBox();
        expect(box && box.y + box.height <= height).toBe(true);
      }
    }
    const continueBox = await page.locator('.landing-hero-visual')
      .getByRole('button', { name: 'Continuar' }).boundingBox();
    expect(continueBox && continueBox.y >= 0).toBe(true);
    if (width >= 1280) {
      expect(continueBox && continueBox.y + continueBox.height <= height)
        .toBe(true);
    }
    if (phone && continueBox) {
      expect(continueBox.y + continueBox.height)
        .toBeLessThanOrEqual(phone.y + phone.height);
    }

    await page.locator('.landing-hero').screenshot({
      path: testInfo.outputPath(`landing-hero-${width}.png`)
    });
  });
}

test('hero composition at 390x844 without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://e2e.supabase.test/**', route => route.abort());

  await page.goto('/');

  await expect(page.locator('#splash-screen')).toBeHidden();
  const hero = page.locator('.landing-hero-visual');
  const phone = await hero.locator('.landing-hero-phone').boundingBox();
  expect(phone && phone.width <= 340).toBe(true);
  expect(phone && Math.round(phone.height)).toBe(600);
  await expect(hero.getByRole('button', { name: 'Continuar' })).toBeVisible();
  expect(await hero.locator('.landing-hero-phone-body').evaluate(
    (body) => body.scrollHeight <= body.clientHeight + 1
      && body.scrollWidth <= body.clientWidth + 1
  )).toBe(true);
  expect(await page.evaluate(
    () => document.documentElement.scrollWidth <= innerWidth + 1
  )).toBe(true);
});

