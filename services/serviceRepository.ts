import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { DEFAULT_SETTINGS, Service } from '../types';
import { generateId, isUuid } from '../utils';
import { countAppointmentsForService, countFutureAppointmentsForService, futureCatalogBlockMessage } from './appointmentRepository';
import { duplicateServiceNameMessage, SERVICE_DURATION_MAX_MINUTES, SERVICE_DURATION_MIN_MINUTES } from '../utils/catalogValidation';
import { fetchAllPages } from './paginatedRead';

const SETTINGS_STORAGE_KEY = 'barbearia_settings';

type DatabaseServiceRow = {
  id: string;
  name: string;
  barbershop_id: string | null;
  price: number | string;
  duration_minutes: number;
  // Ausente na leitura direta da tabela; presente só via RPC interna.
  commission_rate?: number | string | null;
  active: boolean;
};

type DatabasePublicServiceRow = Pick<DatabaseServiceRow, 'id' | 'name' | 'price' | 'duration_minutes'>;

export type ListServicesOptions = {
  includeInactive?: boolean;
};

export type CreateServiceInput = {
  id?: string;
  name: string;
  price: number;
  durationMinutes: number;
  commissionRate?: number | null;
  barbershopId?: string;
  active?: boolean;
};

export type UpdateServiceInput = {
  name?: string;
  price?: number;
  durationMinutes?: number;
  /** undefined preserva; null limpa a taxa (ausência, não zero). */
  commissionRate?: number | null;
  active?: boolean;
};

const validateServiceValues = (input: {
  price?: number; durationMinutes?: number; commissionRate?: number | null;
}): void => {
  if (input.price !== undefined && (!Number.isFinite(input.price) || input.price < 0)) {
    throw new Error('Confira o valor do serviço: use um número maior ou igual a zero, como 35,00.');
  }
  if (input.durationMinutes !== undefined
    && (!Number.isInteger(input.durationMinutes)
      || input.durationMinutes < SERVICE_DURATION_MIN_MINUTES
      || input.durationMinutes > SERVICE_DURATION_MAX_MINUTES)) {
    throw new Error(`A duração deve ser um número inteiro entre ${SERVICE_DURATION_MIN_MINUTES} e ${SERVICE_DURATION_MAX_MINUTES} minutos.`);
  }
  if (input.commissionRate !== undefined && input.commissionRate !== null
    && (!Number.isFinite(input.commissionRate) || input.commissionRate < 0 || input.commissionRate > 100)) {
    throw new Error('A comissão deve ficar entre 0 e 100%, ou vazia para não definir taxa.');
  }
};

const mapServiceWriteError = (error: { code?: string; message?: string }, name?: string): Error => {
  const details = `${error.code || ''} ${error.message || ''}`;
  if (details.includes('23505') || details.includes('services_unique_barbershop_name_ci')) {
    return new Error(duplicateServiceNameMessage(name || ''));
  }
  return error instanceof Error ? error : new Error(error.message || 'Não foi possível salvar o serviço.');
};

export type RemoveServiceResult = {
  action: 'deleted' | 'deactivated';
  serviceId: string;
};

const readLocalSettings = (): { services?: Service[] } => {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
};

const writeLocalServices = (services: Service[]) => {
  try {
    const current = readLocalSettings();
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
      ...current,
      services
    }));
  } catch {
    // Ignore local persistence failures.
  }
};

export const mapServiceFromDb = (row: DatabaseServiceRow): Service => ({
  id: row.id,
  name: row.name,
  barbershopId: row.barbershop_id || undefined,
  price: Number(row.price) || 0,
  durationMinutes: Number(row.duration_minutes) || 30,
  commissionRate: row.commission_rate == null ? undefined : Number(row.commission_rate),
  active: row.active
});

const isLocalTenantMatch = (itemBarbershopId: string | undefined, barbershopId?: string): boolean => {
  if (!barbershopId) return true;
  if (barbershopId === 'local-barbershop') return !itemBarbershopId || itemBarbershopId === barbershopId;
  return itemBarbershopId === barbershopId;
};

const listLocalServices = (barbershopId?: string, options?: ListServicesOptions): Service[] => {
  try {
    const settings = readLocalSettings();
    // Ensure local services are always of type Service
    // Filter by barbershopId if provided, otherwise return all local services
    const allLocalServices = Array.isArray(settings.services)
      ? settings.services.map((s: any) => ({
          id: s.id || s.name, // Fallback ID if not present
          name: s.name,
          barbershopId: typeof s.barbershopId === 'string' ? s.barbershopId : undefined,
          price: Number(s.price) || 0,
          durationMinutes: Number(s.durationMinutes) || 30,
          commissionRate: s.commissionRate === undefined || s.commissionRate === null || s.commissionRate === ''
            ? undefined
            : Number(s.commissionRate),
          active: s.active !== false
        }))
      : DEFAULT_SETTINGS.services.map((service) => ({ ...service, active: true })); // Fallback to default if no services in local storage

    return allLocalServices.filter((service: Service) => (
      isLocalTenantMatch(service.barbershopId, barbershopId)
      && (options?.includeInactive || service.active !== false)
    ));
  } catch {
    return DEFAULT_SETTINGS.services
      .map((service) => ({ ...service, active: true }))
      .filter((service: Service) => isLocalTenantMatch(service.barbershopId, barbershopId));
  }
};

export const listServices = async (barbershopId?: string, options?: ListServicesOptions): Promise<Service[]> => {
  if (shouldUseLocalFallback) return listLocalServices(barbershopId, options);
  assertOperationalSupabase();

  // RPC interna: o tenant vem da sessão e commission_rate só volta para
  // o dono (barbeiro recebe a taxa nula). A leitura direta da tabela não
  // pode pedir commission_rate: a coluna saiu do SELECT de authenticated
  // e pedir a coluna derruba a leitura inteira do catálogo. Antes da
  // migração que cria a RPC, a leitura direta lista sem a taxa;
  // qualquer outro erro da RPC é propagado, nunca vira lista
  // vazia apresentada como catálogo sem cadastro.
  const rpcResult = await fetchAllPages<DatabaseServiceRow>((from, to) => (
    supabase
      .rpc('get_internal_services', { p_include_inactive: options?.includeInactive === true })
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
  ));
  if (!rpcResult.error) {
    return ((rpcResult.data || []) as DatabaseServiceRow[])
      .filter((row) => !barbershopId || row.barbershop_id === barbershopId)
      .map(mapServiceFromDb);
  }
  const rpcError = rpcResult.error as { code?: string; message?: string };
  if (rpcError.code !== 'PGRST202' && rpcError.code !== '42883'
    && !(rpcError.message || '').includes('get_internal_services')) {
    throw rpcResult.error;
  }

  const { data, error } = await fetchAllPages<DatabaseServiceRow>((from, to) => {
    let query = supabase
      .from('services')
      .select('id,name,barbershop_id,price,duration_minutes,active');

    if (barbershopId) {
      query = query.eq('barbershop_id', barbershopId);
    }

    if (!options?.includeInactive) {
      query = query.eq('active', true);
    }

    return query
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);
  });

  if (error) throw error;
  return ((data || []) as DatabaseServiceRow[]).map(mapServiceFromDb);
};

export const listPublicServices = async (barbershopSlug: string, barbershopId?: string): Promise<Service[]> => {
  const scopedSlug = barbershopSlug.trim().toLowerCase();

  if (!scopedSlug) throw new Error('Barbearia não encontrada ou indisponível.');
  if (shouldUseLocalFallback) return listLocalServices(barbershopId);
  assertOperationalSupabase();

  const response = await fetch(`/api/public-booking/catalog?slug=${encodeURIComponent(scopedSlug)}`, {
    method: 'GET',
    headers: { accept: 'application/json' }
  });
  const body = await response.json().catch(() => null) as { services?: DatabasePublicServiceRow[]; code?: string } | null;

  if (!response.ok) throw new Error(body?.code || 'PUBLIC_BOOKING_UNAVAILABLE');

  return (body?.services || []).map((row) => ({
    id: row.id,
    name: row.name,
    barbershopId,
    price: Number(row.price) || 0,
    durationMinutes: Number(row.duration_minutes) || 30,
    active: true
  }));
};

export const createService = async (service: CreateServiceInput): Promise<Service> => {
  const name = service.name.trim();
  validateServiceValues(service);
  const price = service.price;
  const durationMinutes = service.durationMinutes;
  const commissionRate = service.commissionRate === null ? undefined : service.commissionRate;

  if (!name) {
    throw new Error('Informe o nome do serviço.');
  }

  if (shouldUseLocalFallback) {
    const created: Service = {
      id: service.id || generateId(),
      name,
      barbershopId: service.barbershopId,
      price,
      durationMinutes,
      commissionRate,
      active: service.active ?? true
    };
    const current = listLocalServices(undefined, { includeInactive: true });
    writeLocalServices([created, ...current.filter((item) => item.id !== created.id)]);
    return created;
  }
  assertOperationalSupabase();

  if (!service.barbershopId) {
    throw new Error('Barbearia não encontrada para criar serviço.');
  }

  if (!isUuid(service.barbershopId)) {
    throw new Error('Sua conta não possui uma barbearia válida para cadastrar serviço.');
  }

  const { data, error } = await supabase
    .from('services')
    .insert({
      name,
      barbershop_id: service.barbershopId,
      price,
      duration_minutes: durationMinutes,
      commission_rate: commissionRate ?? null,
      active: service.active ?? true
    })
    // Retorno sem commission_rate: a coluna não é lida direto da tabela
    // (só o dono, via RPC interna); pedi-la aqui recusava o cadastro.
    .select('id,name,barbershop_id,price,duration_minutes,active')
    .single();

  if (error) throw mapServiceWriteError(error, name);
  return mapServiceFromDb({
    ...(data as DatabaseServiceRow),
    commission_rate: commissionRate ?? null
  });
};

export const updateService = async (
  serviceId: string,
  patch: UpdateServiceInput,
  barbershopId?: string
): Promise<Service> => {
  if (!serviceId.trim()) {
    throw new Error('Serviço não encontrado.');
  }

  const normalizedName = typeof patch.name === 'string' ? patch.name.trim() : undefined;

  if (normalizedName !== undefined && !normalizedName) {
    throw new Error('Informe o nome do serviço.');
  }
  validateServiceValues(patch);

  if (patch.active === false) {
    const futureCount = await countFutureAppointmentsForService(serviceId, barbershopId);
    if (futureCount > 0) throw new Error(futureCatalogBlockMessage('serviço', futureCount));
  }

  const updatePayload = {
    ...(normalizedName !== undefined ? { name: normalizedName } : {}),
    ...(patch.price !== undefined ? { price: patch.price } : {}),
    ...(patch.durationMinutes !== undefined ? { duration_minutes: patch.durationMinutes } : {}),
    ...(patch.commissionRate !== undefined ? { commission_rate: patch.commissionRate } : {}),
    ...(typeof patch.active === 'boolean' ? { active: patch.active } : {})
  };

  if (shouldUseLocalFallback) {
    const current = listLocalServices(undefined, { includeInactive: true });
    const next = current.map((service) => (
      service.id === serviceId
        ? {
            ...service,
            name: normalizedName ?? service.name,
            price: patch.price !== undefined ? patch.price : service.price,
            durationMinutes: patch.durationMinutes !== undefined ? patch.durationMinutes : service.durationMinutes,
            commissionRate: patch.commissionRate !== undefined
              ? (patch.commissionRate === null ? undefined : patch.commissionRate)
              : service.commissionRate,
            active: patch.active ?? service.active ?? true
          }
        : service
    ));
    writeLocalServices(next);
    const updated = next.find((service) => service.id === serviceId);
    if (!updated) throw new Error('Serviço não encontrado.');
    return updated;
  }
  assertOperationalSupabase();

  if (barbershopId && !isUuid(barbershopId)) {
    throw new Error('Sua conta não possui uma barbearia válida para atualizar serviço.');
  }

  let query = supabase
    .from('services')
    .update(updatePayload)
    .eq('id', serviceId);

  if (barbershopId) {
    query = query.eq('barbershop_id', barbershopId);
  }

  const { data, error } = await query
    .select('id,name,barbershop_id,price,duration_minutes,active')
    .single<DatabaseServiceRow>();

  if (error) throw mapServiceWriteError(error, normalizedName);

  // commission_rate não é lida direto da tabela (só dono, via RPC):
  // relê pelo caminho interno para devolver o estado gravado.
  const refreshed = await listServices(barbershopId, { includeInactive: true })
    .then((services) => services.find((service) => service.id === serviceId))
    .catch(() => undefined);
  if (refreshed) return refreshed;
  return mapServiceFromDb({
    ...data,
    commission_rate: patch.commissionRate === undefined ? null : patch.commissionRate
  });
};

export const removeService = async (
  serviceId: string,
  barbershopId?: string
): Promise<RemoveServiceResult> => {
  if (!serviceId.trim()) {
    throw new Error('Serviço não encontrado.');
  }

  const futureCount = await countFutureAppointmentsForService(serviceId, barbershopId);
  if (futureCount > 0) throw new Error(futureCatalogBlockMessage('serviço', futureCount));

  if (shouldUseLocalFallback) {
    const appointmentsCount = await countAppointmentsForService(serviceId, barbershopId);
    const current = listLocalServices(undefined, { includeInactive: true });

    if (appointmentsCount > 0) {
      const next = current.map((service) => (
        service.id === serviceId
          ? { ...service, active: false }
          : service
      ));
      writeLocalServices(next);
      return {
        action: 'deactivated',
        serviceId
      };
    }

    writeLocalServices(current.filter((service) => service.id !== serviceId));
    return {
      action: 'deleted',
      serviceId
    };
  }
  assertOperationalSupabase();

  if (!barbershopId) {
    throw new Error('Barbearia não encontrada para remover serviço.');
  }

  if (!isUuid(barbershopId)) {
    throw new Error('Sua conta não possui uma barbearia válida para remover serviço.');
  }

  const appointmentsCount = await countAppointmentsForService(serviceId, barbershopId);

  if (appointmentsCount > 0) {
    await updateService(serviceId, { active: false }, barbershopId);
    return {
      action: 'deactivated',
      serviceId
    };
  }

  const { data: deleted, error } = await supabase!
    .from('services')
    .delete()
    .eq('id', serviceId)
    .eq('barbershop_id', barbershopId)
    .select('id');

  if (error) throw error;
  if (!deleted || deleted.length === 0) {
    throw new Error('Serviço não encontrado para exclusão. Atualize a página e tente novamente.');
  }

  return {
    action: 'deleted',
    serviceId
  };
};
