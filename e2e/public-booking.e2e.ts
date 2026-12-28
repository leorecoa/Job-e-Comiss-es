import { expect, test, type Page, type Route } from 'playwright/test';

const SUPABASE_URL = 'https://e2e.supabase.test';
const LEO_BARBERSHOP_ID = '0aaf2f1b-6e5d-4a4a-a90d-fd2008d397ce';
const GESTAO_BARBERSHOP_ID = '11111111-1111-4111-8111-111111111111';
const LEO_BARBER_ID = '6a1c35f2-deec-4528-82dc-10dccb601e56';
const OTHER_BARBER_ID = '49591f96-fcff-4cc1-b0bf-17d2932251c6';
const LEO_SERVICE_ID = '8b8a04ef-fd1d-40c9-98e1-c052345cf4b8';
const OTHER_SERVICE_ID = '4cbf9f97-598a-4574-8c72-95c94ec0aba5';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': '*',
  'content-type': 'application/json'
};

type MockBarbershop = {
  operational_timezone?: string | null;
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  logo_url: string | null;
  cover_image_url: string | null;
  description: string | null;
  instagram_url: string | null;
  whatsapp: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  business_hours: Record<string, { active: boolean; open: string; close: string }> | null;
  slot_step_minutes: number | null;
  active: boolean;
};

type MockBarber = {
  id: string;
  name: string;
  barbershop_id: string;
  active: boolean;
  photo_path?: string | null;
};

type MockService = {
  id: string;
  name: string;
  barbershop_id: string;
  price: number;
  duration_minutes: number;
  commission_rate: number;
  active: boolean;
};

type MockSlot = {
  barber_id: string;
  barber_name: string;
  barbershop_id: string;
  start_at: string;
  end_at: string;
  status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
};

type CapturedRequest = {
  method: string;
  url: string;
  body: unknown;
};

type MockScenario = {
  barbershops?: MockBarbershop[];
  barbers?: MockBarber[];
  services?: MockService[];
  slots?: MockSlot[];
  appointmentInsertResponse?: {
    status: number;
    body: unknown;
  };
  appointmentInsertDelayMs?: number;
};

const tomorrowDate = (): string => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
};

// Contraste WCAG de uma cor computada rgb() contra um fundo hexadecimal,
// para provar no render que texto na cor da loja não some no claro.
const contrastAgainst = (computedRgb: string, backgroundHex: string): number => {
  const parse = (value: string): number[] => value.startsWith('#')
    ? [1, 3, 5].map((offset) => parseInt(value.slice(offset, offset + 2), 16))
    : (value.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  const luminance = (channels: number[]): number => channels
    .map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    })
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const first = luminance(parse(computedRgb));
  const second = luminance(parse(backgroundHex));
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};

const allDaysBusinessHours = {
  sunday: { active: true, open: '09:00', close: '18:00' },
  monday: { active: true, open: '09:00', close: '18:00' },
  tuesday: { active: true, open: '09:00', close: '18:00' },
  wednesday: { active: true, open: '09:00', close: '18:00' },
  thursday: { active: true, open: '09:00', close: '18:00' },
  friday: { active: true, open: '09:00', close: '18:00' },
  saturday: { active: true, open: '09:00', close: '18:00' }
};

const leoBarbershop: MockBarbershop = {
  operational_timezone: 'America/Recife',
  id: LEO_BARBERSHOP_ID,
  name: 'leo do leo',
  slug: 'leo-do-leo',
  phone: '81999999999',
  address: 'Rua do Leo, 123',
  logo_url: null,
  cover_image_url: null,
  description: 'Agenda premium da leo do leo.',
  instagram_url: 'instagram.com/leo-do-leo',
  whatsapp: '81999999999',
  primary_color: '#f59e0b',
  secondary_color: '#0ea5e9',
  business_hours: allDaysBusinessHours,
  slot_step_minutes: 30,
  active: true
};

const gestaoBarbershop: MockBarbershop = {
  id: GESTAO_BARBERSHOP_ID,
  name: 'Gestão Máxima',
  slug: 'gestao-maxima',
  phone: '81888888888',
  address: 'Rua Central, 1',
  logo_url: null,
  cover_image_url: null,
  description: 'Não deve vazar para outro tenant.',
  instagram_url: null,
  whatsapp: null,
  primary_color: '#6366f1',
  secondary_color: '#22c55e',
  business_hours: allDaysBusinessHours,
  slot_step_minutes: 30,
  active: true
};

const scenarioDefaults: Required<MockScenario> = {
  barbershops: [leoBarbershop, gestaoBarbershop],
  barbers: [
    { id: LEO_BARBER_ID, name: 'test', barbershop_id: LEO_BARBERSHOP_ID, active: true },
    { id: '44ff8c5c-3a89-4ef0-98c1-d345c613fa00', name: 'Leo Inativo', barbershop_id: LEO_BARBERSHOP_ID, active: false },
    { id: OTHER_BARBER_ID, name: 'Barbeiro Gestão', barbershop_id: GESTAO_BARBERSHOP_ID, active: true }
  ],
  services: [
    { id: LEO_SERVICE_ID, name: 'corte', barbershop_id: LEO_BARBERSHOP_ID, price: 60, duration_minutes: 30, commission_rate: 50, active: true },
    { id: '4dc85c40-d7f9-4fc9-88bb-e202e56f1b9b', name: 'Serviço Inativo', barbershop_id: LEO_BARBERSHOP_ID, price: 80, duration_minutes: 45, commission_rate: 50, active: false },
    { id: OTHER_SERVICE_ID, name: 'combo gestão', barbershop_id: GESTAO_BARBERSHOP_ID, price: 70, duration_minutes: 50, commission_rate: 50, active: true }
  ],
  slots: [],
  appointmentInsertResponse: {
    status: 201,
    body: []
  },
  appointmentInsertDelayMs: 0
};

const toEqValue = (value: string | null): string | null => {
  if (!value) return value;
  return value.startsWith('eq.') ? decodeURIComponent(value.slice(3)) : decodeURIComponent(value);
};

const parseRequestBody = (route: Route): unknown => {
  const body = route.request().postData();
  if (!body) return null;

  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
};

const fulfillJson = async (route: Route, status: number, body: unknown) => {
  await route.fulfill({
    status,
    headers: CORS_HEADERS,
    body: JSON.stringify(body)
  });
};

const installSupabaseMocks = async (page: Page, scenario: MockScenario = {}) => {
  const state: Required<MockScenario> = {
    barbershops: scenario.barbershops ?? scenarioDefaults.barbershops,
    barbers: scenario.barbers ?? scenarioDefaults.barbers,
    services: scenario.services ?? scenarioDefaults.services,
    slots: scenario.slots ?? scenarioDefaults.slots,
    appointmentInsertResponse: scenario.appointmentInsertResponse ?? scenarioDefaults.appointmentInsertResponse,
    appointmentInsertDelayMs: scenario.appointmentInsertDelayMs ?? 0
  };

  const barbersRequests: string[] = [];
  const brandingRequests: string[] = [];
  const directBrandingRequests: string[] = [];
  const servicesRequests: string[] = [];
  const directServicesRequests: string[] = [];
  const directBarbersRequests: string[] = [];
  const slotRequests: CapturedRequest[] = [];
  const appointmentRequests: CapturedRequest[] = [];
  const appointmentReadRequests: CapturedRequest[] = [];

  // Verificação anti-robô configurada no ambiente de teste: o script
  // oficial é substituído por um dublê que entrega o token na hora.
  await page.route('https://challenges.cloudflare.com/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `window.turnstile = {
        render: (container, options) => { options.callback('e2e-turnstile-token'); return 'e2e-widget'; },
        reset: () => undefined,
        remove: () => undefined
      };`
    });
  });

  await page.route('**/api/public-booking/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname === '/api/public-booking/barbershop') {
      brandingRequests.push(request.url());
      const barbershop = state.barbershops.find((shop) => shop.slug === url.searchParams.get('slug') && shop.active) || null;
      await fulfillJson(route, 200, { barbershop });
      return;
    }

    if (url.pathname === '/api/public-booking/availability') {
      slotRequests.push({ method: request.method(), url: request.url(), body: null });
      const day = url.searchParams.get('local_date');
      const slots = [{ start_at: `${day}T09:00:00-03:00`, end_at: `${day}T09:45:00-03:00` }];
      await fulfillJson(route, 200, { slots });
      return;
    }

    if (url.pathname === '/api/public-booking/barbers') {
      barbersRequests.push(request.url());
      const shop = state.barbershops.find((candidate) => candidate.slug === url.searchParams.get('slug') && candidate.active);
      const barbers = state.barbers
        .filter((barber) => barber.barbershop_id === shop?.id && barber.active)
        .map((barber) => ({ ...barber, photo_path: barber.photo_path ?? null }));
      await fulfillJson(route, 200, { barbers });
      return;
    }

    if (url.pathname === '/api/public-booking/catalog') {
      servicesRequests.push(request.url());
      const shop = state.barbershops.find((candidate) => candidate.slug === url.searchParams.get('slug') && candidate.active);
      const services = state.services
        .filter((service) => service.barbershop_id === shop?.id && service.active)
        .map(({ id, name, price, duration_minutes }) => ({ id, name, price, duration_minutes }));
      await fulfillJson(route, 200, { services });
      return;
    }

    if (url.pathname === '/api/public-booking/create') {
      appointmentRequests.push({ method: request.method(), url: request.url(), body: parseRequestBody(route) });
      if (state.appointmentInsertDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, state.appointmentInsertDelayMs));
      }
      const configuredBody = state.appointmentInsertResponse.body as { message?: string } | null;
      const body = state.appointmentInsertResponse.status >= 400
        ? { code: configuredBody?.message || 'PUBLIC_BOOKING_UNAVAILABLE' }
        : { id: 'created-public-appointment' };
      await fulfillJson(route, state.appointmentInsertResponse.status, body);
      return;
    }

    await fulfillJson(route, 404, { code: 'NOT_FOUND' });
  });

  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: CORS_HEADERS
      });
      return;
    }

    if (url.pathname === '/auth/v1/user') {
      await fulfillJson(route, 401, { message: 'Auth session missing' });
      return;
    }

    if (url.pathname === '/rest/v1/barbershops') {
      directBrandingRequests.push(request.url());
      if (url.searchParams.get('select')?.split(',').includes('operational_timezone')) {
        await fulfillJson(route, 401, { code: '42501', message: 'permission denied for table barbershops' });
        return;
      }
      const slug = toEqValue(url.searchParams.get('slug'));
      const id = toEqValue(url.searchParams.get('id'));
      const active = toEqValue(url.searchParams.get('active'));

      const rows = state.barbershops.filter((shop) => {
        if (slug && shop.slug !== slug) return false;
        if (id && shop.id !== id) return false;
        if (active === 'true' && !shop.active) return false;
        return true;
      });

      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/barbers') {
      directBarbersRequests.push(request.url());
      await fulfillJson(route, 403, { message: 'Public booking must not access barbers directly' });
      return;
    }

    if (url.pathname === '/rest/v1/services') {
      directServicesRequests.push(request.url());
      await fulfillJson(route, 403, { message: 'Public booking must not access services directly' });
      return;
    }

    if (url.pathname === '/rest/v1/rpc/get_public_appointment_slots') {
      const body = parseRequestBody(route) as { p_barbershop_id?: string } | null;
      slotRequests.push({
        method: request.method(),
        url: request.url(),
        body
      });
      const barbershopId = body?.p_barbershop_id || null;

      const rows = state.slots.filter((slot) => (
        !barbershopId || slot.barbershop_id === barbershopId
      ));

      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/create_public_appointment') {
      appointmentRequests.push({
        method: request.method(),
        url: request.url(),
        body: parseRequestBody(route)
      });
      if (state.appointmentInsertDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, state.appointmentInsertDelayMs));
      }
      await fulfillJson(
        route,
        state.appointmentInsertResponse.status,
        state.appointmentInsertResponse.body
      );
      return;
    }

    if (url.pathname === '/rest/v1/appointments') {
      const captured = {
        method: request.method(),
        url: request.url(),
        body: parseRequestBody(route)
      };

      appointmentReadRequests.push(captured);
      await fulfillJson(route, 405, { message: 'Public booking must not access appointments directly' });
      return;
    }

    await fulfillJson(route, 404, { message: `Unhandled mock path: ${url.pathname}` });
  });

  return {
    brandingRequests,
    directBrandingRequests,
    directBarbersRequests,
    barbersRequests,
    servicesRequests,
    directServicesRequests,
    slotRequests,
    appointmentRequests,
    appointmentReadRequests
  };
};

const continueBookingStep = async (page: Page) => {
  await page.getByRole('button', { name: /Continuar/i }).click();
};

const fillValidPublicBookingForm = async (page: Page) => {
  // Etapa 1: Serviço. Etapa 2: Profissional. Etapa 3: Data e hora.
  await page.getByRole('button', { name: /corte/i }).click();
  await continueBookingStep(page);
  await page.getByRole('button', { name: /test/i }).click();
  await continueBookingStep(page);
  await page.locator('input[type="date"]').fill(tomorrowDate());

  const firstSlot = page.locator('button[type="button"]').filter({ hasText: /^\d{2}:\d{2}$/ }).first();
  await expect(firstSlot).toBeVisible();
  await firstSlot.click();
  await continueBookingStep(page);

  await page.locator('label').filter({ hasText: 'Nome completo' }).locator('xpath=following-sibling::input').fill('pedro');
  await page.locator('label').filter({ hasText: 'WhatsApp' }).locator('xpath=following-sibling::input').fill('81987324097');
  await page.locator('label').filter({ hasText: 'Observações' }).locator('xpath=following-sibling::textarea').fill('teste e2e');
};

test.describe('public booking /book/:slug', () => {
  test('barber photos follow IDs for namesakes with missing and broken image fallbacks', async ({ page }) => {
    const firstPath = `${LEO_BARBERSHOP_ID}/barbers/${LEO_BARBER_ID}/one.png`;
    const secondPath = `${LEO_BARBERSHOP_ID}/barbers/${OTHER_BARBER_ID}/two.jpg`;
    await installSupabaseMocks(page, { barbers: [
      { id: LEO_BARBER_ID, name: 'Mesmo nome', barbershop_id: LEO_BARBERSHOP_ID, active: true, photo_path: firstPath },
      { id: OTHER_BARBER_ID, name: 'Mesmo nome', barbershop_id: LEO_BARBERSHOP_ID, active: true, photo_path: secondPath },
      { id: '44ff8c5c-3a89-4ef0-98c1-d345c613fa00', name: 'Sem foto', barbershop_id: LEO_BARBERSHOP_ID, active: true, photo_path: null }
    ] });
    await page.route('**/storage/v1/object/public/**', route => route.fulfill({
      contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', 'base64')
    }));
    await page.goto('/book/leo-do-leo');
    await continueBookingStep(page);
    const photos = page.getByRole('img', { name: 'Foto de Mesmo nome' });
    await expect(photos).toHaveCount(2);
    for (const [width, size] of [[360, 80], [390, 80], [768, 96], [1280, 96]]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(photos.first()).toHaveCSS('width', `${size}px`);
      await expect(photos.first()).toHaveCSS('height', `${size}px`);
      await expect(photos.first()).toHaveCSS('object-fit', 'cover');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await expect(photos.nth(0)).toHaveAttribute('src', `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${firstPath}`);
    await expect(photos.nth(1)).toHaveAttribute('src', `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${secondPath}`);
    const secondCard = page.getByRole('button', { name: 'Escolher barbeiro: Mesmo nome', exact: true });
    await secondCard.click();
    await expect(page.getByRole('button', { name: 'Barbeiro selecionado: Mesmo nome' }).locator('img')).toHaveAttribute('src', new RegExp(`${OTHER_BARBER_ID}/two.jpg$`));
    await expect(page.getByLabel('Foto indisponível: Sem foto')).toBeVisible();
    await page.route(`**/storage/v1/object/public/**/${OTHER_BARBER_ID}/two.jpg`, route => route.abort());
    await page.reload();
    await continueBookingStep(page);
    await expect(page.getByLabel('Foto indisponível: Mesmo nome')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Foto de Mesmo nome' })).toHaveCount(1);
  });

  test('keeps the banner clear and the mobile summary progressive', async ({ page }, testInfo) => {
    await installSupabaseMocks(page, { barbershops: [{ ...leoBarbershop, cover_image_url: '/brand-mark.svg', logo_url: '/brand-mark.svg' }] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/book/leo-do-leo');
    const info = page.getByRole('region', { name: 'Sobre a barbearia' });
    const cover = info.getByRole('img', { name: 'Capa da leo do leo' });
    await expect(cover).toHaveAttribute('src', '/brand-mark.svg');
    await expect(page.getByRole('heading', { name: 'leo do leo', exact: true })).toHaveCount(1);
    await expect(info.getByRole('img', { name: 'Logo da leo do leo' })).toHaveCount(1);
    await expect(info.getByText('Rua do Leo, 123')).toBeVisible();
    await expect(info.getByText('1 serviço', { exact: true })).toBeVisible();
    await expect(info.getByText('1 profissional', { exact: true })).toBeVisible();
    // Logo sobreposta à capa e seleção em sage com selo legível, mesmo
    // com a cor âmbar clara da barbearia fictícia.
    const logoBox = await info.getByRole('img', { name: 'Logo da leo do leo' }).boundingBox();
    const coverBox = await cover.boundingBox();
    expect(logoBox && coverBox && logoBox.y < coverBox.y + coverBox.height).toBeTruthy();
    const selectedService = page.getByRole('button', { name: /Serviço selecionado: corte/i });
    await expect(selectedService.getByText('Selecionado', { exact: true })).toBeVisible();
    const selectedStyle = await selectedService.evaluate((element) => {
      const style = getComputedStyle(element);
      const label = element.querySelector('.ui-booking-selected-label');
      return { background: style.backgroundColor, labelColor: label ? getComputedStyle(label).color : '' };
    });
    expect(selectedStyle.background).toBe('rgb(220, 231, 224)');
    // Capa com véu escuro verde em degradê e moldura fina; logo em
    // fundo claro próprio sobre o véu, legível sobre qualquer foto.
    const veil = await cover.evaluate((element) => {
      const wrapper = element.closest('.ui-booking-cover');
      if (!wrapper) return { background: '', shadow: '' };
      const style = getComputedStyle(wrapper, '::after');
      return { background: style.backgroundImage, shadow: style.boxShadow };
    });
    expect(veil.background).toContain('linear-gradient');
    expect(veil.background).toContain('rgba(10, 30, 22, 0.66)');
    expect(veil.shadow).toContain('inset');
    await expect(info.locator('.ui-booking-logo-frame')).toBeVisible();
    expect(contrastAgainst(selectedStyle.labelColor, '#dce7e0')).toBeGreaterThanOrEqual(4.5);
    const summary = page.getByRole('complementary', { name: 'Resumo da reserva' });
    await expect(summary.getByText('Duração', { exact: true })).toBeVisible();
    await expect(summary.getByText('Horário', { exact: true })).toHaveCount(0);
    await expect(summary.getByText('--', { exact: true })).toHaveCount(0);
    for (const [width, height] of [[1440, 900], [1280, 720], [768, 1024], [390, 844], [360, 800]]) {
      await page.setViewportSize({ width, height });
      // As medições de posição esperam o layout assentar apos a troca de
      // viewport (fontes e imagem da capa podem deslocar os blocos por
      // alguns quadros); as exigências geométricas permanecem as mesmas.
      await expect.poll(async () => {
        const imageBox = await cover.boundingBox();
        const titleBox = await info.getByRole('heading').boundingBox();
        if (!imageBox || !titleBox) return false;
        if (titleBox.y < imageBox.y + imageBox.height) return false;
        if (!(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))) return false;
        if (width < 1024) {
          // No celular o resumo lateral não duplica a página: o resumo
          // visível é o do rodapé fixo, sempre na tela.
          if (await summary.isVisible()) return false;
          const footer = await page.locator('.ui-public-booking-footer').boundingBox();
          if (!footer || footer.y + footer.height > height + 1) return false;
        } else if (!(await summary.isVisible())) {
          return false;
        }
        return true;
      }, { message: `layout do agendamento em ${width}x${height}` }).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`booking-${width}.png`), fullPage: true });
    }
    await page.getByRole('link', { name: 'Agendar agora', exact: true }).click();
    await fillValidPublicBookingForm(page);
    // No celular o horário escolhido aparece no rodapé fixo; o cartão
    // lateral "Sua reserva" volta a aparecer no desktop.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(summary.getByText('Horário', { exact: true })).toBeVisible();
  });

  test('omits absent branding and contact details with an editorial cover fallback', async ({ page }) => {
    await installSupabaseMocks(page, { barbershops: [{ ...leoBarbershop, phone: null, whatsapp: null, address: null, instagram_url: null }] });
    await page.goto('/book/leo-do-leo');
    const info = page.getByRole('region', { name: 'Sobre a barbearia' });
    await expect(info.getByRole('heading', { name: 'leo do leo' })).toBeVisible();
    await expect(info.getByRole('img')).toHaveCount(0);
    // Sem capa cadastrada, faixa editorial verde sustenta a identidade
    // sem inventar imagem da barbearia.
    await expect(info.locator('.ui-booking-cover-fallback')).toBeVisible();
    await expect(info.getByRole('link')).toHaveCount(1);
    await expect(info.getByRole('link', { name: 'Agendar agora' })).toBeVisible();
  });

  test('distinguishes loading and empty without requiring global hours for custom availability', async ({ page }) => {
    await installSupabaseMocks(page, { barbershops: [{ ...leoBarbershop, business_hours: null, slot_step_minutes: null }] });
    let finish: (() => Promise<void>) | undefined;
    await page.route('**/api/public-booking/availability?**', (route) => {
      finish = () => fulfillJson(route, 200, { slots: [] });
    });
    await page.goto('/book/leo-do-leo');
    await continueBookingStep(page);
    await continueBookingStep(page);
    await expect(page.getByRole('status')).toHaveText('Consultando horários…');
    await expect(page.locator('.ui-booking-slot-skeleton')).toHaveCount(12);
    await expect.poll(() => Boolean(finish)).toBe(true);
    await finish!();
    await expect(page.getByText('Sem horários neste dia. Escolha outra data ou tente outro profissional.', { exact: false })).toBeVisible();
    await expect(page.getByText('Próximas datas', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trocar profissional', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  for (const code of ['PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED', 'PUBLIC_BOOKING_UNAVAILABLE']) {
    test(`availability error ${code} is not empty or local fallback`, async ({ page }) => {
      await installSupabaseMocks(page);
      await page.route('**/api/public-booking/availability?**', (route) => fulfillJson(route, 503, { code, details: 'private upstream detail' }));
      await page.goto('/book/leo-do-leo');
      await continueBookingStep(page);
      await continueBookingStep(page);
      await expect(page.getByRole('alert')).toContainText(code.includes('TIMEZONE') ? 'precisa ser configurada' : 'Não foi possível consultar');
      await expect(page.getByRole('button', { name: /Escolher horário:/ })).toHaveCount(0);
      await expect(page.getByText(/private upstream detail/)).toHaveCount(0);
      await expect(page.getByText('Sem horários neste dia.', { exact: false })).toHaveCount(0);
    });
  }

  test('refetches selection, preserves tenant timezone and ignores stale date responses', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installSupabaseMocks(page, {
      barbershops: [{ ...leoBarbershop, business_hours: null }],
      barbers: [...scenarioDefaults.barbers, { id: OTHER_BARBER_ID, name: 'Segundo', barbershop_id: LEO_BARBERSHOP_ID, active: true }],
      services: [...scenarioDefaults.services, { id: OTHER_SERVICE_ID, name: 'Especial', barbershop_id: LEO_BARBERSHOP_ID, price: 80, duration_minutes: 45, commission_rate: 40, active: true }]
    });
    const requests: URL[] = [];
    let releaseOld: (() => Promise<void>) | undefined;
    await page.route('**/api/public-booking/availability?**', async (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      const date = url.searchParams.get('local_date');
      const response = { slots: [{ start_at: `${date}T14:00:00Z`, end_at: `${date}T14:45:00Z` }] };
      if (date === '2030-01-08') {
        releaseOld = () => fulfillJson(route, 200, { slots: [{ start_at: `${date}T18:00:00Z`, end_at: `${date}T18:45:00Z` }] }).catch(() => undefined);
      } else await fulfillJson(route, 200, response);
    });
    await page.goto('/book/leo-do-leo');
    await continueBookingStep(page);
    await continueBookingStep(page);
    await expect(page.getByRole('button', { name: 'Escolher horário: 11:00', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Escolher horário: 11:00', exact: true }).click();
    await page.getByRole('button', { name: 'Voltar para Serviço' }).click();
    await page.getByRole('button', { name: /Escolher serviço: Especial/ }).click();
    await expect.poll(() => requests.at(-1)?.searchParams.get('service_id')).toBe(OTHER_SERVICE_ID);
    await continueBookingStep(page);
    await continueBookingStep(page);
    await expect(page.getByRole('button', { name: /Horário selecionado:/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await page.getByRole('button', { name: /Escolher barbeiro: Segundo/ }).click();
    await expect.poll(() => requests.at(-1)?.searchParams.get('barber_id')).toBe(OTHER_BARBER_ID);
    await continueBookingStep(page);
    await page.locator('input[type="date"]').fill('2030-01-08');
    await expect.poll(() => Boolean(releaseOld)).toBe(true);
    await expect(page.getByRole('status')).toHaveText('Consultando horários…');
    await page.locator('input[type="date"]').fill('2030-01-09');
    await expect(page.getByRole('button', { name: 'Escolher horário: 11:00', exact: true })).toBeVisible();
    await releaseOld!();
    await expect(page.getByRole('button', { name: 'Escolher horário: 15:00', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Horário selecionado:/ })).toHaveCount(0);
  });

  test('loads the correct barbershop and tenant-scoped public catalog without fallback', async ({ page }) => {
    const network = await installSupabaseMocks(page);

    await page.goto('/book/leo-do-leo');

    await expect(page.locator('header h1')).toHaveText(/leo do leo/i);
    await expect(page.getByText(/Agenda premium da leo do leo/i)).toBeVisible();
    await expect(page.getByText(/Gest[aã]o M[aá]xima/i)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Escolha um serviço', exact: true })).toBeVisible();
    await expect(page.getByText(/avisos de retorno e fidelidade da barbearia/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /corte/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Serviço selecionado: corte/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/R\$\s*60,00/i).first()).toBeVisible();
    await expect(page.getByText(/30 min/i).first()).toBeVisible();
    await continueBookingStep(page);
    await expect(page.getByRole('heading', { name: 'Escolha quem vai te atender', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /test/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Barbeiro selecionado: test/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/Leo Inativo/i)).toHaveCount(0);
    await expect(page.getByText(/Barbeiro Gestão/i)).toHaveCount(0);
    await expect(page.getByText(/Serviço Inativo/i)).toHaveCount(0);
    await expect(page.getByText(/combo gestão/i)).toHaveCount(0);

    expect(network.barbersRequests.some((url) => url.includes('/api/public-booking/barbers?slug='))).toBeTruthy();
    expect(network.directBarbersRequests).toHaveLength(0);
    expect(network.servicesRequests.some((url) => url.includes('/api/public-booking/catalog?slug=leo-do-leo'))).toBeTruthy();
    expect(network.directServicesRequests).toHaveLength(0);
    expect(network.brandingRequests.length).toBeGreaterThanOrEqual(2);
    expect(network.brandingRequests.every(url => new URL(url).searchParams.get('slug') === 'leo-do-leo')).toBe(true);
    expect(network.directBrandingRequests).toHaveLength(0);
    expect(network.slotRequests.some((request) => (
      request.method === 'GET'
      && request.url.includes('/api/public-booking/availability?slug=leo-do-leo')
    ))).toBeTruthy();
    expect(network.appointmentReadRequests).toHaveLength(0);
  });

  test('branding proxy failure stays unavailable without direct SELECT or tenant fallback', async ({ page }) => {
    const network = await installSupabaseMocks(page);
    await page.route('**/api/public-booking/barbershop?**', route => fulfillJson(route, 503, { code: 'PUBLIC_BOOKING_UNAVAILABLE' }));
    await page.goto('/book/leo-do-leo');
    await expect(page.getByText('Link indisponível', { exact: true })).toBeVisible();
    expect(network.directBrandingRequests).toHaveLength(0);
    expect(network.servicesRequests).toHaveLength(0);
    expect(network.appointmentReadRequests).toHaveLength(0);
  });

  test('creates a valid public appointment through RPC without direct appointments access', async ({ page }, testInfo) => {
    const network = await installSupabaseMocks(page, {
      barbershops: [{ ...leoBarbershop, cover_image_url: '/brand-mark.svg', logo_url: '/brand-mark.svg' }]
    });

    await page.goto('/book/leo-do-leo');
    await fillValidPublicBookingForm(page);

    await expect(page.getByRole('heading', { name: /Confira sua reserva/i })).toBeVisible();
    await expect(page.getByText(/Preço total/i)).toBeVisible();
    await expect(page.getByText(/nada é cobrado agora/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Voltar e alterar/i })).toBeVisible();

    await page.getByRole('button', { name: /Confirmar agendamento/i }).click();

    await expect(page.getByRole('heading', { name: /Horário reservado com sucesso/i })).toBeVisible();
    await expect(page.getByText(/Resumo confirmado/i)).toBeVisible();
    // Tela final com a cara da barbearia: capa e logo da loja no topo,
    // nome da loja em destaque e a plataforma só no rodapé discreto.
    await expect(page.getByRole('img', { name: 'Capa da leo do leo' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Logo da leo do leo' })).toBeVisible();
    await expect(page.getByText('leo do leo', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Agendamento feito pelo Job & Comissões', { exact: true })).toBeVisible();
    await expect(page.getByText(/corte/i).first()).toBeVisible();
    await expect(page.getByText(/test/i).first()).toBeVisible();
    // Data e preço do resumo legíveis: valor presente e contraste AA
    // sobre o branco, mesmo com a cor âmbar clara da loja.
    const whenValue = page.getByText(/às \d{2}:\d{2}/).first();
    const priceValue = page.getByText(/R\$\s*60,00/).first();
    await expect(whenValue).toBeVisible();
    await expect(priceValue).toBeVisible();
    for (const value of [whenValue, priceValue]) {
      const color = await value.evaluate((element) => getComputedStyle(element).color);
      expect(contrastAgainst(color, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('booking-success-390.png'), fullPage: true });
    await expect(page.getByText(/pagamento.*combinado diretamente/i)).toBeVisible();
    await expect(page.getByText(/Chegue com 5 minutos de antecedência/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Fazer outro agendamento/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Falar com a barbearia/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Acesso da equipe/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Adicionar ao calendário/i })).toHaveAttribute('href', /calendar\.google\.com/);
    await expect(page.getByRole('link', { name: /Enviar no WhatsApp/i })).toHaveAttribute('href', /wa\.me/);
    expect(network.appointmentRequests).toHaveLength(1);
    expect(network.appointmentReadRequests).toHaveLength(0);

    const [{ method, url, body }] = network.appointmentRequests;
    const payload = Array.isArray(body) ? body[0] : body as Record<string, unknown>;

    expect(method).toBe('POST');
    expect(url).toContain('/api/public-booking/create');
    expect(payload).toMatchObject({
      startAt: `${tomorrowDate()}T09:00:00-03:00`,
      endAt: `${tomorrowDate()}T09:45:00-03:00`,
      barbershopId: LEO_BARBERSHOP_ID,
      barberId: LEO_BARBER_ID,
      serviceId: LEO_SERVICE_ID,
      clientName: 'pedro',
      clientPhone: '81987324097'
    });
    expect(payload).not.toHaveProperty('barber_name');
    expect(payload).not.toHaveProperty('service_type');
    expect(payload).not.toHaveProperty('service_value');
    expect(payload).not.toHaveProperty('commission_rate');
    expect(payload).not.toHaveProperty('status');
  });

  test('new booking refetches the same selection instead of reusing the occupied slot', async ({ page }) => {
    const network = await installSupabaseMocks(page);
    await page.goto('/book/leo-do-leo');
    await fillValidPublicBookingForm(page);
    await page.getByRole('button', { name: /Confirmar agendamento/i }).click();
    await expect(page.getByRole('heading', { name: /Horário reservado com sucesso/i })).toBeVisible();

    const previousQuery = new URL(network.slotRequests.at(-1)!.url).search;
    expect(network.appointmentRequests[0].body).toMatchObject({
      startAt: `${tomorrowDate()}T09:00:00-03:00`,
      endAt: `${tomorrowDate()}T09:45:00-03:00`
    });
    const refreshedQueries: string[] = [];
    let finish: (() => Promise<void>) | undefined;
    await page.route('**/api/public-booking/availability?**', (route) => {
      refreshedQueries.push(new URL(route.request().url()).search);
      finish = () => fulfillJson(route, 200, { slots: [{
        start_at: `${tomorrowDate()}T11:00:00-03:00`,
        end_at: `${tomorrowDate()}T11:45:00-03:00`
      }] });
    });
    await page.getByRole('button', { name: 'Fazer outro agendamento', exact: true }).click();
    await expect.poll(() => refreshedQueries).toEqual([previousQuery]);
    await continueBookingStep(page);
    await continueBookingStep(page);
    await expect(page.getByRole('status')).toContainText('Consultando');
    await expect(page.getByRole('button', { name: /horário: 09:00/ })).toHaveCount(0);
    await finish!();
    await expect(page.getByRole('button', { name: 'Escolher horário: 11:00', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /horário: 09:00/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Horário selecionado:/ })).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveCount(0);
    expect(network.appointmentReadRequests).toHaveLength(0);
  });

  test('prevents double submit while the public RPC is in flight', async ({ page }) => {
    const network = await installSupabaseMocks(page, { appointmentInsertDelayMs: 150 });

    await page.goto('/book/leo-do-leo');
    await fillValidPublicBookingForm(page);

    const submitButton = page.getByRole('button', { name: /Confirmar agendamento/i });
    await submitButton.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });

    await expect(page.getByRole('button', { name: /Confirmando/i })).toBeDisabled();
    await expect(page.getByRole('heading', { name: /Horário reservado com sucesso/i })).toBeVisible();
    expect(network.appointmentRequests).toHaveLength(1);
  });

  for (const [code, status, message] of [
    ['PUBLIC_APPOINTMENT_RATE_LIMITED', 429, /Aguarde um minuto antes de tentar agendar novamente/i],
    ['PUBLIC_APPOINTMENT_ACTIVE_LIMIT', 409, /já possui três agendamentos futuros ativos/i]
  ] as const) {
    test(`shows friendly public abuse error ${code} and restores submit`, async ({ page }) => {
      const network = await installSupabaseMocks(page, {
        appointmentInsertResponse: { status, body: { code: 'P0001', message: code } }
      });

      await page.goto('/book/leo-do-leo');
      await fillValidPublicBookingForm(page);
      await page.getByRole('button', { name: /Confirmar agendamento/i }).click();

      await expect(page.getByText(message).first()).toBeVisible();
      await expect(page.getByRole('button', { name: /Confirmar agendamento/i })).toBeEnabled();
      expect(network.appointmentRequests).toHaveLength(1);
    });
  }

  test('blocks submit when no slot is selected and does not post appointments', async ({ page }) => {
    const network = await installSupabaseMocks(page);

    await page.goto('/book/leo-do-leo');

    await page.getByRole('button', { name: /corte/i }).click();
    await continueBookingStep(page);
    await page.getByRole('button', { name: /test/i }).click();
    await continueBookingStep(page);
    await page.locator('input[type="date"]').fill(tomorrowDate());

    // Sem horário escolhido não avança para a confirmação nem envia nada.
    await expect(page.getByRole('button', { name: /Continuar/i })).toBeDisabled();
    await expect(page.getByRole('button', { name: /Confirmar agendamento/i })).toHaveCount(0);

    expect(network.appointmentRequests).toHaveLength(0);
    expect(network.appointmentReadRequests).toHaveLength(0);
  });

  test('shows the friendly conflict message when a slot is taken during public RPC', async ({ page }) => {
    const network = await installSupabaseMocks(page, {
      appointmentInsertResponse: {
        status: 409,
        body: {
          code: 'P0001',
          message: 'PUBLIC_APPOINTMENT_SLOT_CONFLICT'
        }
      }
    });

    await page.goto('/book/leo-do-leo');
    await fillValidPublicBookingForm(page);
    await page.getByRole('button', { name: /Confirmar agendamento/i }).click();

    await expect(page.getByText(/Esse hor.rio acabou de ser reservado\..*Escolha outro hor.rio\./i).first()).toBeVisible();
    expect(network.appointmentRequests).toHaveLength(1);
    expect(network.appointmentReadRequests).toHaveLength(0);
  });

  test('mobile: atalhos de data, máscara de WhatsApp e rodapé fixo de confirmação', async ({ page }, testInfo) => {
    const network = await installSupabaseMocks(page);
    // Muitos horários para provar que a lista rola dentro da própria
    // área no celular, sem a página deslocar de lado ou crescer.
    await page.route('**/api/public-booking/availability?**', async (route) => {
      const day = new URL(route.request().url()).searchParams.get('local_date');
      const slots = Array.from({ length: 24 }, (_, index) => {
        const minutes = 8 * 60 + index * 30;
        const label = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
        const endMinutes = minutes + 30;
        const endLabel = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
        return { start_at: `${day}T${label}:00-03:00`, end_at: `${day}T${endLabel}:00-03:00` };
      });
      await fulfillJson(route, 200, { slots });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/book/leo-do-leo');

    // Serviço pré-selecionado aparece marcado; progresso mostra a etapa 1.
    await expect(page.getByText('Selecionado', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');

    // Rodapé fixo: resumo + Continuar visíveis sem rolar; confirmar só no fim.
    const continueButton = page.getByRole('button', { name: /Continuar/i });
    await expect(continueButton).toBeVisible();
    const footerBox = (await continueButton.boundingBox())!;
    expect(footerBox.y + footerBox.height).toBeLessThanOrEqual(844);
    await expect(page.locator('.ui-public-booking-footer').getByText(/corte · R\$/i)).toBeVisible();
    await expect(page.locator('.ui-public-booking-footer').getByText(/com test/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Confirmar agendamento/i })).toHaveCount(0);

    await continueButton.click();
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    await expect(page.getByText('Selecionado', { exact: true })).toHaveCount(1);
    await continueBookingStep(page);
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');

    // Faixa horizontal de 14 dias antes do calendário.
    await expect(page.getByRole('button', { name: /^Hoje,/ })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Próximos 14 dias' }).getByRole('button')).toHaveCount(14);
    await page.getByRole('button', { name: /^Amanhã,/ }).click();
    const recifeTomorrow = await page.evaluate(() => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(new Date());
      const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
      const date = new Date(Date.UTC(part('year'), part('month') - 1, part('day') + 1));
      return date.toISOString().slice(0, 10);
    });
    await expect(page.locator('input[type="date"]')).toHaveValue(recifeTomorrow);
    await expect(page.getByRole('button', { name: /^Amanhã,/ })).toHaveAttribute('aria-pressed', 'true');
    // Data selecionada: fundo sage e selo de check, não só a cor da loja.
    const selectedDate = page.getByRole('button', { name: /^Amanhã,/ });
    await expect(selectedDate.locator('.ui-booking-check-circle')).toHaveCount(1);
    await expect(selectedDate).toHaveCSS('background-color', 'rgb(220, 231, 224)');

    // Etapa de data/hora no celular: página sem deslocamento lateral,
    // faixa de dias e lista de horários rolando nas próprias áreas e
    // rodapé com resumo + Continuar sempre visível.
    await expect(page.getByRole('button', { name: 'Escolher horário: 09:00', exact: true })).toBeVisible();
    const scrollState = await page.evaluate(() => {
      const strip = document.querySelector('.ui-booking-date-strip');
      const slots = document.querySelector('.ui-booking-slots-scroll');
      return {
        pageFits: document.documentElement.scrollWidth <= window.innerWidth,
        stripScrolls: Boolean(strip && strip.scrollWidth > strip.clientWidth),
        slotsScroll: Boolean(slots && slots.scrollHeight > slots.clientHeight),
        slotsOverflowY: slots ? getComputedStyle(slots).overflowY : ''
      };
    });
    expect(scrollState).toEqual({
      pageFits: true,
      stripScrolls: true,
      slotsScroll: true,
      slotsOverflowY: 'auto'
    });
    // Faixa de datas: sem barra de rolagem visível, rótulo relativo
    // cabe no cartão e, rolando até o fim, o último dia aparece
    // inteiro dentro da faixa.
    const dateStripState = await page.evaluate(() => {
      const strip = document.querySelector('.ui-booking-date-strip') as HTMLElement;
      const cards = Array.from(strip.querySelectorAll('button'));
      const labelsFit = cards.every((card) => {
        const status = card.querySelector('.ui-booking-date-status') as HTMLElement;
        return status.scrollWidth <= status.clientWidth;
      });
      strip.scrollLeft = strip.scrollWidth;
      const stripRect = strip.getBoundingClientRect();
      const lastRect = cards[cards.length - 1].getBoundingClientRect();
      return {
        labelsFit,
        scrollbarHidden: getComputedStyle(strip).scrollbarWidth === 'none',
        lastCardWhole: lastRect.right <= stripRect.right && lastRect.left >= stripRect.left
      };
    });
    expect(dateStripState).toEqual({ labelsFit: true, scrollbarHidden: true, lastCardWhole: true });
    const continueBox = (await page.getByRole('button', { name: /Continuar/i }).boundingBox())!;
    expect(continueBox.y + continueBox.height).toBeLessThanOrEqual(844);

    await page.getByRole('button', { name: 'Escolher horário: 09:00', exact: true }).click();
    // Horário selecionado segue o mesmo padrão: sage, borda e selo.
    const selectedSlot = page.getByRole('button', { name: 'Horário selecionado: 09:00', exact: true });
    await expect(selectedSlot.locator('.ui-booking-check-circle')).toHaveCount(1);
    await expect(selectedSlot).toHaveCSS('background-color', 'rgb(220, 231, 224)');
    await page.screenshot({ path: testInfo.outputPath('booking-date-time-390.png') });
    await expect(page.locator('.ui-public-booking-footer').getByText(/às 09:00/)).toBeVisible();
    await continueBookingStep(page);
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '4');
    const submitButton = page.getByRole('button', { name: /Confirmar agendamento/i });
    await expect(submitButton).toHaveCount(1);
    await expect(submitButton).toBeVisible();

    // Máscara brasileira com erro amigável no campo; envio continua só com dígitos.
    const phoneInput = page.getByLabel('WhatsApp', { exact: true });
    await expect(phoneInput).toHaveAttribute('inputmode', 'tel');
    await phoneInput.fill('81987');
    await expect(phoneInput).toHaveValue('(81) 987');
    await page.getByLabel('Nome completo', { exact: true }).fill('pedro');
    await expect(page.getByText(/Confira o WhatsApp/)).toBeVisible();
    await phoneInput.fill('81987324097');
    await expect(phoneInput).toHaveValue('(81) 98732-4097');
    await expect(page.getByText(/Confira o WhatsApp/)).toHaveCount(0);

    // Honeypot continua presente, fora da tela e fora da navegação por teclado.
    const honeypot = page.locator('input[name="website"]');
    await expect(honeypot).toHaveCount(1);
    await expect(honeypot).toHaveAttribute('tabindex', '-1');
    await expect(honeypot).toHaveValue('');
    const honeypotBox = (await honeypot.boundingBox())!;
    expect(honeypotBox.x + honeypotBox.width).toBeLessThanOrEqual(0);

    await submitButton.click();
    await expect(page.getByRole('heading', { name: /Horário reservado com sucesso/i })).toBeVisible();
    expect(network.appointmentRequests).toHaveLength(1);
    const payload = network.appointmentRequests[0].body as Record<string, unknown>;
    expect(payload).toMatchObject({ clientPhone: '81987324097', website: '', turnstileToken: 'e2e-turnstile-token' });
    expect(typeof payload.formStartedAt).toBe('number');
    expect(payload.formStartedAt as number).toBeGreaterThan(0);
  });

  test('shows a friendly error for an unknown slug without falling back to Gestão Máxima', async ({ page }) => {
    await installSupabaseMocks(page, {
      barbershops: [gestaoBarbershop]
    });

    await page.goto('/book/barbearia-inexistente');

    await expect(page.getByText(/Link indisponível/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Este link expirou ou está incompleto' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Tentar novamente/i })).toBeVisible();
    await expect(page.getByText(/Barbearia.*encontrada.*indispon/i)).toBeVisible();
    await expect(page.getByText(/Gest[aã]o M[aá]xima/i)).toHaveCount(0);
  });
});
