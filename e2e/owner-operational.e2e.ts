import { deflateSync } from 'node:zlib';
import { expect, test, type Page, type Route } from 'playwright/test';

const SUPABASE_URL = 'https://e2e.supabase.test';
const OWNER_BARBERSHOP_ID = '0aaf2f1b-6e5d-4a4a-a90d-fd2008d397ce';
const OTHER_BARBERSHOP_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_USER_ID = '8352cfec-3070-4cbe-b9ef-6fbabca12f0c';
const OWNER_EMAIL = 'owner@example.com';
const OWNER_PASSWORD = 'secret123';
const OWNER_DISPLAY_NAME = 'Leo Owner';
const OWNER_BARBER_ID = '252b5551-b8e7-4693-ab07-d0bbfde6ec05';
const OWNER_SERVICE_ID = '8b8a04ef-fd1d-40c9-98e1-c052345cf4b8';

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

type MockBarbershop = {
  id: string;
  financial_timezone?: string | null;
  operational_timezone?: string | null;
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
  commission_rate?: number;
  start_at: string;
  end_at: string;
  status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  notes: string | null;
  financial_record_id: string | null;
  created_at: string;
  updated_at: string;
};

type MockFinancialRecord = {
  id: string;
  appointment_id: string;
  barbershop_id: string;
  barber_id: string | null;
  service_id: string | null;
  service_type: string;
  service_value: number;
  commission_rate: number;
  commission_value: number;
  completed_at: string;
  created_at: string;
};

type CapturedRequest = {
  method: string;
  url: string;
  body: unknown;
};

type MockRpcResponse = {
  status: number;
  body: unknown;
};

type MockScenario = {
  profile?: MockProfile;
  barbershops?: MockBarbershop[];
  barbers?: MockBarber[];
  services?: MockService[];
  appointments?: MockAppointment[];
  financialRecords?: MockFinancialRecord[];
  completionRpcResponse?: MockRpcResponse;
  completedAt?: string;
  onboardingRpcResponse?: MockRpcResponse;
  availability?: (body: Record<string, unknown>) => Promise<MockRpcResponse>;
  failAgendaAfterCreate?: boolean;
  ownerCreateResponse?: MockRpcResponse;
  canonicalCreatedName?: string;
};

const ownerBusinessHours = {
  sunday: { active: false, open: '09:00', close: '18:00' },
  monday: { active: true, open: '09:00', close: '18:00' },
  tuesday: { active: true, open: '09:00', close: '18:00' },
  wednesday: { active: true, open: '09:00', close: '18:00' },
  thursday: { active: true, open: '09:00', close: '18:00' },
  friday: { active: true, open: '09:00', close: '18:00' },
  saturday: { active: true, open: '09:00', close: '16:00' }
};

const ownerBarbershop: MockBarbershop = {
  id: OWNER_BARBERSHOP_ID,
  name: 'leo do leo',
  slug: 'leo-do-leo',
  phone: '81999999999',
  address: 'Rua do Leo, 123',
  logo_url: null,
  cover_image_url: null,
  description: 'Barbearia do tenant leo do leo.',
  instagram_url: 'https://instagram.com/leo-do-leo',
  whatsapp: '81999999999',
  primary_color: '#f59e0b',
  secondary_color: '#0ea5e9',
  business_hours: ownerBusinessHours,
  slot_step_minutes: 30,
  active: true
};

const otherBarbershop: MockBarbershop = {
  id: OTHER_BARBERSHOP_ID,
  name: 'Gestão Máxima',
  slug: 'gestao-maxima',
  phone: '81888888888',
  address: 'Rua Central, 1',
  logo_url: null,
  cover_image_url: null,
  description: 'Não deve aparecer para o tenant owner.',
  instagram_url: null,
  whatsapp: null,
  primary_color: '#6366f1',
  secondary_color: '#22c55e',
  business_hours: ownerBusinessHours,
  slot_step_minutes: 30,
  active: true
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

// PNG válido no tamanho pedido, para o upload de logo/capa passar pela
// validação de dimensão mínima da tela.
const makePngFixture = (name: string, width: number, height: number) => {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const crcBuffer = Buffer.alloc(4);
    crcBuffer.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, crcBuffer]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // profundidade de bits
  header[9] = 2; // cor RGB
  const scanline = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x1f)]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => scanline));
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  return { name, mimeType: 'image/png', buffer };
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
  barbershopId,
  date,
  time
}: {
  id: string;
  clientName: string;
  barberId: string;
  barberName: string;
  barbershopId: string;
  date: string;
  time: string;
}): MockAppointment => {
  const startAt = buildLocalIso(date, time);
  const endDate = new Date(startAt);
  endDate.setMinutes(endDate.getMinutes() + 30);

  return {
    id,
    barbershop_id: barbershopId,
    client_name: clientName,
    client_phone: '85999999999',
    barber_id: barberId,
    barber_name: barberName,
    service_id: OWNER_SERVICE_ID,
    service_type: 'Corte Leo',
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

const installOwnerSupabaseMocks = async (page: Page, scenario: MockScenario = {}) => {
  const today = getTodayString();

  const profile: MockProfile = scenario.profile ?? {
    id: OWNER_USER_ID,
    display_name: OWNER_DISPLAY_NAME,
    role: 'owner',
    active: true,
    barbershop_id: OWNER_BARBERSHOP_ID,
    barber_id: null
  };

  const barbershops: MockBarbershop[] = scenario.barbershops ?? [
    { ...ownerBarbershop },
    { ...otherBarbershop }
  ];

  const barbers: MockBarber[] = scenario.barbers ?? [
    { id: OWNER_BARBER_ID, name: 'Leo Barber', barbershop_id: OWNER_BARBERSHOP_ID, active: true },
    { id: '6a1c35f2-deec-4528-82dc-10dccb601e56', name: 'Barbeiro Gestão', barbershop_id: OTHER_BARBERSHOP_ID, active: true }
  ];

  const services: MockService[] = scenario.services ?? [
    { id: OWNER_SERVICE_ID, name: 'Corte Leo', barbershop_id: OWNER_BARBERSHOP_ID, price: 60, duration_minutes: 30, commission_rate: 50, active: true },
    { id: '4cbf9f97-598a-4574-8c72-95c94ec0aba5', name: 'Serviço Gestão', barbershop_id: OTHER_BARBERSHOP_ID, price: 90, duration_minutes: 45, commission_rate: 45, active: true }
  ];

  const appointments: MockAppointment[] = scenario.appointments ?? [
    makeAppointmentRow({
      id: 'appointment-owner-tenant',
      clientName: 'Cliente Leo',
      barberId: OWNER_BARBER_ID,
      barberName: 'Leo Barber',
      barbershopId: OWNER_BARBERSHOP_ID,
      date: today,
      time: '09:00'
    }),
    makeAppointmentRow({
      id: 'appointment-other-tenant',
      clientName: 'Cliente Gestão',
      barberId: '6a1c35f2-deec-4528-82dc-10dccb601e56',
      barberName: 'Barbeiro Gestão',
      barbershopId: OTHER_BARBERSHOP_ID,
      date: today,
      time: '10:00'
    })
  ];
  const financialRecords = scenario.financialRecords ?? [];

  const signInRequests: CapturedRequest[] = [];
  const barbershopRequests: string[] = [];
  const barberRequests: string[] = [];
  const serviceRequests: string[] = [];
  const appointmentReadRequests: string[] = [];
  const availabilityRequests: Record<string, unknown>[] = [];
  const appointmentInsertRequests: Record<string, unknown>[] = [];
  const ownerCreateRequests: Record<string, unknown>[] = [];
  const completionRequests: CapturedRequest[] = [];
  const appointmentUpdateRequests: CapturedRequest[] = [];
  const onboardingRequests: CapturedRequest[] = [];
  const financialTimezoneRequests: CapturedRequest[] = [];
  const operationalTimezoneRequests: CapturedRequest[] = [];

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
        access_token: 'owner-access-token',
        refresh_token: 'owner-refresh-token',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: {
          id: OWNER_USER_ID,
          email: OWNER_EMAIL,
          user_metadata: {
            role: 'owner',
            display_name: OWNER_DISPLAY_NAME
          }
        }
      });
      return;
    }

    if (url.pathname === '/auth/v1/user') {
      await fulfillJson(route, 200, {
        id: OWNER_USER_ID,
        email: OWNER_EMAIL,
        user_metadata: {
          role: 'owner',
          display_name: OWNER_DISPLAY_NAME
        }
      });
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

    if (url.pathname === '/rest/v1/barbershops') {
      barbershopRequests.push(request.url());
      const id = toEqValue(url.searchParams.get('id'));
      const slug = toEqValue(url.searchParams.get('slug'));
      const active = toEqValue(url.searchParams.get('active'));
      const rows = barbershops.filter((shop) => {
        if (id && shop.id !== id) return false;
        if (slug && shop.slug !== slug) return false;
        if (active === 'true' && !shop.active) return false;
        return true;
      });
      if (request.method() === 'PATCH') {
        const body = parseRequestBody(route) as Record<string, unknown>;
        if ('financial_timezone' in body) {
          financialTimezoneRequests.push({ method: request.method(), url: request.url(), body });
          if (profile.role !== 'owner' || !profile.active || id !== profile.barbershop_id) {
            await fulfillJson(route, 403, { message: 'Forbidden' });
            return;
          }
          rows.forEach(shop => { shop.financial_timezone = String(body.financial_timezone); });
        }
        if ('operational_timezone' in body) {
          operationalTimezoneRequests.push({ method: request.method(), url: request.url(), body });
          if (profile.role !== 'owner' || !profile.active || id !== profile.barbershop_id) {
            await fulfillJson(route, 403, { message: 'Forbidden' });
            return;
          }
          rows.forEach(shop => { shop.operational_timezone = String(body.operational_timezone); });
        }
        // Persiste os campos enviados (aparência pública incluída), para o
        // recarregar da página devolver o que foi salvo.
        rows.forEach(shop => { Object.assign(shop, body); });
      }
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
      barberRequests.push(request.url());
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
      serviceRequests.push(request.url());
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

    if (url.pathname === '/rest/v1/appointments') {
      if (request.method() === 'POST') {
        const body = parseRequestBody(route) as Record<string, unknown>;
        appointmentInsertRequests.push(body);
        await fulfillJson(route, 403, { message: 'Direct owner INSERT is forbidden in this test.' });
        return;
      }
      appointmentReadRequests.push(request.url());
      await fulfillJson(route, 403, { message: 'Direct appointment reads are forbidden.' });
      return;
    }

    if (url.pathname === '/rest/v1/rpc/create_owner_appointment') {
      const body = parseRequestBody(route) as Record<string, unknown>;
      ownerCreateRequests.push(body);
      expect(Object.keys(body).sort()).toEqual(['p_barber_id', 'p_client_name', 'p_client_phone', 'p_notes', 'p_service_id', 'p_start_at']);
      if (scenario.ownerCreateResponse) {
        await fulfillJson(route, scenario.ownerCreateResponse.status, scenario.ownerCreateResponse.body);
        return;
      }
      const service = services.find(item => item.id === body.p_service_id && item.barbershop_id === profile.barbershop_id);
      const barber = barbers.find(item => item.id === body.p_barber_id && item.barbershop_id === profile.barbershop_id);
      if (!service || !barber) throw new Error('Invalid owner create fixture IDs');
      const id = '60000000-0000-4000-8000-000000000099';
      appointments.push({
        id, barbershop_id: profile.barbershop_id!, barber_id: barber.id, barber_name: barber.name,
        service_id: service.id, service_type: service.name, service_value: service.price,
        commission_rate: service.commission_rate, client_name: scenario.canonicalCreatedName ?? String(body.p_client_name),
        client_phone: String(body.p_client_phone), notes: body.p_notes as string | null,
        start_at: String(body.p_start_at),
        end_at: new Date(Date.parse(String(body.p_start_at)) + service.duration_minutes * 60000).toISOString(),
        status: 'scheduled', financial_record_id: null,
        created_at: String(body.p_start_at), updated_at: String(body.p_start_at)
      });
      await fulfillJson(route, 200, id);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/get_owner_availability') {
      const body = parseRequestBody(route) as Record<string, unknown>;
      availabilityRequests.push(body);
      const response = scenario.availability ? await scenario.availability(body) : { status: 200, body: [] };
      await fulfillJson(route, response.status, response.body);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/get_internal_appointments') {
      if (scenario.failAgendaAfterCreate && ownerCreateRequests.length) {
        await fulfillJson(route, 503, { message: 'Unavailable' });
        return;
      }
      const rows = appointments
        .filter((appointment) => appointment.barbershop_id === profile.barbershop_id)
        .map((appointment) => ({ ...appointment, viewer_role: 'owner' }));
      await fulfillJson(route, 200, rows);
      return;
    }

    if (url.pathname === '/rest/v1/financial_records') {
      const barbershopId = toEqValue(url.searchParams.get('barbershop_id'));
      await fulfillJson(route, 200, financialRecords.filter((record) => !barbershopId || record.barbershop_id === barbershopId));
      return;
    }

    if (url.pathname === '/rest/v1/rpc/complete_appointment_with_financial_record') {
      const body = parseRequestBody(route) as { p_appointment_id?: string };
      completionRequests.push({ method: request.method(), url: request.url(), body });
      if (scenario.completionRpcResponse) {
        await fulfillJson(route, scenario.completionRpcResponse.status, scenario.completionRpcResponse.body);
        return;
      }

      const appointment = appointments.find((item) => item.id === body.p_appointment_id);
      if (!appointment) {
        await fulfillJson(route, 404, { message: 'FINANCIAL_COMPLETION_APPOINTMENT_NOT_FOUND' });
        return;
      }
      const financialId = appointment.financial_record_id || '7d78c751-94d7-4788-a1bd-93475cf9e274';
      appointment.status = 'completed';
      appointment.financial_record_id = financialId;
      if (!financialRecords.some((record) => record.appointment_id === appointment.id)) {
        financialRecords.push({
          id: financialId,
          appointment_id: appointment.id,
          barbershop_id: appointment.barbershop_id,
          barber_id: appointment.barber_id,
          service_id: appointment.service_id,
          service_type: appointment.service_type,
          service_value: appointment.service_value,
          commission_rate: 50,
          commission_value: 30,
          completed_at: scenario.completedAt ?? new Date().toISOString(),
          created_at: new Date().toISOString()
        });
      }
      await fulfillJson(route, 200, [{ appointment_id: appointment.id, financial_record_id: financialId }]);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/update_owner_appointment') {
      const body = parseRequestBody(route) as Record<string, unknown>;
      appointmentUpdateRequests.push({ method: request.method(), url: request.url(), body });
      const appointment = appointments.find((item) => item.id === body.p_appointment_id);
      if (!appointment) {
        await fulfillJson(route, 404, { message: 'OWNER_APPOINTMENT_NOT_FOUND' });
        return;
      }

      appointment.client_name = String(body.p_client_name);
      appointment.start_at = String(body.p_start_at);
      appointment.end_at = String(body.p_end_at);
      appointment.updated_at = new Date().toISOString();
      await fulfillJson(route, 200, [{ ...appointment, viewer_role: 'owner' }]);
      return;
    }

    if (url.pathname === '/rest/v1/rpc/create_owner_barbershop') {
      const body = parseRequestBody(route) as Record<string, unknown>;
      onboardingRequests.push({ method: request.method(), url: request.url(), body });

      if (scenario.onboardingRpcResponse) {
        await fulfillJson(route, scenario.onboardingRpcResponse.status, scenario.onboardingRpcResponse.body);
        return;
      }

      const created: MockBarbershop = {
        id: '01300000-0000-4000-8000-000000000010',
        financial_timezone: (body.p_financial_timezone as string | undefined) ?? null,
        operational_timezone: (body.p_operational_timezone as string | undefined) ?? null,
        name: String(body.p_name),
        slug: String(body.p_slug),
        phone: body.p_phone as string | null,
        address: body.p_address as string | null,
        logo_url: null,
        cover_image_url: null,
        description: body.p_description as string | null,
        instagram_url: null,
        whatsapp: body.p_whatsapp as string | null,
        primary_color: null,
        secondary_color: null,
        business_hours: body.p_business_hours as MockBarbershop['business_hours'],
        slot_step_minutes: Number(body.p_slot_step_minutes),
        active: true
      };
      profile.barbershop_id = created.id;
      barbershops.push(created);
      const accept = request.headers()['accept'] || '';
      await fulfillJson(route, 200, accept.includes('application/vnd.pgrst.object+json') ? created : [created]);
      return;
    }

    await fulfillJson(route, 404, { message: `Unhandled mock path: ${url.pathname}` });
  });

  return {
    signInRequests,
    barbershopRequests,
    barberRequests,
    serviceRequests,
    appointmentReadRequests,
    availabilityRequests,
    appointmentInsertRequests,
    ownerCreateRequests,
    completionRequests,
    appointmentUpdateRequests,
    onboardingRequests,
    financialTimezoneRequests,
    operationalTimezoneRequests
  };
};

const signInAsOwner = async (page: Page, initialUrl = '/entrar') => {
  await page.addInitScript(() => {
    window.localStorage.setItem('hasSeenTour', 'true');
  });
  await page.goto(initialUrl.startsWith('/#') ? `/entrar${initialUrl.slice(1)}` : initialUrl);
  await expect(page.getByRole('heading', { name: /Entrar no painel/i })).toBeVisible({ timeout: 15_000 });
  await page.locator('label').filter({ hasText: 'E-mail' }).locator('xpath=following-sibling::input').fill(OWNER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(OWNER_PASSWORD);
  await page.locator('form button[type="submit"]').click();
};

const openOwnerManagement = async (page: Page) => {
  await page.getByRole('navigation', { name: 'Seções do painel', exact: true })
    .getByRole('button', { name: 'Gestão' })
    .click();
};

test('owner uploads logo and cover, saves next to the images and keeps them after refresh', async ({ page }) => {
  await installOwnerSupabaseMocks(page);
  const uploadedPaths: string[] = [];
  await page.route('**/storage/v1/object/**', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: CORS_HEADERS });
    if (request.method() === 'GET') {
      return route.fulfill({
        contentType: 'image/png',
        body: makePngFixture('stored.png', 8, 8).buffer,
        headers: CORS_HEADERS
      });
    }
    expect(request.method()).toBe('POST');
    const objectPath = new URL(request.url()).pathname.split('/barbershop-branding/')[1];
    uploadedPaths.push(objectPath);
    await fulfillJson(route, 200, { Key: `barbershop-branding/${objectPath}` });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsOwner(page, '/#management-public-presence');
  const presence = page.locator('#management-public-presence');
  await expect(presence.getByRole('button', { name: 'Escolher logo', exact: true })).toBeVisible();
  await expect(presence.getByRole('button', { name: 'Escolher capa', exact: true })).toBeVisible();
  await expect(presence.getByText('Não publicada', { exact: true })).toHaveCount(2);
  // Endereço manual fora do caminho principal: recolhido até abrir.
  await expect(presence.getByLabel('URL da logo')).toBeHidden();

  await presence.getByLabel('Arquivo da logo', { exact: true })
    .setInputFiles(makePngFixture('logo.png', 512, 512));
  await expect(presence.getByText('Logo enviada. Falta salvar para publicar.')).toBeVisible();
  await expect(presence.getByText('Falta salvar', { exact: true })).toHaveCount(1);

  await presence.getByLabel('Arquivo da capa', { exact: true })
    .setInputFiles(makePngFixture('capa.png', 1600, 600));
  await expect(presence.getByText('Capa enviada. Falta salvar para publicar.')).toBeVisible();
  await expect(presence.getByText('Falta salvar', { exact: true })).toHaveCount(2);
  expect(uploadedPaths).toHaveLength(2);
  expect(uploadedPaths[0]).toMatch(new RegExp(`^${OWNER_BARBERSHOP_ID}/logo-.+\\.png$`));
  expect(uploadedPaths[1]).toMatch(new RegExp(`^${OWNER_BARBERSHOP_ID}/cover-.+\\.png$`));

  await presence.getByRole('button', { name: 'Salvar aparência', exact: true }).click();
  await expect(presence.getByText('Publicada', { exact: true })).toHaveCount(2);
  const logoUrl = `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${uploadedPaths[0]}`;
  const coverUrl = `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${uploadedPaths[1]}`;
  await expect(presence.locator(`img[src="${logoUrl}"]`).first()).toBeVisible();
  await expect(presence.locator(`img[src="${coverUrl}"]`).first()).toBeVisible();

  await page.reload();
  await expect(presence.getByText('Publicada', { exact: true })).toHaveCount(2);
  await expect(presence.locator(`img[src="${logoUrl}"]`).first()).toBeVisible();
  await expect(presence.locator(`img[src="${coverUrl}"]`).first()).toBeVisible();

  // Substituir gera endereço novo: a prévia troca na hora, sem cache antigo.
  await presence.getByLabel('Arquivo da logo', { exact: true })
    .setInputFiles(makePngFixture('logo-nova.png', 512, 512));
  await expect(presence.getByText('Falta salvar', { exact: true })).toHaveCount(1);
  expect(uploadedPaths).toHaveLength(3);
  expect(uploadedPaths[2]).not.toBe(uploadedPaths[0]);
  const newLogoUrl = `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${uploadedPaths[2]}`;
  await expect(presence.locator(`img[src="${newLogoUrl}"]`).first()).toBeVisible();

  // Respiro interno igual nas seções da Gestão no celular.
  const paddings = await page.evaluate(() => {
    const selectors = [
      '#management-public-presence > section',
      '#management-readiness > section',
      '#management-team > section',
      '#management-catalog > section',
      '#management-billing .ui-billing-panel',
      '#management-billing [aria-label="Estado comercial"]'
    ];
    return selectors.flatMap((selector) => {
      const element = document.querySelector<HTMLElement>(selector);
      return element ? [getComputedStyle(element).paddingLeft] : [];
    });
  });
  expect(paddings.length).toBeGreaterThanOrEqual(4);
  expect(new Set(paddings).size).toBe(1);
  expect(Number.parseFloat(paddings[0])).toBeGreaterThanOrEqual(20);
});

test('owner adds and replaces a barber photo with persistence after refresh', async ({ page }) => {
  await installOwnerSupabaseMocks(page);
  let path: string | null = null;
  const uploaded: string[] = [];
  const removed: string[] = [];
  const row = () => ({ id: OWNER_BARBER_ID, name: 'Leo Barber', active: true, barbershop_id: OWNER_BARBERSHOP_ID, photo_path: path });
  await page.route('**/rest/v1/barbers?*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'PATCH') {
      expect(url.searchParams.get('id')).toBe(`eq.${OWNER_BARBER_ID}`);
      expect(url.searchParams.get('barbershop_id')).toBe(`eq.${OWNER_BARBERSHOP_ID}`);
      expect(url.searchParams.get('photo_path')).toBe(path ? `eq.${path}` : 'is.null');
      const body = request.postDataJSON();
      expect(Object.keys(body)).toEqual(['photo_path']);
      expect(uploaded).toContain(body.photo_path);
      path = body.photo_path;
    }
    const single = request.headers().accept?.includes('vnd.pgrst.object');
    await fulfillJson(route, 200, single ? row() : [row()]);
  });
  await page.route('**/storage/v1/object/**', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: CORS_HEADERS });
    if (request.method() === 'GET') return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', 'base64'), headers: CORS_HEADERS });
    if (request.method() === 'DELETE') {
      const paths = request.postDataJSON().prefixes as string[];
      expect(paths).not.toContain(path);
      removed.push(...paths);
      return fulfillJson(route, 200, []);
    }
    expect(request.method()).toBe('POST');
    const objectPath = new URL(request.url()).pathname.split('/barbershop-branding/')[1];
    expect(objectPath).toMatch(new RegExp(`^${OWNER_BARBERSHOP_ID}/barbers/${OWNER_BARBER_ID}/[a-f0-9-]+\\.png$`));
    uploaded.push(objectPath);
    await fulfillJson(route, 200, { Key: `barbershop-branding/${objectPath}` });
  });
  await signInAsOwner(page, '/#management-catalog');
  const input = page.locator(`#barber-photo-${OWNER_BARBER_ID}`);
  await expect(page.getByText(/Subir foto de|Alterar foto de/)).toBeVisible();
  const fixture = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', 'base64') };
  await input.setInputFiles(fixture);
  await expect(page.getByText('Foto salva.', { exact: true })).toBeVisible();
  const first = path;
  await page.reload();
  await expect(page.getByText(/Alterar foto de/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('img', { name: 'Foto de Leo Barber' })).toHaveAttribute('src', `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${first}`);
  await input.setInputFiles(fixture);
  await expect(page.getByText('Foto salva.', { exact: true })).toBeVisible();
  expect(path).not.toBe(first);
  expect(removed).toEqual([first]);
  await page.reload();
  await expect(page.getByText(/Alterar foto de/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('img', { name: 'Foto de Leo Barber' })).toHaveAttribute('src', `${SUPABASE_URL}/storage/v1/object/public/barbershop-branding/${path}`);
  expect(uploaded).toHaveLength(2);
});

test.describe('owner team invitations', () => {
  const invitationId = 'eeee0033-0000-4000-8000-000000000201';
  const secondBarber = 'eeee0033-0000-4000-8000-000000000011';
  const tokenA = 'a'.repeat(64);
  const tokenB = 'b'.repeat(64);
  const invitationRow = (token = tokenA) => ({ invitation_id: invitationId, token, expires_at: '2030-10-01T10:00:00Z' });
  const setup = async (page: Page) => {
    await page.route('https://**/*', (route) => route.abort());
    const network = await installOwnerSupabaseMocks(page, { barbers: [
      { id: OWNER_BARBER_ID, name: 'Leo Barber', barbershop_id: OWNER_BARBERSHOP_ID, active: true },
      { id: secondBarber, name: 'Leo Barber', barbershop_id: OWNER_BARBERSHOP_ID, active: true }
    ] });
    const calls: Array<{ rpc: string; body: unknown }> = [];
    let issueCount = 0;
    let revokeFails = false;
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/*team_invitation`, async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: CORS_HEADERS }); return; }
      const rpc = new URL(route.request().url()).pathname.split('/').pop()!;
      calls.push({ rpc, body: parseRequestBody(route) });
      if (rpc === 'issue_team_invitation') {
        issueCount += 1;
        await fulfillJson(route, 200, [invitationRow(issueCount === 1 ? tokenA : tokenB)]);
      } else if (revokeFails) {
        await fulfillJson(route, 400, { code: 'P0001', message: 'TEAM_INVITATION_UNAVAILABLE', details: 'private detail' });
      } else { await fulfillJson(route, 200, null); }
    });
    for (const rpc of ['list_team_invitations', 'list_linked_barber_profiles']) {
      // A leitura completa em lotes acrescenta ordenação e faixa à URL.
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/${rpc}*`, async (route) => {
        if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: CORS_HEADERS }); return; }
        await fulfillJson(route, 200, []);
      });
    }
    return { network, calls, failRevoke: (value: boolean) => { revokeFails = value; } };
  };
  const open = async (page: Page) => {
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await page.getByLabel('Profissional do convite', { exact: true }).selectOption(OWNER_BARBER_ID);
    await page.getByLabel('E-mail do convite', { exact: true }).fill('barber@example.test');
  };

  test('issues, copies, shares, reissues and revokes without manual linking', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const mocks = await setup(page);
    const consoleMessages: string[] = [];
    const unexpectedRequests: string[] = [];
    page.on('console', (message) => consoleMessages.push(message.text()));
    page.on('request', (request) => {
      const body = request.postData() || '';
      if (request.url().includes(tokenA) || request.url().includes(tokenB) || body.includes(tokenA) || body.includes(tokenB)
        || request.url().includes('/rest/v1/team_invitations')) unexpectedRequests.push(request.url());
    });
    await signInAsOwner(page, '/#management-public-presence');
    const entry = page.locator('#management-team').getByRole('button', { name: 'Gerar convite', exact: true });
    await entry.scrollIntoViewIfNeeded();
    await expect(entry).toBeVisible();
    await expect(page).toHaveURL(/#management-public-presence$/);
    await expect(page.getByLabel('E-mail do convite', { exact: true })).toHaveCount(0);
    await page.evaluate(() => {
      Object.assign(window, { invitationCopy: '', invitationShare: null });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { Object.assign(window, { invitationCopy: value }); } } });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (value: ShareData) => { Object.assign(window, { invitationShare: value }); } });
    });
    await open(page);
    await expect(page).toHaveURL(/#management-team$/);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Convite gerado', exact: true })).toBeVisible();
    const linkA = new URL(`/convite#token=${tokenA}`, page.url()).href;
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveValue(linkA);
    expect(mocks.calls[0]).toEqual({ rpc: 'issue_team_invitation', body: { p_barber_id: OWNER_BARBER_ID, p_recipient_email: 'barber@example.test' } });
    await page.getByRole('button', { name: 'Copiar', exact: true }).click();
    await expect(page.getByText('Link copiado.', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { invitationCopy: string }).invitationCopy)).toBe(linkA);
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { invitationShare: ShareData }).invitationShare)).toEqual({ title: 'Convite de acesso', text: 'Use este link para acessar seu convite.', url: linkA });
    await expect(page.getByText('Gerar um novo convite invalida o convite anterior deste profissional.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Gerar novo convite', exact: true }).click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveValue(new URL(`/convite#token=${tokenB}`, page.url()).href);
    expect(await page.locator('#management-team').innerHTML()).not.toContain(tokenA);
    mocks.failRevoke(true);
    await page.getByRole('button', { name: 'Revogar', exact: true }).click();
    await expect(page.getByText('Não foi possível concluir esta ação com o convite.', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Link do convite', { exact: true })).toBeVisible();
    mocks.failRevoke(false);
    await page.getByRole('button', { name: 'Revogar', exact: true }).click();
    await expect(page.getByText('Convite revogado.', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    expect(mocks.calls.at(-1)).toEqual({ rpc: 'revoke_team_invitation', body: { p_invitation_id: invitationId } });
    await page.getByRole('button', { name: 'Fechar convite', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Vincular usuário', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('E-mail usado no login', { exact: true })).toHaveCount(0);
    expect(page.url()).toMatch(/\/entrar#management-team$/);
    const storage = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    expect(storage).not.toContain(tokenA); expect(storage).not.toContain(tokenB);
    expect(consoleMessages.join('\n')).not.toContain(tokenA); expect(consoleMessages.join('\n')).not.toContain(tokenB);
    expect(unexpectedRequests).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('manual copy and cancelled share preserve the generated result', async ({ page }) => {
    await setup(page);
    await signInAsOwner(page, '/#management-team');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    });
    await open(page);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Copiar', exact: true }).click();
    await expect(page.getByText('Selecione o link abaixo e copie manualmente.', { exact: true })).toBeVisible();
    await page.getByLabel('Link do convite', { exact: true }).focus();
    expect(await page.getByLabel('Link do convite', { exact: true }).evaluate((input: HTMLInputElement) => input.selectionEnd! - input.selectionStart!)).toBeGreaterThan(64);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('clipboard denied'); } } });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('cancelled', 'AbortError'); } });
    });
    await page.getByRole('button', { name: 'Gerar novo convite', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Convite gerado', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Copiar', exact: true }).click();
    await expect(page.getByText('Selecione o link abaixo e copie manualmente.', { exact: true })).toBeVisible();
  });

  for (const exit of ['close', 'navigate'] as const) {
  test(`${exit} during a pending issue prevents duplicate submit and stale resurrection`, async ({ page }) => {
    const mocks = await setup(page);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let started = 0;
    let completed = false;
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/issue_team_invitation`, async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: CORS_HEADERS }); return; }
      started += 1;
      await gate;
      await fulfillJson(route, 200, [invitationRow()]);
      completed = true;
    });
    await signInAsOwner(page, '/#management-team');
    await open(page);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await expect.poll(() => started).toBe(1);
    await expect(page.getByRole('button', { name: 'Aguarde...', exact: true })).toBeDisabled();
    if (exit === 'close') await page.getByRole('button', { name: 'Fechar convite', exact: true }).click();
    else await page.locator('a[href="#management-catalog"]').first().click();
    await expect(page.getByLabel('E-mail do convite', { exact: true })).toHaveCount(0);
    await open(page);
    await expect(page).toHaveURL(/#management-team$/);
    release();
    await expect.poll(() => completed).toBe(true);
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Gerar convite', exact: true })).toBeEnabled();
    expect(started).toBe(1); expect(mocks.calls).toHaveLength(0);
  });
  }

  test('professional change, management navigation and refresh discard tokens', async ({ page }) => {
    const mocks = await setup(page);
    await signInAsOwner(page, '/#management-team');
    await open(page);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toBeVisible();
    await page.getByLabel('Profissional do convite', { exact: true }).selectOption(secondBarber);
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toBeVisible();
    expect(mocks.calls.at(-1)?.body).toEqual({ p_barber_id: secondBarber, p_recipient_email: 'barber@example.test' });
    await page.locator('a[href="#management-catalog"]').first().click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('E-mail do convite', { exact: true })).toHaveCount(0);
    await expect(page.locator('#management-team').getByRole('button', { name: 'Gerar convite', exact: true })).toBeVisible();
    await page.locator('a[href="#management-team"]').first().click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    await open(page);
    await expect(page.getByRole('heading', { name: 'Convite gerado', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(page.getByLabel('Link do convite', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar convite', exact: true }).click();
    await open(page);
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Gerar convite', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
  });

  test('issue failure is sanitized and never becomes success or a local invitation', async ({ page }) => {
    await setup(page);
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/issue_team_invitation`, async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: CORS_HEADERS }); return; }
      await fulfillJson(route, 400, { code: 'P0001', message: 'TEAM_INVITATION_UNAVAILABLE', details: tokenA, hint: 'private SQL' });
    });
    await signInAsOwner(page, '/#management-team');
    await open(page);
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(page.getByText('Não foi possível concluir esta ação com o convite.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Gerar convite', exact: true })).toBeEnabled();
    await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
    expect(await page.locator('#management-team').innerHTML()).not.toContain(tokenA);
  });
});

test.describe('owner operational dashboard e2e', () => {
  test('owner availability opens with the selected agenda barber ID, even for homonyms', async ({ page }) => {
    const barberB = '252b5551-b8e7-4693-ab07-d0bbfde6ec06';
    const slot = { start_at: '2030-10-01T09:00:00-03:00', end_at: '2030-10-01T09:30:00-03:00' };
    const network = await installOwnerSupabaseMocks(page, {
      barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }],
      barbers: [OWNER_BARBER_ID, barberB].map(id => ({ id, name: 'Mesmo nome', barbershop_id: OWNER_BARBERSHOP_ID, active: true })),
      appointments: [],
      availability: async () => ({ status: 200, body: [slot] })
    });
    await signInAsOwner(page);
    await page.locator('#schedule-barber').selectOption(barberB);
    await expect(page.locator('#schedule-barber')).toHaveValue(barberB);
    await page.getByLabel('Data da agenda').fill('2030-10-01');
    await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
    await expect(page.locator('#appointment-barber')).toHaveValue(barberB, { timeout: 15000 });
    await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
    expect(network.availabilityRequests.every(body => body.p_barber_id === barberB)).toBe(true);
    await page.locator('#appointment-client-name').fill('Barbeiro B');
    await page.locator('#appointment-client-phone').fill('81999990000');
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();
    await expect.poll(() => network.ownerCreateRequests.length).toBe(1);
    expect(network.ownerCreateRequests[0]).toMatchObject({ p_barber_id: barberB, p_start_at: slot.start_at });
  });

  test.describe('initial operational day', () => {
    test.use({ timezoneId: 'UTC' });
    for (const manualBeforeLoad of [false, true]) {
      test(`timezone arrival respects explicit selection: ${manualBeforeLoad}`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2030-10-01T01:00:00Z'));
        await installOwnerSupabaseMocks(page);
        let release!: () => void;
        const wait = new Promise<void>(resolve => { release = resolve; });
        await page.route(`${SUPABASE_URL}/rest/v1/barbershops*`, async route => {
          if (route.request().method() !== 'GET') {
            await route.fallback();
            return;
          }
          await wait;
          await fulfillJson(route, 200, { ...ownerBarbershop, operational_timezone: 'America/Recife' });
        });
        await signInAsOwner(page);
        const date = page.getByLabel('Data da agenda');
        await expect(date).toHaveValue('');
        if (manualBeforeLoad) await date.fill('2030-09-25');
        release();
        await expect(page.getByText('Fuso operacional não configurado.', { exact: false })).toHaveCount(0);
        await expect(date).toHaveValue(manualBeforeLoad ? '2030-09-25' : '2030-09-30');
        await date.fill('2030-09-24');
        await openOwnerManagement(page);
        await page.getByLabel('Fuso horário operacional', { exact: true }).selectOption('America/Recife');
        await page.getByRole('button', { name: 'Confirmar fuso horário operacional', exact: true }).click();
        await expect(page.getByText('Fuso horário operacional atual: America/Recife')).toBeVisible();
        await page.getByRole('navigation', { name: 'Seções do painel', exact: true }).getByRole('button', { name: 'Agenda', exact: true }).click();
        await expect(date).toHaveValue('2030-09-24');
      });
    }
  });

  test('owner textual edit preserves fractional historical timestamps without pretending they are availability slots', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2030-10-01T15:00:00Z'));
    const appointment = {
      ...makeAppointmentRow({ id: '60000000-0000-4000-8000-000000000055', clientName: 'Precisao textual', barberId: OWNER_BARBER_ID, barberName: 'Leo Barber', barbershopId: OWNER_BARBERSHOP_ID, date: '2030-10-01', time: '09:00' }),
      start_at: '2030-10-01T09:00:12.123456-03:00', end_at: '2030-10-01T09:30:12.123456-03:00'
    };
    const network = await installOwnerSupabaseMocks(page, { appointments: [appointment], barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }] });
    await signInAsOwner(page);
    await page.locator('article').filter({ hasText: 'Precisao textual' }).getByRole('button', { name: 'Editar', exact: true }).click();
    await page.locator('#appointment-notes').fill('Somente texto');
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();
    await expect.poll(() => network.appointmentUpdateRequests.length).toBe(1);
    expect(network.appointmentUpdateRequests[0].body).toMatchObject({ p_start_at: appointment.start_at, p_end_at: appointment.end_at });
    expect(network.availabilityRequests).toEqual([]);
  });

  test('owner availability creates exact slots and reschedules through the authenticated reader', async ({ page }) => {
    const slot = { start_at: '2030-10-01T09:00:00-03:00', end_at: '2030-10-01T10:00:00-03:00' };
    let created = false;
    const network = await installOwnerSupabaseMocks(page, {
      canonicalCreatedName: 'Cliente canônico',
      barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }],
      services: [{ id: OWNER_SERVICE_ID, name: 'Corte Leo', barbershop_id: OWNER_BARBERSHOP_ID, price: 60, duration_minutes: 60, commission_rate: 50, active: true }],
      availability: async body => ({ status: 200, body: created && !body.p_appointment_id ? [] : [slot] })
    });
    await signInAsOwner(page);
    await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
    await page.locator('#appointment-date').fill('2030-10-01');
    await page.locator('#appointment-client-name').fill('Cliente Availability');
    await page.locator('#appointment-client-phone').fill('81999990000');
    await expect(page.locator('#appointment-duration')).toHaveAttribute('readonly', '');
    await expect(page.locator('#appointment-duration')).toHaveValue('60');
    await expect(page.locator('#appointment-service-value')).toHaveAttribute('readonly', '');
    await expect(page.locator('#appointment-service-value')).toHaveValue('60');
    await expect(page.getByText('Valor definido pelo catálogo do serviço.')).toBeVisible();
    await page.getByRole('button', { name: '09:00 – 10:00', exact: true }).click();
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();
    await expect.poll(() => network.ownerCreateRequests.length).toBe(1);
    created = true;
    expect(network.ownerCreateRequests[0]).toMatchObject({ p_start_at: slot.start_at });
    expect(network.availabilityRequests.at(-1)).toEqual({ p_service_id: OWNER_SERVICE_ID, p_barber_id: OWNER_BARBER_ID, p_local_date: '2030-10-01', p_appointment_id: null });
    await expect(page.getByText('Agendamento criado!')).toBeVisible();
    await expect(page.locator('article').filter({ hasText: 'Cliente Availability' })).toHaveCount(0);
    expect(network.appointmentInsertRequests).toHaveLength(0);
    await page.locator('article').filter({ hasText: 'Cliente canônico' }).getByRole('button', { name: 'Editar', exact: true }).click();
    await expect(page.locator('#appointment-service-value')).toHaveAttribute('readonly', '');
    await expect(page.locator('#appointment-service-value')).toHaveValue('60');
    const count = network.availabilityRequests.length;
    await page.locator('#appointment-client-name').fill('Texto preservado');
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();
    await expect.poll(() => network.appointmentUpdateRequests.length).toBe(1);
    expect(network.appointmentUpdateRequests[0].body).toMatchObject({ p_start_at: slot.start_at, p_end_at: new Date(slot.end_at).toISOString() });
    expect(network.availabilityRequests).toHaveLength(count);
    await page.locator('article').filter({ hasText: 'Texto preservado' }).getByRole('button', { name: 'Editar', exact: true }).click();
    await page.getByRole('button', { name: 'Reagendar', exact: true }).click();
    await page.getByRole('button', { name: '09:00 – 10:00', exact: true }).click();
    expect(network.availabilityRequests.at(-1)?.p_appointment_id).toBe('60000000-0000-4000-8000-000000000099');
    await expect(page.getByRole('button', { name: '10:00 – 11:00', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();
    await expect.poll(() => network.appointmentUpdateRequests.length).toBe(2);
    expect(network.appointmentUpdateRequests[1].body).toMatchObject({ p_start_at: slot.start_at, p_end_at: slot.end_at });
    expect(network.appointmentReadRequests).toEqual([]);
    await expect(page.getByRole('heading', { name: 'Editar agendamento' })).toHaveCount(0);
    const beforeNew = network.availabilityRequests.length;
    await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
    await expect(page.getByText('Nenhum horário disponível nesta data.')).toBeVisible();
    expect(network.availabilityRequests.length).toBeGreaterThan(beforeNew);
    await expect(page.getByRole('button', { name: '09:00 – 10:00', exact: true })).toHaveCount(0);
  });

  test('owner availability does not claim insert failed when agenda reload fails', async ({ page }) => {
    const network = await installOwnerSupabaseMocks(page, {
      failAgendaAfterCreate: true,
      barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }],
      availability: async () => ({ status: 200, body: [{ start_at: '2030-10-01T09:00:00-03:00', end_at: '2030-10-01T09:30:00-03:00' }] })
    });
    await signInAsOwner(page);
    await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
    await page.locator('#appointment-client-name').fill('Sem ID temporário');
    await page.locator('#appointment-client-phone').fill('81999990000');
    await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();
    await expect(page.getByText('Agendamento criado. Atualize a página para recarregar a agenda.')).toBeVisible();
    expect(network.ownerCreateRequests).toHaveLength(1);
    expect(network.appointmentInsertRequests).toHaveLength(0);
    await expect(page.locator('article').filter({ hasText: 'Sem ID temporário' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Novo agendamento' })).toHaveCount(0);
  });

  for (const malformed of [false, true]) {
    test(`owner writer failure keeps the form without fallback (malformed receipt=${malformed})`, async ({ page }) => {
      const network = await installOwnerSupabaseMocks(page, {
        appointments: [],
        barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }],
        availability: async () => ({ status: 200, body: [{ start_at: '2030-10-01T09:00:00-03:00', end_at: '2030-10-01T09:30:00-03:00' }] }),
        ownerCreateResponse: malformed ? { status: 200, body: null } : { status: 400, body: { code: 'P0001', message: 'APPOINTMENT_TIME_OFF_CONFLICT' } }
      });
      await signInAsOwner(page);
      await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
      await page.locator('#appointment-client-name').fill('Não persistido');
      await page.locator('#appointment-client-phone').fill('81999990000');
      await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
      await page.getByRole('button', { name: 'Salvar agendamento' }).click();
      await expect(page.getByText(malformed
        ? 'Não foi possível confirmar o identificador do agendamento. Atualize a agenda antes de tentar novamente.'
        : 'Não foi possível salvar o agendamento. Tente novamente.')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Novo agendamento' })).toBeVisible();
      await expect(page.locator('#appointment-client-name')).toHaveValue('Não persistido');
      await expect(page.locator('article').filter({ hasText: 'Não persistido' })).toHaveCount(0);
      expect(network.ownerCreateRequests).toHaveLength(1);
      expect(network.appointmentInsertRequests).toHaveLength(0);
    });
  }

  test('owner availability invalidates dimensions by ID and ignores stale responses for homonyms', async ({ page }) => {
    const barber2 = '252b5551-b8e7-4693-ab07-d0bbfde6ec06';
    const service2 = '8b8a04ef-fd1d-40c9-98e1-c052345cf4b9';
    let release!: () => void;
    let delayed = false;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const network = await installOwnerSupabaseMocks(page, {
      barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }],
      barbers: [OWNER_BARBER_ID, barber2].map(id => ({ id, name: 'Mesmo nome', barbershop_id: OWNER_BARBERSHOP_ID, active: true })),
      services: [OWNER_SERVICE_ID, service2].map(id => ({ id, name: 'Mesmo serviço', price: 60, duration_minutes: 30, commission_rate: 50, active: true, barbershop_id: OWNER_BARBERSHOP_ID })),
      availability: async body => {
        if (body.p_service_id === service2 && !delayed) { delayed = true; await wait; }
        return { status: 200, body: [{ start_at: `${body.p_local_date}T${body.p_service_id === service2 ? '11' : '09'}:00:00-03:00`, end_at: `${body.p_local_date}T${body.p_service_id === service2 ? '11' : '09'}:30:00-03:00` }] };
      }
    });
    await signInAsOwner(page);
    await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
    const save = page.getByRole('button', { name: 'Salvar agendamento' });
    await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
    await expect(save).toBeEnabled();
    await page.locator('#appointment-service').selectOption(service2);
    await expect(save).toBeDisabled();
    await expect.poll(() => delayed).toBe(true);
    await page.locator('#appointment-service').selectOption(OWNER_SERVICE_ID);
    await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
    const staleResponse = page.waitForResponse(response => response.url().endsWith('/rpc/get_owner_availability') && response.request().postDataJSON()?.p_service_id === service2);
    release();
    await staleResponse;
    await expect(page.getByRole('button', { name: '11:00 – 11:30', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '09:00 – 09:30', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#appointment-barber').selectOption(barber2);
    await expect(save).toBeDisabled();
    await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
    await page.locator('#appointment-date').fill('2030-10-02');
    await expect(save).toBeDisabled();
    await page.getByRole('button', { name: '09:00 – 09:30', exact: true }).click();
    await page.locator('#appointment-service').selectOption(service2);
    await page.getByRole('button', { name: '11:00 – 11:30', exact: true }).click();
    await page.locator('#appointment-client-name').fill('IDs distintos');
    await page.locator('#appointment-client-phone').fill('81999990000');
    await save.click();
    await expect.poll(() => network.ownerCreateRequests.length).toBe(1);
    expect(network.ownerCreateRequests[0]).toMatchObject({ p_barber_id: barber2, p_service_id: service2, p_start_at: '2030-10-02T11:00:00-03:00' });
    expect(network.appointmentInsertRequests).toHaveLength(0);
  });

  for (const state of ['empty', 'error', 'timezone'] as const) {
    test(`owner availability ${state} never invents local slots`, async ({ page }) => {
      await installOwnerSupabaseMocks(page, {
        barbershops: [{ ...ownerBarbershop, operational_timezone: state === 'timezone' ? null : 'America/Recife' }],
        availability: async () => state === 'empty' ? { status: 200, body: [] } : { status: 400, body: { message: 'PUBLIC_AVAILABILITY_INVALID_SERVICE' } }
      });
      await signInAsOwner(page);
      await page.getByRole('button', { name: 'Agendar', exact: true }).last().click();
      await expect(page.getByText(state === 'empty' ? 'Nenhum horário disponível nesta data.' : state === 'timezone' ? 'Configure o fuso operacional da barbearia antes de agendar.' : 'Não foi possível consultar os horários. Verifique o serviço, o barbeiro e a configuração da agenda.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Salvar agendamento' })).toBeDisabled();
      await expect(page.locator('#appointment-time')).toHaveCount(0);
    });
  }

  test('owner availability protects completed history in Agenda', async ({ page }) => {
    const appointment = makeAppointmentRow({ id: 'history', clientName: 'Histórico', barberId: OWNER_BARBER_ID, barberName: 'Leo Barber', barbershopId: OWNER_BARBERSHOP_ID, date: getTodayString(), time: '09:00' });
    const network = await installOwnerSupabaseMocks(page, { appointments: [{ ...appointment, status: 'completed' }] });
    await signInAsOwner(page);
    await page.locator('article').filter({ hasText: 'Histórico' }).getByRole('button', { name: 'Ver detalhes' }).click();
    await expect(page.getByRole('heading', { name: 'Detalhes do agendamento' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reagendar', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Salvar agendamento' })).toHaveCount(0);
    expect(network.availabilityRequests).toEqual([]);
  });
  for (const browserZone of ['UTC', 'America/Recife', 'America/New_York']) {
    test.describe(`financial calendar in ${browserZone}`, () => {
      test.use({ timezoneId: browserZone });
      test('uses tenant calendar for history, presets and CSV without changing agenda', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-10-01T02:45:00Z'));
        const appointments = ['Included', 'Excluded'].map((name, index) => {
          const appointment = makeAppointmentRow({ id: `zone-${index}`, clientName: name,
            barberId: OWNER_BARBER_ID, barberName: 'Leo Barber', barbershopId: OWNER_BARBERSHOP_ID, date: '2026-09-29', time: '10:00' });
          appointment.status = 'completed';
          appointment.financial_record_id = `finance-${index}`;
          return appointment;
        });
        const financialRecords: MockFinancialRecord[] = appointments.map((a, index) => ({
          id: a.financial_record_id!, appointment_id: a.id, barbershop_id: a.barbershop_id,
          barber_id: a.barber_id, service_id: a.service_id, service_type: a.service_type,
          service_value: 60, commission_rate: 50, commission_value: 30,
          completed_at: index === 0 ? '2026-10-01T02:30:00Z' : '2026-10-01T03:30:00Z',
          created_at: '2026-10-01T03:30:00Z'
        }));
        await installOwnerSupabaseMocks(page, { appointments, financialRecords,
          barbershops: [{ ...ownerBarbershop, financial_timezone: 'America/Recife' }] });
        await signInAsOwner(page);
        await expect(page.getByLabel('Data financeira', { exact: true })).toHaveValue('2026-09-30');
        const operational = await page.getByLabel('Data operacional', { exact: true }).inputValue();
        await page.getByLabel('Data financeira', { exact: true }).fill('2026-09-29');
        await expect(page.getByLabel('Data operacional', { exact: true })).toHaveValue(operational);
        await page.getByRole('button', { name: 'Clientes', exact: true }).click();
        await page.getByLabel('Data de conclusão', { exact: true }).fill('2026-09-30');
        await expect(page.getByRole('cell', { name: /^Included/ })).toBeVisible();
        await expect(page.getByRole('cell', { name: /^Excluded/ })).toHaveCount(0);
        await expect(page.locator('#tour-stats')).toContainText('R$ 60,00');
        await page.getByTitle('Exportar Dados (PDF/Excel)').click();
        await page.locator('.ui-modal-backdrop').getByRole('button', { name: 'Hoje', exact: true }).click();
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Gerar Excel' }).click();
        const stream = await (await download).createReadStream();
        let csv = '';
        for await (const chunk of stream!) csv += chunk.toString();
        expect(csv).toContain('Included');
        expect(csv).not.toContain('Excluded');
        expect(csv).toContain('30/09/2026;23:30');
        const pdfDownload = page.waitForEvent('download');
        await page.getByTitle('Baixar Relatório do Dia (PDF)').click();
        const pdfStream = await (await pdfDownload).createReadStream();
        let pdf = '';
        for await (const chunk of pdfStream!) pdf += chunk.toString('latin1');
        expect(pdf).toContain('Included');
        expect(pdf).not.toContain('Excluded');
        expect(pdf).toContain('30/09/2026 23:30');
        await page.getByRole('button', { name: 'Relatórios', exact: true }).click();
        await expect(page.locator('input[type="month"]')).toHaveValue('2026-09');
        await expect(page.getByText('30/09/2026', { exact: true })).toBeVisible();
        await page.reload();
        await page.getByRole('button', { name: 'Clientes', exact: true }).click();
        await expect(page.getByLabel('Data de conclusão', { exact: true })).toHaveValue('2026-09-30');
        await expect(page.getByRole('cell', { name: /^Included/ })).toBeVisible();
        await expect(page.getByRole('cell', { name: /^Excluded/ })).toHaveCount(0);
      });
    });
  }
  test.describe('operational timezone configuration', () => {
    test.use({ timezoneId: 'America/New_York' });

    test('onboarding detects the operational timezone automatically without asking', async ({ page }) => {
      const network = await installOwnerSupabaseMocks(page, { profile: {
        id: OWNER_USER_ID, display_name: OWNER_DISPLAY_NAME, role: 'owner', active: true, barbershop_id: null, barber_id: null
      }, barbershops: [] });
      await signInAsOwner(page);
      await expect(page.getByLabel('Fuso horário da agenda (opcional)')).toHaveCount(0);
      expect(network.onboardingRequests).toHaveLength(0);
      await page.getByLabel('Nome da barbearia').fill('Operational Shop');
      await page.getByRole('button', { name: 'Criar barbearia', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Deixe a página com a sua cara' })).toBeVisible();
      await page.getByRole('button', { name: 'Pular por agora' }).click();
      await expect(page.getByRole('heading', { name: 'Barbearia criada' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Copiar link', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Mandar no WhatsApp', exact: true })).toBeVisible();
      expect(network.onboardingRequests[0].body).toMatchObject({
        p_operational_timezone: 'America/New_York', p_financial_timezone: 'America/New_York'
      });
      await page.getByRole('button', { name: 'Ir pro painel', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/');
      await expect(page.getByRole('heading', { name: 'Agenda do dia' })).toBeVisible({ timeout: 15_000 });
      await openOwnerManagement(page);
      await expect(page.getByText('Fuso horário operacional atual: America/New_York', { exact: true })).toBeVisible();
      expect(network.operationalTimezoneRequests).toHaveLength(0);
      expect(network.financialTimezoneRequests).toHaveLength(0);
    });

    test('explicit settings save and subsequent edit survive reload independently of finance', async ({ page }) => {
      const duplicateKeys: string[] = [];
      page.on('console', message => {
        if (message.type() === 'error' && message.text().includes('same key')) duplicateKeys.push(message.text());
      });
      const network = await installOwnerSupabaseMocks(page, { barbershops: [{ ...ownerBarbershop, financial_timezone: 'UTC' }] });
      await signInAsOwner(page, '/#management-public-presence');
      await expect(page.getByText('Não configurado', { exact: true })).toBeVisible();
      const input = page.getByLabel('Fuso horário operacional', { exact: true });
      await expect(input).toHaveValue('America/New_York');
      expect(network.operationalTimezoneRequests).toHaveLength(0);
      await expect(input.locator('option[value="America/Recife"]')).toHaveCount(1);
      await expect(input.locator('option[value="America/Sao_Paulo"]')).toHaveCount(1);
      expect(network.operationalTimezoneRequests).toHaveLength(0);
      for (const timezone of ['America/Recife', 'America/Sao_Paulo']) {
        await input.selectOption(timezone);
        await page.getByRole('button', { name: 'Confirmar fuso horário operacional', exact: true }).click();
        await expect(page.getByText(`Fuso horário operacional atual: ${timezone}`)).toBeVisible();
        await page.reload();
        await expect(input).toHaveValue(timezone, { timeout: 15_000 });
        await expect(page.getByText('Fuso horário atual: UTC', { exact: true })).toBeVisible();
      }
      expect(network.operationalTimezoneRequests.map(request => request.body)).toEqual([
        { operational_timezone: 'America/Recife' }, { operational_timezone: 'America/Sao_Paulo' }
      ]);
      expect(network.financialTimezoneRequests).toHaveLength(0);
      expect(duplicateKeys).toEqual([]);
    });
  });

  test.describe('financial timezone configuration', () => {
    test.use({ timezoneId: 'America/New_York' });

    test('onboarding detects the financial timezone automatically without asking', async ({ page }) => {
      const failedRequests: string[] = [];
      // External font loading is not part of this flow; serve it locally so
      // network conditions cannot fail the request assertion below.
      await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route =>
        route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      page.on('requestfailed', request => failedRequests.push(`${new URL(request.url()).pathname}: ${request.failure()?.errorText}`));
      const network = await installOwnerSupabaseMocks(page, { profile: {
        id: OWNER_USER_ID, display_name: OWNER_DISPLAY_NAME, role: 'owner', active: true, barbershop_id: null, barber_id: null
      }, barbershops: [] });
      await signInAsOwner(page);
      await expect(page.getByLabel('Fuso horário dos relatórios financeiros (opcional)')).toHaveCount(0);
      expect(network.onboardingRequests).toHaveLength(0);
      await page.getByLabel('Nome da barbearia').fill('Timezone Shop');
      const financialLoaded = page.waitForResponse(response => response.url().includes('/rest/v1/financial_records'));
      await page.getByRole('button', { name: 'Criar barbearia', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Deixe a página com a sua cara' })).toBeVisible();
      await page.getByRole('button', { name: 'Pular por agora' }).click();
      await expect(page.getByRole('heading', { name: 'Barbearia criada' })).toBeVisible();
      expect(network.onboardingRequests[0].body).toHaveProperty('p_financial_timezone', 'America/New_York');
      await page.getByRole('button', { name: 'Ir pro painel', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/');
      await expect(page.getByRole('heading', { name: 'Agenda do dia' })).toBeVisible();
      await (await financialLoaded).finished();
      await openOwnerManagement(page);
      await expect(page.getByText('Fuso horário atual: America/New_York', { exact: true })).toBeVisible();
      expect(network.financialTimezoneRequests).toHaveLength(0);
      // Going to the panel reloads the app and cancels in-flight requests from the old page.
      expect(failedRequests.filter(failure => !failure.endsWith(': net::ERR_ABORTED'))).toEqual([]);
    });

    test('existing null requires confirmation and saved timezone survives reload and login', async ({ page }) => {
      const network = await installOwnerSupabaseMocks(page);
      await signInAsOwner(page, '/#management-public-presence');
      await expect(page.getByText('Fuso horário financeiro não configurado: usando America/Sao_Paulo.', { exact: true })).toBeVisible();
      const input = page.getByLabel('Fuso horário', { exact: true });
      await expect(input).toHaveValue('America/New_York');
      expect(network.financialTimezoneRequests).toHaveLength(0);
      await expect(input.locator('option[value="America/Recife"]')).toHaveCount(1);
      expect(network.financialTimezoneRequests).toHaveLength(0);
      await input.selectOption('America/Recife');
      await page.getByRole('button', { name: 'Confirmar e salvar fuso horário' }).click();
      await expect(page.getByText('Fuso horário atual: America/Recife')).toBeVisible();
      expect(network.financialTimezoneRequests[0].body).toEqual({ financial_timezone: 'America/Recife' });
      await page.reload();
      await expect(input).toHaveValue('America/Recife');
      expect(network.financialTimezoneRequests).toHaveLength(1);
      await input.selectOption('America/Sao_Paulo');
      await page.getByRole('button', { name: 'Confirmar e salvar fuso horário' }).click();
      await expect(page.getByText('Fuso horário atual: America/Sao_Paulo')).toBeVisible();
      await page.route(`${SUPABASE_URL}/auth/v1/logout*`, route => route.fulfill({ status: 204, headers: CORS_HEADERS }));
      await page.getByRole('button', { name: 'Sair', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Sair', exact: true }).click();
      await expect(page.getByRole('heading', { name: /Entrar no painel/i })).toBeVisible({ timeout: 15_000 });
      await signInAsOwner(page, '/#management-public-presence');
      await expect(input).toHaveValue('America/Sao_Paulo');
      expect(network.financialTimezoneRequests).toHaveLength(2);
    });
  });

  test.describe('canonical financial completion time', () => {
    test.use({ timezoneId: 'UTC' });

    for (const [startDay, completedDay] of [['2026-09-15', '2026-09-16'], ['2026-09-30', '2026-10-01']]) {
      test(`preserves completion date and totals across reload: ${startDay} to ${completedDay}`, async ({ page }) => {
        const completedAt = `${completedDay}T00:10:00.000Z`;
        await page.clock.setFixedTime(new Date(completedAt));
        const appointment = makeAppointmentRow({
          id: 'appointment-boundary', clientName: 'Cliente Fronteira', barberId: OWNER_BARBER_ID,
          barberName: 'Leo Barber', barbershopId: OWNER_BARBERSHOP_ID, date: startDay, time: '23:30'
        });
        appointment.start_at = `${startDay}T23:30:00.000Z`;
        appointment.end_at = `${completedDay}T00:00:00.000Z`;
        const network = await installOwnerSupabaseMocks(page, { appointments: [appointment], completedAt });
        await signInAsOwner(page);
        await page.getByLabel('Data operacional', { exact: true }).fill(startDay);
        await page.getByRole('button', { name: 'Concluir', exact: true }).click();
        await expect(page.getByText('Agendamento concluído e financeiro lançado!')).toBeVisible();
        await page.getByRole('button', { name: 'Clientes', exact: true }).click();

        const assertCanonicalHistory = async () => {
          const date = page.getByLabel('Data de conclusão', { exact: true });
          await date.fill(completedDay);
          await expect(page.getByRole('cell', { name: /Cliente Fronteira/ })).toHaveCount(0);
          await date.fill(startDay);
          const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: /Cliente Fronteira/ }) });
          await expect(row).toBeVisible();
          await expect(row).toContainText('21:10');
          await expect(row).toContainText('R$ 60,00');
          await expect(page.locator('#tour-stats')).toContainText('R$ 60,00');
          await expect(page.locator('#tour-stats')).toContainText('R$ 30,00');
        };

        await assertCanonicalHistory();
        await page.reload();
        await page.getByRole('button', { name: 'Clientes', exact: true }).click();
        await assertCanonicalHistory();
        expect(appointment.start_at).toBe(`${startDay}T23:30:00.000Z`);
        expect(network.completionRequests).toHaveLength(1);
        expect(network.appointmentUpdateRequests).toHaveLength(0);
      });
    }

    for (const status of [200, 500]) {
      test(`does not invent finance when the post-completion read is unavailable (${status})`, async ({ page }) => {
        const completedAt = '2026-10-01T10:10:00.000Z';
        await page.clock.setFixedTime(new Date(completedAt));
        const appointment = makeAppointmentRow({
          id: 'appointment-read-failure', clientName: 'Cliente Leitura', barberId: OWNER_BARBER_ID,
          barberName: 'Leo Barber', barbershopId: OWNER_BARBERSHOP_ID, date: '2026-10-01', time: '06:00'
        });
        const financialRecords: MockFinancialRecord[] = [];
        const network = await installOwnerSupabaseMocks(page, { appointments: [appointment], financialRecords, completedAt });
        await signInAsOwner(page);
        await expect(page.getByRole('button', { name: 'Concluir', exact: true })).toBeVisible();
        const financialUrl = `${SUPABASE_URL}/rest/v1/financial_records*`;
        await page.route(financialUrl, route => fulfillJson(route, status, status === 200 ? [] : { message: 'Read unavailable' }));
        await page.getByRole('button', { name: 'Concluir', exact: true }).click();
        await expect(page.getByText('Atendimento concluído, mas não foi possível atualizar o financeiro. Atualize a página.')).toBeVisible();
        expect(appointment.status).toBe('completed');
        expect(financialRecords).toHaveLength(1);
        expect(financialRecords[0].completed_at).toBe(completedAt);
        await page.getByRole('button', { name: 'Clientes', exact: true }).click();
        await expect(page.getByRole('cell', { name: /Cliente Leitura/ })).toHaveCount(0);
        await expect(page.locator('#tour-stats')).not.toContainText('R$ 60,00');
        await page.unroute(financialUrl);
        await page.reload();
        await page.getByRole('button', { name: 'Clientes', exact: true }).click();
        const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: /Cliente Leitura/ }) });
        await expect(row).toContainText('07:10');
        expect(network.completionRequests).toHaveLength(1);
        expect(financialRecords).toHaveLength(1);
      });
    }
  });

  test('new owner completes onboarding atomically and reaches dashboard without reload', async ({ page }) => {
    const network = await installOwnerSupabaseMocks(page, {
      profile: {
        id: OWNER_USER_ID,
        display_name: OWNER_DISPLAY_NAME,
        role: 'owner',
        active: true,
        barbershop_id: null,
        barber_id: null
      },
      barbershops: []
    });

    await signInAsOwner(page);
    await expect(page.getByRole('heading', { name: 'Crie sua barbearia' })).toBeVisible();
    await page.getByLabel('Nome da barbearia').fill('Barbearia Atomic');
    await page.getByLabel('Endereço do seu link de agendamento').fill('barbearia-atomic');
    await expect(page.getByLabel('Telefone', { exact: true })).toHaveCount(0);
    await page.getByLabel('WhatsApp').fill('81999999999');
    await expect(page.getByLabel('WhatsApp')).toHaveValue('(81) 99999-9999');
    await page.getByRole('button', { name: 'Criar barbearia' }).click();

    await expect(page.getByRole('heading', { name: 'Deixe a página com a sua cara' })).toBeVisible();
    await page.getByRole('button', { name: 'Pular por agora' }).click();
    await expect(page.getByRole('heading', { name: 'Barbearia criada' })).toBeVisible();
    await expect(page.locator('code', { hasText: '/book/barbearia-atomic' })).toBeVisible();
    await page.getByRole('button', { name: 'Ir pro painel', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Agenda do dia' })).toBeVisible();
    expect(network.onboardingRequests).toHaveLength(1);
    expect(network.onboardingRequests[0].body).toMatchObject({
      p_name: 'Barbearia Atomic',
      p_slug: 'barbearia-atomic',
      p_whatsapp: '5581999999999',
      p_phone: '5581999999999'
    });
  });

  test('failed owner onboarding shows friendly error and creates no phantom tenant', async ({ page }) => {
    const network = await installOwnerSupabaseMocks(page, {
      profile: {
        id: OWNER_USER_ID,
        display_name: OWNER_DISPLAY_NAME,
        role: 'owner',
        active: true,
        barbershop_id: null,
        barber_id: null
      },
      barbershops: [],
      onboardingRpcResponse: {
        status: 400,
        body: { message: 'OWNER_ONBOARDING_SLUG_TAKEN' }
      }
    });

    await signInAsOwner(page);
    await page.getByLabel('Nome da barbearia').fill('Duplicate Shop');
    await page.getByLabel('Endereço do seu link de agendamento').fill('duplicate-shop');
    await page.getByRole('button', { name: 'Criar barbearia' }).click();

    await expect(page.getByText('Este endereço da página já está em uso. Escolha outro.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Crie sua barbearia' })).toBeVisible();
    expect(network.onboardingRequests).toHaveLength(1);
  });

  test('financial completion persists after reload and remote failure creates no phantom record', async ({ page, browser }) => {
    test.setTimeout(60_000);
    // Relógio depois do horário do atendimento (09:00): concluir
    // agendamento futuro é bloqueado, então o teste fixa a hora.
    const completedAt = `${getTodayString()}T15:00:00-03:00`;
    await page.clock.setFixedTime(new Date(completedAt));
    const network = await installOwnerSupabaseMocks(page, { completedAt });
    await signInAsOwner(page);

    await page.getByRole('button', { name: 'Concluir' }).first().click();
    await expect(page.getByText('Agendamento concluído e financeiro lançado!')).toBeVisible();
    expect(network.completionRequests).toHaveLength(1);

    await page.getByRole('button', { name: 'Clientes' }).click();
    await expect(page.getByText('Data de conclusão', { exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: /Cliente Leo/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Excluir atendimento de Cliente Leo' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver detalhes atendimento de Cliente Leo' }).click();
    await expect(page.getByRole('heading', { name: 'Detalhes do agendamento' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Cliente', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Salvar agendamento' })).toHaveCount(0);
    await page.getByText(/Os dados ficam somente para consulta/).locator('..').evaluate((form) => (
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    ));
    expect(network.appointmentUpdateRequests).toHaveLength(0);
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Clientes' }).click();
    await expect(page.getByRole('cell', { name: /Cliente Leo/ }).first()).toBeVisible();

    const failedContext = await browser.newContext();
    const failedPage = await failedContext.newPage();
    await failedPage.clock.setFixedTime(new Date(completedAt));
    const failedNetwork = await installOwnerSupabaseMocks(failedPage, {
      completionRpcResponse: {
        status: 400,
        body: { message: 'forced financial failure' }
      }
    });
    await signInAsOwner(failedPage);
    await failedPage.getByRole('button', { name: 'Concluir' }).first().click();
    await expect(failedPage.getByText(/Não foi possível concluir o agendamento e salvar o financeiro/)).toBeVisible();
    await failedPage.getByRole('button', { name: 'Clientes' }).click();
    await expect(failedPage.getByRole('cell', { name: /Cliente Leo/ })).toHaveCount(0);
    expect(failedNetwork.completionRequests).toHaveLength(1);
    await failedContext.close();
  });

  test('linked client uses the modern appointment update flow', async ({ page }) => {
    const today = getTodayString();
    await page.clock.setFixedTime(new Date(`${today}T15:00:00-03:00`));
    const linkedAppointment = makeAppointmentRow({
      id: 'appointment-linked-client',
      clientName: 'Cliente Editavel',
      barberId: OWNER_BARBER_ID,
      barberName: 'Leo Barber',
      barbershopId: OWNER_BARBERSHOP_ID,
      date: today,
      time: '11:00'
    });
    const network = await installOwnerSupabaseMocks(page, {
      appointments: [linkedAppointment],
      financialRecords: [{
        id: 'financial-linked-client',
        appointment_id: linkedAppointment.id,
        barbershop_id: OWNER_BARBERSHOP_ID,
        barber_id: OWNER_BARBER_ID,
        service_id: OWNER_SERVICE_ID,
        service_type: 'Corte Leo',
        service_value: 60,
        commission_rate: 50,
        commission_value: 30,
        completed_at: linkedAppointment.start_at,
        created_at: linkedAppointment.created_at
      }]
    });

    await signInAsOwner(page);
    await page.getByRole('button', { name: 'Clientes' }).click();
    await page.getByRole('button', { name: 'Editar atendimento de Cliente Editavel' }).click();

    await expect(page.getByRole('heading', { name: 'Editar agendamento' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Cliente', exact: true })).toHaveValue('Cliente Editavel');
    await page.getByRole('textbox', { name: 'Cliente', exact: true }).fill('Cliente Atualizado');
    await page.getByRole('button', { name: 'Salvar agendamento' }).click();

    await expect.poll(() => network.appointmentUpdateRequests.length).toBe(1);
    expect(network.appointmentUpdateRequests[0].body).toMatchObject({
      p_appointment_id: linkedAppointment.id,
      p_client_name: 'Cliente Atualizado'
    });
    await expect(page.getByText('Agendamento atualizado!')).toBeVisible();
  });

  test('owner sees only own tenant data, operational checklist, and public booking link', async ({ page }) => {
    const network = await installOwnerSupabaseMocks(page);

    await signInAsOwner(page);

    await expect(page.getByText('leo do leo', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Prontidão operacional/i, includeHidden: true })).toBeHidden();
    await expect(page.getByRole('heading', { name: /Catálogo operacional/i, includeHidden: true })).toBeHidden();
    await openOwnerManagement(page);
    await expect(page.getByRole('heading', { name: /Prontidão operacional/i })).toBeVisible();
    await expect(page.getByText(/Agendamento pronto para receber clientes\./i)).toBeVisible();
    await expect(page.locator('#owner-barbershop-settings').getByText('/book/leo-do-leo')).toBeVisible();
    await expect(page.getByRole('link', { name: /Abrir link/i })).toHaveAttribute('href', '/book/leo-do-leo');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (text: string) => { (window as Window & { copiedBookingLink?: string }).copiedBookingLink = text; }
      } });
    });
    await page.getByRole('button', { name: 'Copiar link', exact: true }).click();
    expect(await page.evaluate(() => (window as Window & { copiedBookingLink?: string }).copiedBookingLink))
      .toBe(`${new URL(page.url()).origin}/book/leo-do-leo`);

    await expect(page.getByRole('heading', { name: /Catálogo operacional/i })).toBeVisible();
    await expect(page.locator('input[value="Leo Barber"]').first()).toBeVisible();
    await expect(page.locator('input[value="Corte Leo"]').first()).toBeVisible();
    await page.getByRole('navigation', { name: 'Seções do painel', exact: true }).getByRole('button', { name: 'Agenda' }).click();
    await expect(page.getByText('Cliente Leo')).toBeVisible();

    await expect(page.getByText(/Gest[aã]o M[aá]xima/i)).toHaveCount(0);
    await expect(page.getByText('Barbeiro Gestão')).toHaveCount(0);
    await expect(page.getByText('Serviço Gestão')).toHaveCount(0);
    await expect(page.getByText('Cliente Gestão')).toHaveCount(0);

    expect(network.signInRequests).toHaveLength(1);
    expect(network.barbershopRequests.some((url) => url.includes(`id=eq.${OWNER_BARBERSHOP_ID}`))).toBeTruthy();
    expect(network.barberRequests.some((url) => url.includes(`barbershop_id=eq.${OWNER_BARBERSHOP_ID}`))).toBeTruthy();
    expect(network.serviceRequests.some((url) => url.includes(`barbershop_id=eq.${OWNER_BARBERSHOP_ID}`))).toBeTruthy();
    expect(network.appointmentReadRequests).toHaveLength(0);
  });

  test('remote owner cannot create an ephemeral vale', async ({ page }) => {
    await installOwnerSupabaseMocks(page);
    await signInAsOwner(page);

    const valeButton = page.getByRole('button', { name: 'Vale', exact: true });
    await expect(valeButton).toBeDisabled();
    await page.getByRole('navigation', { name: 'Seções do painel', exact: true })
      .getByRole('button', { name: 'Vales' })
      .click();

    await expect(page.getByRole('status', { name: 'Vales indisponíveis no ambiente online' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Registrar Vale' })).toHaveCount(0);
  });

  test('remote settings do not expose local backup or restore actions', async ({ page }) => {
    await installOwnerSupabaseMocks(page);
    await signInAsOwner(page);
    await page.locator('#tour-settings-btn').click();

    await expect(page.getByText('Backup e restauração locais estão disponíveis apenas no modo local de demonstração.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Baixar Backup' })).toHaveCount(0);
    await expect(page.getByText('Restaurar Dados')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Salvar Alterações' })).toBeVisible();
  });

  test('owner management workspace is responsive and returns to the agenda', async ({ page }) => {
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (route) => route.abort());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installOwnerSupabaseMocks(page);
    await signInAsOwner(page);
    await openOwnerManagement(page);
    await expect(page).toHaveURL(/#management-public-presence$/);

    await expect(page.getByRole('heading', { name: 'Gestão da barbearia' })).toBeVisible();
    await expect(page.getByText('Prévia pública')).toBeVisible();
    await expect(page.getByText('Capa da barbearia')).toBeVisible();
    await expect(page.locator('.ui-branding-preview[class~="bg-gray-950/80"]')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Grupos da gestão' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Configurações da barbearia/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Acesso da equipe/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Catálogo operacional/i })).toBeVisible();
    await page.getByLabel('Nome da barbearia').fill('Nome em edição não salvo');

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 }
    ]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        offenders: Array.from(document.querySelectorAll<HTMLElement>('body *'))
          .map((element) => ({
            tag: element.tagName.toLowerCase(),
            className: typeof element.className === 'string' ? element.className.slice(0, 120) : '',
            right: Math.round(element.getBoundingClientRect().right),
            width: Math.round(element.getBoundingClientRect().width)
          }))
          .filter((item) => item.right > document.documentElement.clientWidth + 1)
          .sort((a, b) => b.right - a.right)
          .slice(0, 8)
      }));
      expect(
        dimensions.scrollWidth,
        `elementos fora da largura: ${JSON.stringify(dimensions.offenders)}`
      ).toBeLessThanOrEqual(dimensions.clientWidth + 1);
      await expect(page.getByRole('link', { name: 'Presença pública' })).toBeVisible();
      await expect(page.getByRole('button', { name: /Salvar aparência/i })).toBeVisible();

      const contrast = await page.evaluate(() => {
        const parseRgb = (value: string): [number, number, number] => {
          const channels = value.match(/[\d.]+/g)?.slice(0, 3).map(Number);
          if (!channels || channels.length !== 3) throw new Error(`Unsupported color: ${value}`);
          return channels as [number, number, number];
        };
        const luminance = (value: string) => {
          const channels = parseRgb(value).map((channel) => {
            const normalized = channel / 255;
            return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
          });
          return (0.2126 * channels[0]) + (0.7152 * channels[1]) + (0.0722 * channels[2]);
        };
        const ratio = (foreground: string, background: string) => {
          const light = Math.max(luminance(foreground), luminance(background));
          const dark = Math.min(luminance(foreground), luminance(background));
          return (light + 0.05) / (dark + 0.05);
        };
        const root = document.querySelector<HTMLElement>('.ui-branding-settings');
        const heading = root?.querySelector<HTMLElement>('h2');
        const label = root?.querySelector<HTMLElement>('.ui-branding-label');
        const input = root?.querySelector<HTMLInputElement>('.ui-input[type="text"]');
        const button = root?.querySelector<HTMLButtonElement>('button[type="submit"]');
        const preview = root?.querySelector<HTMLElement>('.ui-branding-preview-card');
        const previewHeading = preview?.querySelector<HTMLElement>('h3');
        const previewDescription = preview?.querySelector<HTMLElement>('p');
        if (!root || !heading || !label || !input || !button || !preview || !previewHeading || !previewDescription) {
          throw new Error('Branding controls not found');
        }

        const surface = getComputedStyle(root).backgroundColor;
        const inputStyle = getComputedStyle(input);
        const buttonStyle = getComputedStyle(button);
        return {
          heading: ratio(getComputedStyle(heading).color, surface),
          label: ratio(getComputedStyle(label).color, surface),
          input: ratio(inputStyle.color, inputStyle.backgroundColor),
          placeholder: ratio(getComputedStyle(input, '::placeholder').color, inputStyle.backgroundColor),
          button: ratio(buttonStyle.color, buttonStyle.backgroundColor),
          previewHeading: ratio(getComputedStyle(previewHeading).color, getComputedStyle(preview).backgroundColor),
          previewDescription: ratio(getComputedStyle(previewDescription).color, getComputedStyle(preview).backgroundColor)
        };
      });

      expect(contrast.heading).toBeGreaterThanOrEqual(4.5);
      expect(contrast.label).toBeGreaterThanOrEqual(4.5);
      expect(contrast.input).toBeGreaterThanOrEqual(4.5);
      expect(contrast.placeholder).toBeGreaterThanOrEqual(4.5);
      expect(contrast.button).toBeGreaterThanOrEqual(4.5);
      expect(contrast.previewHeading).toBeGreaterThanOrEqual(4.5);
      expect(contrast.previewDescription).toBeGreaterThanOrEqual(4.5);
    }

    await page.setViewportSize({ width: 390, height: 844 });

    await page.getByRole('button', { name: 'Abrir navegação' }).click();
    const mobileNavigation = page.getByRole('complementary', { name: 'Navegação mobile' });
    await mobileNavigation.getByRole('button', { name: 'Agenda' }).click();
    await expect(page.getByRole('heading', { name: 'Agenda do dia' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Gestão da barbearia', includeHidden: true })).toBeHidden();

    await page.setViewportSize({ width: 195, height: 422 });
    await page.getByRole('button', { name: 'Abrir navegação' }).click();
    await page.getByRole('complementary', { name: 'Navegação mobile' }).getByRole('button', { name: 'Gestão' }).click();
    await expect(page.getByLabel('Nome da barbearia')).toHaveValue('Nome em edição não salvo');
    const zoomDimensions = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      offenders: Array.from(document.querySelectorAll<HTMLElement>('body *'))
        .map((element) => ({
          tag: element.tagName.toLowerCase(),
          className: typeof element.className === 'string' ? element.className.slice(0, 120) : '',
          right: Math.round(element.getBoundingClientRect().right),
          width: Math.round(element.getBoundingClientRect().width)
        }))
        .filter((item) => item.right > document.documentElement.clientWidth + 1)
        .sort((a, b) => b.right - a.right)
        .slice(0, 8)
    }));
    expect(
      zoomDimensions.scrollWidth,
      `elementos fora da largura: ${JSON.stringify(zoomDimensions.offenders)}`
    ).toBeLessThanOrEqual(zoomDimensions.clientWidth + 1);
  });

  test('owner restores management hashes on refresh and browser history', async ({ page }) => {
    await installOwnerSupabaseMocks(page);
    await signInAsOwner(page, '/#management-team');

    await expect(page.locator('a[href="#management-team"]')).toHaveAttribute('aria-current', 'page', { timeout: 15000 });
    await page.reload();
    await expect(page.locator('a[href="#management-team"]')).toHaveAttribute('aria-current', 'page', { timeout: 15000 });

    await page.locator('a[href="#management-catalog"]').click();
    await expect(page).toHaveURL(/#management-catalog$/);
    await page.reload();
    await expect(page.locator('a[href="#management-catalog"]')).toHaveAttribute('aria-current', 'page', { timeout: 15000 });

    await page.goBack();
    await expect(page.locator('a[href="#management-team"]')).toHaveAttribute('aria-current', 'page', { timeout: 15000 });
    await page.goForward();
    await expect(page.locator('a[href="#management-catalog"]')).toHaveAttribute('aria-current', 'page', { timeout: 15000 });

    await page.goto('/#management-unknown');
    await expect(page.getByRole('heading', { name: 'Agenda do dia' })).toBeVisible();
    await expect(page.locator('#management-team')).toBeHidden();
  });

  test('owner shell keeps navigation accessible and responsive', async ({ page }) => {
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (route) => route.abort());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installOwnerSupabaseMocks(page);
    await signInAsOwner(page);

    const desktopNavigation = page.getByRole('navigation', { name: 'Seções do painel', exact: true });
    await expect(page.getByRole('main')).toBeVisible();
    await expect(desktopNavigation.getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: 'Recolher navegação' }).click();
    await expect(page.getByRole('button', { name: 'Expandir navegação' })).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Expandir navegação' }).click();
    await expect(page.getByRole('button', { name: 'Recolher navegação' })).toBeVisible();
    await desktopNavigation.getByRole('button', { name: 'Clientes' }).click();
    await expect(page.getByRole('heading', { name: 'Clientes', exact: true })).toBeVisible();
    await expect(desktopNavigation.getByRole('button', { name: 'Clientes' })).toHaveAttribute('aria-current', 'page');
    await desktopNavigation.getByRole('button', { name: 'Relatórios' }).click();
    await expect(page.getByRole('heading', { name: 'Relatórios', exact: true })).toBeVisible();

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 }
    ]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth
      }));
      expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
      await expect(page.getByRole('heading', { name: 'Relatórios', exact: true })).toBeVisible();
    }

    await page.getByRole('button', { name: 'Abrir navegação' }).click();
    const mobileNavigation = page.getByRole('complementary', { name: 'Navegação mobile' });
    await expect(mobileNavigation).toBeVisible();
    await expect(mobileNavigation.getByRole('button', { name: 'Sair' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mobileNavigation).toBeHidden();
    await expect(page.getByRole('button', { name: 'Abrir navegação' })).toBeFocused();

    await page.setViewportSize({ width: 390, height: 844 });
    const bottomNavigation = page.getByRole('navigation', { name: 'Navegação principal', exact: true });
    await expect(bottomNavigation).toBeVisible();
    for (const label of ['Hoje', 'Agenda', 'Clientes', 'Vendas', 'Comissões']) {
      await expect(bottomNavigation.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    await bottomNavigation.getByRole('button', { name: 'Hoje', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hoje', exact: true })).toBeVisible();
    await expect(page.getByText('Atendimentos hoje')).toBeVisible();
    await expect(page.getByText('Faturamento do dia')).toBeVisible();
    await expect(page.getByText('Ticket médio')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Agenda de hoje' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Agendar cliente' }).first()).toBeVisible();
    await expect(bottomNavigation.getByRole('button', { name: 'Hoje', exact: true })).toHaveAttribute('aria-current', 'page');
    await bottomNavigation.getByRole('button', { name: 'Vendas', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Relatórios', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Vendas' })).toHaveAttribute('aria-selected', 'true');
    await bottomNavigation.getByRole('button', { name: 'Comissões', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Comissões', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Comissões por profissional' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Exportar CSV' })).toBeVisible();

    await page.setViewportSize({ width: 195, height: 422 });
    const zoomDimensions = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth
    }));
    expect(zoomDimensions.scrollWidth).toBeLessThanOrEqual(zoomDimensions.clientWidth + 1);
    await expect(page.getByRole('button', { name: 'Abrir navegação' })).toBeVisible();
  });

  test('owner scheduling workspace keeps date, filter and appointments usable across viewports', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2030-10-01T01:00:00Z'));
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (route) => route.abort());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installOwnerSupabaseMocks(page, {
      barbershops: [{ ...ownerBarbershop, operational_timezone: 'America/Recife' }],
      appointments: [makeAppointmentRow({
        id: 'appointment-owner-tenant',
        clientName: 'Cliente Leo',
        barberId: OWNER_BARBER_ID,
        barberName: 'Leo Barber',
        barbershopId: OWNER_BARBERSHOP_ID,
        date: '2030-09-30',
        time: '09:00'
      })]
    });
    await signInAsOwner(page);

    await expect(page.getByRole('heading', { name: 'Agenda do dia' })).toBeVisible();
    const initialDate = await page.getByLabel('Data da agenda').inputValue();
    expect(initialDate).toBe('2030-09-30');
    await expect(page.getByLabel('Barbeiro', { exact: true })).toBeVisible();
    await expect(page.getByText('Cliente Leo')).toBeVisible();
    await expect(page.getByText('Agendado', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Dia anterior' }).click();
    await expect(page.getByLabel('Data operacional')).not.toHaveValue(initialDate);
    await page.getByRole('button', { name: 'Próximo dia' }).click();
    await expect(page.getByLabel('Data operacional')).toHaveValue(initialDate);

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 }
    ]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.locator('.ui-schedule').evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth
      }));
      expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
      await expect(page.getByLabel('Data da agenda')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Agendar', exact: true }).last()).toBeVisible();
      await expect(page.getByText('Cliente Leo')).toBeVisible();
    }

    await page.setViewportSize({ width: 390, height: 844 });

    await page.setViewportSize({ width: 195, height: 422 });
    const zoomDimensions = await page.locator('.ui-schedule').evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth
    }));
    expect(zoomDimensions.scrollWidth).toBeLessThanOrEqual(zoomDimensions.clientWidth + 1);
    await expect(page.getByLabel('Data da agenda')).toBeVisible();
  });

});
