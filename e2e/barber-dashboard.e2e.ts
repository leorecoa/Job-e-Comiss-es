import { expect, test, type Page, type Route } from 'playwright/test';

// TEMP-DIAG etapa C: surface failure as a GitHub annotation (removed before merge).
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    const detail = testInfo.errors.map(e => (e.message || '').replace(/\s+/g, ' ')).join(' | ').slice(0, 600);
    console.log(`::error title=E2EFAIL::${testInfo.title} :: ${detail}`);
  }
});

const SUPABASE_URL = 'https://e2e.supabase.test';
const BARBERSHOP_ID = '0aaf2f1b-6e5d-4a4a-a90d-fd2008d397ce';
const OTHER_BARBERSHOP_ID = '11111111-1111-4111-8111-111111111111';
const BARBER_ID = '252b5551-b8e7-4693-ab07-d0bbfde6ec05';
const OTHER_BARBER_ID = '6a1c35f2-deec-4528-82dc-10dccb601e56';
const SERVICE_ID = '8b8a04ef-fd1d-40c9-98e1-c052345cf4b8';
const BARBER_USER_ID = '8352cfec-3070-4cbe-b9ef-6fbabca12f0c';
const BARBER_EMAIL = 'barber@example.com';
const BARBER_PASSWORD = 'secret123';
const BARBER_DISPLAY_NAME = 'Leo Barber';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': '*',
  'content-type': 'application/json'
};

type MockProfile = {
  id: string;
  display_name: string | null;
  role: 'owner' | 'barber';
  active: boolean;
  barbershop_id: string | null;
  barber_id: string | null;
};

type MockBarber = {
  id: string;
  name: string;
  barbershop_id: string;
  active: boolean;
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

type MockAppointment = {
  id: string;
  barbershop_id: string;
  client_name: string;
  client_phone: string;
  barber_id: string;
  barber_name: string;
  service_id: string;
  service_type: string;
  service_value: number;
  start_at: string;
  end_at: string;
  status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  notes: string | null;
  financial_record_id: string | null;
  created_at: string;
  updated_at: string;
};

type CapturedRequest = {
  method: string;
  url: string;
  body: unknown;
};

type MockScenario = {
  operationalTimezone?: string | null;
  timezoneReady?: Promise<void>;
  availability?: (route: Route, body: Record<string, string>) => Promise<void>;
  profile?: MockProfile;
  barbers?: MockBarber[];
  services?: MockService[];
  appointments?: MockAppointment[];
  appointmentCreateResponse?: {
    status: number;
    body: unknown;
  };
  signOutResponse?: {
    status: number;
    delayMs?: number;
  };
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

const getTodayString = (): string => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const buildLocalIso = (dateInput: string, timeInput: string): string => {
  return new Date(`${dateInput}T${timeInput}:00-03:00`).toISOString();
};

const makeAppointmentRow = ({
  id,
  clientName,
  barberId,
  barberName,
  date,
  time
}: {
  id: string;
  clientName: string;
  barberId: string;
  barberName: string;
  date: string;
  time: string;
}): MockAppointment => {
  const startAt = buildLocalIso(date, time);
  const endDate = new Date(startAt);
  endDate.setMinutes(endDate.getMinutes() + 30);

  return {
    id,
    barbershop_id: BARBERSHOP_ID,
    client_name: clientName,
    client_phone: '85999999999',
    barber_id: barberId,
    barber_name: barberName,
    service_id: SERVICE_ID,
    service_type: 'Corte',
    service_value: 60,
    start_at: startAt,
    end_at: endDate.toISOString(),
    status: 'scheduled',
    notes: null,
    financial_record_id: null,
    created_at: startAt,
    updated_at: startAt
  };
};

const installBarberSupabaseMocks = async (page: Page, scenario: MockScenario = {}) => {
  const today = getTodayString();

  const profile: MockProfile = scenario.profile ?? {
    id: BARBER_USER_ID,
    display_name: BARBER_DISPLAY_NAME,
    role: 'barber',
    active: true,
    barbershop_id: BARBERSHOP_ID,
    barber_id: BARBER_ID
  };

  const barbers: MockBarber[] = scenario.barbers ?? [
    { id: BARBER_ID, name: BARBER_DISPLAY_NAME, barbershop_id: BARBERSHOP_ID, active: true },
    { id: OTHER_BARBER_ID, name: 'Outro Barbeiro', barbershop_id: BARBERSHOP_ID, active: true },
    { id: '49591f96-fcff-4cc1-b0bf-17d2932251c6', name: 'Barbeiro Outro Tenant', barbershop_id: OTHER_BARBERSHOP_ID, active: true }
  ];

  const services: MockService[] = scenario.services ?? [
    { id: SERVICE_ID, name: 'Corte', barbershop_id: BARBERSHOP_ID, price: 60, duration_minutes: 30, commission_rate: 50, active: true },
    { id: '4cbf9f97-598a-4574-8c72-95c94ec0aba5', name: 'Barba', barbershop_id: BARBERSHOP_ID, price: 40, duration_minutes: 20, commission_rate: 50, active: true }
  ];

  const appointments: MockAppointment[] = scenario.appointments ?? [
    makeAppointmentRow({
      id: 'appointment-own',
      clientName: 'Cliente do Leo',
      barberId: BARBER_ID,
      barberName: BARBER_DISPLAY_NAME,
      date: today,
      time: '09:00'
    }),
    makeAppointmentRow({
      id: 'appointment-other-barber',
      clientName: 'Cliente do Outro',
      barberId: OTHER_BARBER_ID,
      barberName: 'Outro Barbeiro',
      date: today,
      time: '10:00'
    }),
    {
      ...makeAppointmentRow({
        id: 'appointment-other-tenant',
        clientName: 'Cliente Outro Tenant',
        barberId: '49591f96-fcff-4cc1-b0bf-17d2932251c6',
        barberName: 'Barbeiro Outro Tenant',
        date: today,
        time: '11:00'
      }),
      barbershop_id: OTHER_BARBERSHOP_ID
    }
  ];

  const appointmentCreateResponse = scenario.appointmentCreateResponse ?? {
    status: 201,
    body: null
  };

  const signInRequests: CapturedRequest[] = [];
  const appointmentReadRequests: string[] = [];
  const internalAppointmentResponses: unknown[][] = [];
  const appointmentCreateRequests: CapturedRequest[] = [];
  const availabilityRequests: Record<string, string>[] = [];
  const signOutRequests: CapturedRequest[] = [];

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

    if (url.pathname === '/auth/v1/token') {
      signInRequests.push({
        method: request.method(),
        url: request.url(),
        body: parseRequestBody(route)
      });

      await fulfillJson(route, 200, {
        access_token: 'barber-access-token',
        refresh_token: 'barber-refresh-token',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: {
          id: BARBER_USER_ID,
          email: BARBER_EMAIL,
          user_metadata: {
            role: 'barber',
            display_name: BARBER_DISPLAY_NAME
          }
        }
      });
      return;
    }

    if (url.pathname === '/auth/v1/user') {
      await fulfillJson(route, 200, {
        id: BARBER_USER_ID,
        email: BARBER_EMAIL,
        user_metadata: {
          role: 'barber',
          display_name: BARBER_DISPLAY_NAME
        }
      });
      return;
    }

    if (url.pathname === '/auth/v1/logout') {
      signOutRequests.push({
        method: request.method(),
        url: request.url(),
        body: parseRequestBody(route)
      });
      if (scenario.signOutResponse?.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, scenario.signOutResponse?.delayMs));
      }
      await fulfillJson(route, scenario.signOutResponse?.status ?? 204, {});
      return;
    }

    if (url.pathname === '/rest/v1/profiles') {
      const id = toEqValue(url.searchParams.get('id'));
      const rows = id && id !== profile.id ? [] : [profile];
      const accept = request.headers()['accept'] || '';

      if (accept.includes('application/vnd.pgrst.object+json')) {
        if (rows.length === 0) {
          await fulfillJson(route, 406, {
            code: 'PGRST116',
            details: 'Results contain 0 rows, application/vnd.pgrst.object+json requires 1 row',
            hint: null,
            message: 'JSON object requested, multiple (or no) rows returned'
          });
          return;
        }

        await fulfillJson(route, 200, rows[0]);
        return;
      }

      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/barbers') {
      const barbershopId = toEqValue(url.searchParams.get('barbershop_id'));
      const id = toEqValue(url.searchParams.get('id'));
      const active = toEqValue(url.searchParams.get('active'));

      const rows = barbers.filter((barber) => {
        if (barbershopId && barber.barbershop_id !== barbershopId) return false;
        if (id && barber.id !== id) return false;
        if (active === 'true' && !barber.active) return false;
        return true;
      });

      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/services') {
      const barbershopId = toEqValue(url.searchParams.get('barbershop_id'));
      const id = toEqValue(url.searchParams.get('id'));
      const active = toEqValue(url.searchParams.get('active'));

      const rows = services.filter((service) => {
        if (barbershopId && service.barbershop_id !== barbershopId) return false;
        if (id && service.id !== id) return false;
        if (active === 'true' && !service.active) return false;
        return true;
      });

      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/barbershops') {
      await scenario.timezoneReady;
      await fulfillJson(route, 200, [{ operational_timezone: scenario.operationalTimezone === undefined ? 'America/Recife' : scenario.operationalTimezone }]);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/get_barber_availability') {
      const body = parseRequestBody(route) as Record<string, string>;
      availabilityRequests.push(body);
      if (scenario.availability) await scenario.availability(route, body);
      else await fulfillJson(route, 200, [{ start_at: `${body.p_local_date}T14:00:00-03:00`, end_at: `${body.p_local_date}T14:30:00-03:00` }]);
      return;
    }

    if (url.pathname === '/rest/v1/appointments') {
      appointmentReadRequests.push(request.url());
      await fulfillJson(route, 403, { message: 'Direct appointment reads are forbidden.' });
      return;
    }

    if (url.pathname === '/rest/v1/rpc/create_barber_appointment') {
      const body = parseRequestBody(route) as Record<string, unknown>;
      appointmentCreateRequests.push({
        method: request.method(),
        url: request.url(),
        body
      });
      const startAt = String(body.p_start_at);
      const endAt = new Date(startAt);
      endAt.setMinutes(endAt.getMinutes() + 30);

      await fulfillJson(route, appointmentCreateResponse.status, appointmentCreateResponse.body ?? [{
        id: 'appointment-created',
        barbershop_id: BARBERSHOP_ID,
        client_name: body.p_client_name,
        barber_id: BARBER_ID,
        barber_name: BARBER_DISPLAY_NAME,
        service_id: SERVICE_ID,
        service_type: 'Corte',
        start_at: startAt,
        end_at: endAt.toISOString(),
        status: 'scheduled'
      }]);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/get_internal_appointments') {
      const rows = appointments
        .filter((appointment) => (
          appointment.barbershop_id === profile.barbershop_id
          && appointment.barber_id === profile.barber_id
        ))
        .map((appointment) => ({
          ...appointment,
          viewer_role: 'barber',
          client_phone: null,
          service_value: null,
          commission_rate: null,
          notes: null,
          financial_record_id: null,
          created_at: null,
          updated_at: null
        }));
      internalAppointmentResponses.push(rows);
      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/financial_records') {
      await fulfillJson(route, 200, []);
      return;
    }

    await fulfillJson(route, 404, { message: `Unhandled mock path: ${url.pathname}` });
  });

  return {
    availabilityRequests,
    signInRequests,
    signOutRequests,
    appointmentReadRequests,
    internalAppointmentResponses,
    appointmentCreateRequests
  };
};

const signInAsBarber = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Painel interno/i })).toBeVisible();
  await page.locator('label').filter({ hasText: 'Email' }).locator('xpath=following-sibling::input').fill(BARBER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(BARBER_PASSWORD);
  await page.locator('form button[type="submit"]').click();
};

const openNewAppointmentModal = async (page: Page) => {
  await page.getByRole('button', { name: 'Agendar', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Novo agendamento/i })).toBeVisible();
};

const fillBarberAppointmentModal = async (page: Page, clientName: string) => {
  const today = getTodayString();
  await page.getByLabel('Cliente').fill(clientName);
  await page.getByLabel('Telefone WhatsApp').fill('81987324097');
  await page.getByLabel('Data', { exact: true }).fill(today);
  await page.getByLabel('Servico').selectOption({ label: 'Corte' });
  await page.getByLabel('Valor').fill('60');
  await page.getByLabel('Observacoes').fill('teste e2e barbeiro');
  await page.getByRole('button', { name: '14:00 – 14:30', exact: true }).click();
};

test.describe('barber dashboard e2e', () => {
  test.use({ timezoneId: 'UTC' });
  test('homonymous service IDs and date changes invalidate selection and reject stale responses', async ({ page }) => {
    const secondServiceId = '4cbf9f97-598a-4574-8c72-95c94ec0aba5';
    const pending: { route: Route; body: Record<string, string> }[] = [];
    const network = await installBarberSupabaseMocks(page, {
      services: [SERVICE_ID, secondServiceId].map(id => ({ id, name: 'Corte', barbershop_id: BARBERSHOP_ID, price: 60, duration_minutes: 30, commission_rate: 50, active: true })),
      availability: async (route, body) => { pending.push({ route, body }); }
    });
    await signInAsBarber(page);
    await openNewAppointmentModal(page);
    await expect.poll(() => pending.length).toBe(1);
    await expect(page.getByText('Consultando horários...')).toBeVisible();
    await expect(page.getByLabel('Barbeiro', { exact: true })).toBeDisabled();
    await page.getByLabel('Servico').selectOption(secondServiceId);
    await expect.poll(() => pending.length).toBe(2);
    const day = pending[1].body.p_local_date;
    const slot = { start_at: `${day}T14:00:00-03:00`, end_at: `${day}T14:30:00-03:00` };
    await fulfillJson(pending[1].route, 200, [slot]);
    await page.getByRole('button', { name: '14:00 – 14:30', exact: true }).click();
    const staleResponse = page.waitForResponse(response => response.url().endsWith('/get_barber_availability') && response.request().postDataJSON().p_service_id === SERVICE_ID);
    await fulfillJson(pending[0].route, 200, [{ start_at: `${day}T09:00:00-03:00`, end_at: `${day}T09:30:00-03:00` }]);
    await staleResponse;
    await expect(page.getByRole('button', { name: '09:00 – 09:30', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '14:00 – 14:30', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await page.getByLabel('Data', { exact: true }).fill('2030-10-01');
    await expect.poll(() => pending.length).toBe(3);
    await expect(page.getByRole('button', { name: /Salvar agendamento/i })).toBeDisabled();
    await page.getByLabel('Data', { exact: true }).fill('2030-10-02');
    await expect.poll(() => pending.length).toBe(4);
    const latest = { start_at: '2030-10-02T16:00:00-03:00', end_at: '2030-10-02T16:30:00-03:00' };
    await fulfillJson(pending[3].route, 200, [latest]);
    await page.getByRole('button', { name: '16:00 – 16:30', exact: true }).click();
    const staleError = page.waitForResponse(response => response.url().endsWith('/get_barber_availability') && response.request().postDataJSON().p_local_date === '2030-10-01');
    await fulfillJson(pending[2].route, 500, { message: 'stale error' });
    await staleError;
    await expect(page.getByRole('button', { name: '16:00 – 16:30', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Consultando horários...')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('Cliente').fill('Cliente Homonimo');
    await page.getByLabel('Telefone WhatsApp').fill('81987324097');
    await page.getByRole('button', { name: /Salvar agendamento/i }).click();
    await expect.poll(() => network.appointmentCreateRequests.length).toBe(1);
    expect(network.appointmentCreateRequests[0].body).toMatchObject({ p_service_id: secondServiceId, p_start_at: latest.start_at });
    for (const request of network.availabilityRequests) expect(Object.keys(request).sort()).toEqual(['p_local_date', 'p_service_id']);
    expect(network.appointmentReadRequests).toEqual([]);
  });

  test('service changes clear an existing slot and empty/error responses never generate local slots', async ({ page }) => {
    const pending: Route[] = [];
    await installBarberSupabaseMocks(page, { availability: async route => { pending.push(route); } });
    await signInAsBarber(page);
    await openNewAppointmentModal(page);
    await expect.poll(() => pending.length).toBe(1);
    await fulfillJson(pending[0], 200, [{ start_at: '2030-10-01T14:00:00-03:00', end_at: '2030-10-01T14:30:00-03:00' }]);
    await page.getByRole('button', { name: '14:00 – 14:30', exact: true }).click();
    await page.getByLabel('Servico').selectOption({ label: 'Barba' });
    await expect.poll(() => pending.length).toBe(2);
    await expect(page.getByRole('button', { name: /Salvar agendamento/i })).toBeDisabled();
    await expect(page.getByText('Consultando horários...')).toBeVisible();
    await fulfillJson(pending[1], 200, []);
    await expect(page.getByText('Nenhum horário disponível nesta data.')).toBeVisible();
    await page.getByLabel('Data', { exact: true }).fill('2030-10-02');
    await expect.poll(() => pending.length).toBe(3);
    await fulfillJson(pending[2], 500, { message: 'private SQL must not be shown' });
    await expect(page.getByRole('alert')).toContainText('Não foi possível consultar os horários.');
    await expect(page.getByText('Nenhum horário disponível nesta data.')).toHaveCount(0);
    await expect(page.getByLabel('Hora', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Salvar agendamento/i })).toBeDisabled();
    await expect(page.getByText('private SQL must not be shown')).toHaveCount(0);
  });

  test('missing operational timezone does not use a browser or financial fallback', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page, { operationalTimezone: null });
    await signInAsBarber(page);
    await expect(page.getByText(/Fuso operacional não configurado/)).toBeVisible();
    await expect(page.getByLabel('Data da agenda')).toHaveValue('');
    await openNewAppointmentModal(page);
    await page.getByLabel('Data', { exact: true }).fill('2030-10-01');
    await expect(page.getByRole('alert')).toContainText('Configure o fuso operacional');
    await expect(page.getByRole('button', { name: /Salvar agendamento/i })).toBeDisabled();
    expect(network.availabilityRequests).toEqual([]);
  });

  for (const manual of [false, true]) {
    test(`late timezone uses tenant today and preserves manual dates (${manual})`, async ({ page }) => {
      await page.clock.setFixedTime(new Date('2030-10-01T01:00:00Z'));
      let release!: () => void;
      const timezoneReady = new Promise<void>(resolve => { release = resolve; });
      const network = await installBarberSupabaseMocks(page, { timezoneReady });
      await signInAsBarber(page);
      await expect(page.getByLabel('Data da agenda')).toHaveValue('');
      if (manual) await page.getByLabel('Data da agenda').fill('2030-10-03');
      await openNewAppointmentModal(page);
      if (manual) await page.getByLabel('Data', { exact: true }).fill('2030-10-04');
      await page.getByLabel('Cliente').fill('Nome preservado');
      release();
      await expect.poll(() => network.availabilityRequests.length).toBe(1);
      await expect(page.getByLabel('Data da agenda')).toHaveValue(manual ? '2030-10-03' : '2030-09-30');
      await expect(page.getByLabel('Data', { exact: true })).toHaveValue(manual ? '2030-10-04' : '2030-09-30');
      await expect(page.getByLabel('Cliente')).toHaveValue('Nome preservado');
      expect(network.availabilityRequests[0]).toEqual({ p_service_id: SERVICE_ID, p_local_date: manual ? '2030-10-04' : '2030-09-30' });
    });
  }

  test('a completed appointment in loaded state does not preempt remote availability or creation', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page, { appointments: [{
      ...makeAppointmentRow({ id: 'completed', clientName: 'Historico', barberId: BARBER_ID, barberName: BARBER_DISPLAY_NAME, date: getTodayString(), time: '14:00' }),
      status: 'completed'
    }] });
    await signInAsBarber(page);
    await expect(page.getByText('Historico')).toBeVisible();
    await openNewAppointmentModal(page);
    await fillBarberAppointmentModal(page, 'Nova Reserva');
    await page.getByRole('button', { name: /Salvar agendamento/i }).click();
    await expect(page.getByText('Agendamento criado!').first()).toBeVisible();
    expect(network.appointmentCreateRequests).toHaveLength(1);
    expect(network.internalAppointmentResponses).toHaveLength(1);
  });

  test('authenticated linked barber accesses the dashboard and sees only own appointments', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page);

    await signInAsBarber(page);

    await expect(page.getByRole('heading', { name: /Leo Barber/i })).toBeVisible();
    await expect(page.getByText(/Conta vinculada ao profissional Leo Barber/i)).toBeVisible();
    await expect(page.getByText(/Cliente do Leo/i)).toBeVisible();
    await expect(page.getByText(/Cliente do Outro/i)).toHaveCount(0);
    await expect(page.getByText(/Cliente Outro Tenant/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Gestao', exact: true })).toHaveCount(0);
    await expect(page.getByText(/Gest[aã]o M[aá]xima/i)).toHaveCount(0);

    await expect(page.getByTitle(/Marcar como Concluido/i)).toHaveCount(0);
    await expect(page.getByTitle(/Chamar no WhatsApp/i)).toHaveCount(0);
    await expect(page.getByTitle(/Editar Agendamento/i)).toHaveCount(0);
    await expect(page.getByTitle(/Cancelar Agendamento/i)).toHaveCount(0);

    expect(network.signInRequests).toHaveLength(1);
    expect(network.appointmentReadRequests).toHaveLength(0);
    expect(network.internalAppointmentResponses).toHaveLength(1);
    const response = network.internalAppointmentResponses[0][0] as Record<string, unknown>;
    expect(response.client_phone).toBeNull();
    expect(response.notes).toBeNull();
    expect(response.service_value).toBeNull();
    expect(response.commission_rate).toBeNull();
    expect(response.financial_record_id).toBeNull();

    await page.reload();

    await expect(page.getByRole('heading', { name: /Leo Barber/i })).toBeVisible();
    await expect(page.getByText(/Cliente do Leo/i)).toBeVisible();
    await expect(page.getByText(/Cliente do Outro/i)).toHaveCount(0);
    await expect(page.getByText(/Cliente Outro Tenant/i)).toHaveCount(0);
    expect(network.signInRequests).toHaveLength(1);
    expect(network.appointmentReadRequests).toHaveLength(0);
    expect(network.internalAppointmentResponses).toHaveLength(2);
  });

  test('barber creates through the snapshot-derived RPC without sending tenant or financial fields', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page);

    await signInAsBarber(page);
    await openNewAppointmentModal(page);
    await fillBarberAppointmentModal(page, 'Cliente Novo');
    await expect(page.getByLabel('Min', { exact: true })).toHaveAttribute('readonly', '');
    await expect(page.getByLabel('Min', { exact: true })).toHaveValue('30');
    await page.getByRole('button', { name: /Salvar agendamento/i }).click();

    await expect(page.getByText(/Agendamento criado!/i).first()).toBeVisible();
    await expect(page.getByText(/Cliente Novo/i)).toBeVisible();

    expect(network.appointmentCreateRequests).toHaveLength(1);
    expect(network.availabilityRequests.at(-1)).toEqual({ p_service_id: SERVICE_ID, p_local_date: getTodayString() });
    const [{ body }] = network.appointmentCreateRequests;
    const payload = body as Record<string, unknown>;

    expect(payload).toMatchObject({
      p_service_id: SERVICE_ID,
      p_start_at: `${getTodayString()}T14:00:00-03:00`,
      p_client_name: 'Cliente Novo',
      p_client_phone: '81987324097',
      p_notes: 'teste e2e barbeiro'
    });
    for (const field of ['p_barbershop_id', 'p_barber_id', 'p_barber_name', 'p_service_type', 'p_service_value', 'p_commission_rate', 'p_end_at', 'p_status']) {
      expect(payload).not.toHaveProperty(field);
    }
    expect(network.appointmentReadRequests).toHaveLength(0);
    expect(JSON.stringify(payload)).not.toContain('Gestao Maxima');
  });

  for (const [code, message] of [
    ['APPOINTMENT_ACTIVE_SLOT_CONFLICT', 'Esse horário acabou de ser reservado. Escolha outro horário.'],
    ['APPOINTMENT_TIME_OFF_CONFLICT', 'Esse horário foi bloqueado. Consulte os horários novamente.'],
    ['APPOINTMENT_OUTSIDE_WORKING_HOURS', 'Esse horário não pertence mais à jornada disponível. Consulte os horários novamente.'],
    ['APPOINTMENT_INVALID_TIME', 'Esse horário não é mais válido. Consulte os horários novamente.'],
    ['BARBER_APPOINTMENT_INVALID_TIME', 'Esse horário não é mais válido. Consulte os horários novamente.'],
    ['BARBER_APPOINTMENT_INVALID_SERVICE', 'Esse serviço não está mais disponível. Selecione outro serviço.']
  ]) {
    test(`barber creation failure ${code} keeps the form open without success feedback`, async ({ page }) => {
      const network = await installBarberSupabaseMocks(page, {
        appointmentCreateResponse: { status: 409, body: { message: code, code: 'P0001', details: 'private provider details' } }
      });
      const unhandled: string[] = [];
      page.on('pageerror', error => unhandled.push(error.message));
      await signInAsBarber(page);
      await openNewAppointmentModal(page);
      await fillBarberAppointmentModal(page, 'Cliente Falha');
      await page.getByRole('button', { name: /Salvar agendamento/i }).click();
      await expect.poll(() => network.appointmentCreateRequests.length).toBe(1);
      await expect(page.getByText(message)).toBeVisible();
      await expect(page.getByText('private provider details')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: /Novo agendamento/i })).toBeVisible();
      await expect(page.getByLabel('Cliente')).toHaveValue('Cliente Falha');
      await expect(page.getByText(/Agendamento criado!/i)).toHaveCount(0);
      expect(unhandled).toEqual([]);
    });
  }

  test('barber duration follows the selected service without manual override', async ({ page }) => {
    await installBarberSupabaseMocks(page);
    await signInAsBarber(page);
    await openNewAppointmentModal(page);
    await expect(page.getByLabel('Min', { exact: true })).toHaveValue('30');
    await page.getByLabel('Servico').selectOption({ label: 'Barba' });
    await expect(page.getByLabel('Min', { exact: true })).toHaveValue('20');
    await expect(page.getByLabel('Min', { exact: true })).not.toBeEditable();
  });

  test('barber input tampering does not override the session barber ownership', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page);

    await signInAsBarber(page);
    await openNewAppointmentModal(page);
    await fillBarberAppointmentModal(page, 'Cliente Forcado');

    await page.evaluate(() => {
      const select = document.querySelector<HTMLSelectElement>('#appointment-barber');
      if (!select) throw new Error('Barber select not found');

      const fakeOption = document.createElement('option');
      fakeOption.value = 'Barber Hack';
      fakeOption.textContent = 'Barber Hack';
      select.append(fakeOption);
      select.value = 'Barber Hack';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await page.getByRole('button', { name: /Salvar agendamento/i }).click();
    await expect(page.getByText(/Agendamento criado!/i).first()).toBeVisible();

    expect(network.appointmentCreateRequests).toHaveLength(1);
    const [{ body }] = network.appointmentCreateRequests;
    const payload = body as Record<string, unknown>;

    expect(payload).toMatchObject({ p_service_id: SERVICE_ID });
    expect(payload).not.toHaveProperty('p_barber_id');
    expect(payload).not.toHaveProperty('p_barbershop_id');
    expect(JSON.stringify(payload)).not.toContain('Barber Hack');
  });

  test('barber without barberId can sign out once from the pending link state', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page, {
      profile: {
        id: BARBER_USER_ID,
        display_name: BARBER_DISPLAY_NAME,
        role: 'barber',
        active: true,
        barbershop_id: BARBERSHOP_ID,
        barber_id: null
      },
      signOutResponse: { status: 204, delayMs: 300 }
    });

    await signInAsBarber(page);
    await expect(page.getByRole('heading', { name: 'Vínculo pendente' })).toBeVisible();
    await expect(page.getByText(/ainda não está vinculada a um profissional ativo/i)).toBeVisible();
    const signOutButton = page.getByRole('button', { name: 'Sair e voltar ao login' });
    await expect(signOutButton).toBeVisible();
    await signOutButton.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(page.getByRole('button', { name: 'Saindo...' })).toBeDisabled();
    await expect(page.getByRole('heading', { name: /Painel interno/i })).toBeVisible();
    expect(network.signOutRequests).toHaveLength(1);
  });

  test('barber without barbershopId sees a friendly error when sign out fails', async ({ page }) => {
    const network = await installBarberSupabaseMocks(page, {
      profile: {
        id: BARBER_USER_ID,
        display_name: BARBER_DISPLAY_NAME,
        role: 'barber',
        active: true,
        barbershop_id: null,
        barber_id: BARBER_ID
      },
      signOutResponse: { status: 500 }
    });

    await signInAsBarber(page);
    await expect(page.getByRole('heading', { name: 'Vínculo pendente' })).toBeVisible();
    const signOutButton = page.getByRole('button', { name: 'Sair e voltar ao login' });
    await signOutButton.click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível sair agora. Tente novamente.');
    await expect(signOutButton).toBeEnabled();
    await expect(page.getByRole('heading', { name: 'Vínculo pendente' })).toBeVisible();
    expect(network.signOutRequests).toHaveLength(1);
  });
});
