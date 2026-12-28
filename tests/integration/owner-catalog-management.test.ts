import { beforeEach, describe, expect, it, vi } from 'vitest';

const supabaseMock = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn()
}));

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  isProductionWithoutSupabase: false,
  shouldUseLocalFallback: false,
  assertOperationalSupabase: vi.fn(),
  supabase: {
    from: supabaseMock.from,
    // A leitura interna encadeia ordenação e lote sobre a função.
    rpc: (name: string, args?: unknown) => {
      const result = args === undefined ? supabaseMock.rpc(name) : supabaseMock.rpc(name, args);
      const builder: Record<string, unknown> = {
        order: () => builder,
        range: () => result,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => (
          result.then(resolve, reject)
        )
      };
      return builder;
    }
  }
}));

import { DEFAULT_SETTINGS } from '../../types';
import { getPublicBookingScopedSettings } from '../../components/PublicBookingPage';
import { getOwnerCatalogPublicSnapshot } from '../../components/OwnerCatalogManager';
import { createBarber, listBarbers, removeBarber, updateBarber } from '../../services/barberRepository';
import { createService, listServices, removeService, updateService } from '../../services/serviceRepository';
import { resolveOwnerScopedBarbershopId } from '../../utils';

const OWNER_BARBERSHOP_UUID = '0aaf2f1b-6e5d-4a4a-a90d-fd2008d397ce';
const OTHER_BARBERSHOP_UUID = 'd5129497-1ec8-43f0-8c56-5f0789557f33';
const BARBER_UUID = '49591f96-fcff-4cc1-b0bf-17d2932251c6';
const INACTIVE_BARBER_UUID = 'aeb04ac0-c638-4022-a66d-272be42e9372';
const OTHER_BARBER_UUID = '8829efdb-857c-4a3f-9c10-b03e5f3cf6b3';
const SERVICE_UUID = '4cbf9f97-598a-4574-8c72-95c94ec0aba5';
const OTHER_SERVICE_UUID = 'b771bb68-323c-4860-9d28-97ba8a1b7968';
const INVALID_LOCAL_ID = '57hs3s9tt';

describe('owner catalog management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });
  });

  it('owner sees only barbers from the current barbershop', async () => {
    const query: Record<string, ReturnType<typeof vi.fn>> = {
      eq: vi.fn(),
      order: vi.fn(),
      range: vi.fn(),
      returns: vi.fn().mockResolvedValue({
        data: [
          { id: BARBER_UUID, name: 'Leo', barbershop_id: OWNER_BARBERSHOP_UUID, active: true },
          { id: INACTIVE_BARBER_UUID, name: 'Leo Inativo', barbershop_id: OWNER_BARBERSHOP_UUID, active: false }
        ],
        error: null
      })
    };
    query.eq.mockReturnValue(query);
    query.order.mockReturnValue(query);
    query.range.mockReturnValue(query);

    const select = vi.fn().mockReturnValue(query);
    supabaseMock.from.mockImplementation((table: string) => {
      if (table !== 'barbers') throw new Error(`Unexpected table ${table}`);
      return { select };
    });

    const barbers = await listBarbers(OWNER_BARBERSHOP_UUID, { includeInactive: true });

    expect(select).toHaveBeenCalledWith('id,name,barbershop_id,active,photo_path');
    expect(query.eq).toHaveBeenCalledTimes(1);
    expect(query.eq).toHaveBeenCalledWith('barbershop_id', OWNER_BARBERSHOP_UUID);
    expect(barbers).toEqual([
      { id: BARBER_UUID, name: 'Leo', barbershopId: OWNER_BARBERSHOP_UUID, active: true },
      { id: INACTIVE_BARBER_UUID, name: 'Leo Inativo', barbershopId: OWNER_BARBERSHOP_UUID, active: false }
    ]);
  });

  it('owner creates a barber with the correct barbershop_id', async () => {
    const insert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockReturnValue({
          returns: vi.fn().mockResolvedValue({
            data: { id: BARBER_UUID, name: 'Leo', barbershop_id: OWNER_BARBERSHOP_UUID, active: true },
            error: null
          })
        })
      })
    });

    supabaseMock.from.mockImplementation((table: string) => {
      if (table !== 'barbers') throw new Error(`Unexpected table ${table}`);
      return { insert };
    });

    const barber = await createBarber({ name: 'Leo', barbershopId: OWNER_BARBERSHOP_UUID });

    expect(insert).toHaveBeenCalledWith({
      name: 'Leo',
      barbershop_id: OWNER_BARBERSHOP_UUID,
      active: true
    });
    expect(barber.barbershopId).toBe(OWNER_BARBERSHOP_UUID);
  });

  it('owner deactivates a barber without deleting history', async () => {
    const single = vi.fn().mockResolvedValue({
      data: { id: BARBER_UUID, name: 'Leo', barbershop_id: OWNER_BARBERSHOP_UUID, active: false },
      error: null
    });
    const query = {
      eq: vi.fn(),
      select: vi.fn().mockReturnValue({
        single
      })
    };
    query.eq.mockReturnValue(query);
    const update = vi.fn().mockReturnValue(query);

    supabaseMock.from.mockImplementation((table: string) => {
      if (table !== 'barbers') throw new Error(`Unexpected table ${table}`);
      return { update };
    });

    const barber = await updateBarber(BARBER_UUID, { active: false }, OWNER_BARBERSHOP_UUID);

    expect(update).toHaveBeenCalledWith({ active: false });
    expect(query.eq).toHaveBeenNthCalledWith(1, 'id', BARBER_UUID);
    expect(query.eq).toHaveBeenNthCalledWith(2, 'barbershop_id', OWNER_BARBERSHOP_UUID);
    expect(barber.active).toBe(false);
  });

  it('owner sees only services from the current barbershop', async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: [
        {
          id: SERVICE_UUID,
          name: 'Corte Leo',
          barbershop_id: OWNER_BARBERSHOP_UUID,
          price: 70,
          duration_minutes: 45,
          commission_rate: 40,
          active: true
        },
        {
          id: OTHER_SERVICE_UUID,
          name: 'Corte Outra Loja',
          barbershop_id: OTHER_BARBERSHOP_UUID,
          price: 50,
          duration_minutes: 30,
          commission_rate: 35,
          active: true
        }
      ],
      error: null
    });

    const services = await listServices(OWNER_BARBERSHOP_UUID, { includeInactive: true });

    // Leitura interna pela RPC da sessão; a tabela não é lida direto
    // (commission_rate saiu do SELECT de authenticated).
    expect(supabaseMock.rpc).toHaveBeenCalledWith('get_internal_services', { p_include_inactive: true });
    expect(supabaseMock.from).not.toHaveBeenCalledWith('services');
    expect(services).toEqual([
      {
        id: SERVICE_UUID,
        name: 'Corte Leo',
        barbershopId: OWNER_BARBERSHOP_UUID,
        price: 70,
        durationMinutes: 45,
        commissionRate: 40,
        active: true
      }
    ]);
  });

  it('service read failure is propagated and never becomes an empty catalog', async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied for table services' }
    });

    await expect(listServices(OWNER_BARBERSHOP_UUID, { includeInactive: true }))
      .rejects.toMatchObject({ code: '42501' });
  });

  it('owner creates a service with the correct barbershop_id', async () => {
    const select = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({
        data: {
          id: SERVICE_UUID,
          name: 'Corte Leo',
          barbershop_id: OWNER_BARBERSHOP_UUID,
          price: 70,
          duration_minutes: 45,
          active: true
        },
        error: null
      })
    });
    const insert = vi.fn().mockReturnValue({ select });

    supabaseMock.from.mockImplementation((table: string) => {
      if (table !== 'services') throw new Error(`Unexpected table ${table}`);
      return { insert };
    });

    const service = await createService({
      name: 'Corte Leo',
      price: 70,
      durationMinutes: 45,
      commissionRate: 40,
      barbershopId: OWNER_BARBERSHOP_UUID
    });

    expect(insert).toHaveBeenCalledWith({
      name: 'Corte Leo',
      barbershop_id: OWNER_BARBERSHOP_UUID,
      price: 70,
      duration_minutes: 45,
      commission_rate: 40,
      active: true
    });
    expect(select).toHaveBeenCalledWith('id,name,barbershop_id,price,duration_minutes,active');
    expect(service.barbershopId).toBe(OWNER_BARBERSHOP_UUID);
    expect(service.commissionRate).toBe(40);
  });

  it('owner edits a service without leaking to another barbershop', async () => {
    const single = vi.fn().mockResolvedValue({
      data: {
        id: SERVICE_UUID,
        name: 'Corte Premium',
        barbershop_id: OWNER_BARBERSHOP_UUID,
        price: 80,
        duration_minutes: 50,
        active: true
      },
      error: null
    });
    const select = vi.fn().mockReturnValue({ single });
    const query = { eq: vi.fn(), select };
    query.eq.mockReturnValue(query);
    const update = vi.fn().mockReturnValue(query);
    supabaseMock.rpc.mockResolvedValue({
      data: [{
        id: SERVICE_UUID,
        name: 'Corte Premium',
        barbershop_id: OWNER_BARBERSHOP_UUID,
        price: 80,
        duration_minutes: 50,
        commission_rate: 45,
        active: true
      }],
      error: null
    });

    supabaseMock.from.mockImplementation((table: string) => {
      if (table !== 'services') throw new Error(`Unexpected table ${table}`);
      return { update };
    });

    const service = await updateService(SERVICE_UUID, {
      name: 'Corte Premium',
      price: 80,
      durationMinutes: 50,
      commissionRate: 45
    }, OWNER_BARBERSHOP_UUID);

    expect(update).toHaveBeenCalledWith({
      name: 'Corte Premium',
      price: 80,
      duration_minutes: 50,
      commission_rate: 45
    });
    expect(query.eq).toHaveBeenNthCalledWith(1, 'id', SERVICE_UUID);
    expect(query.eq).toHaveBeenNthCalledWith(2, 'barbershop_id', OWNER_BARBERSHOP_UUID);
    expect(select).toHaveBeenCalledWith('id,name,barbershop_id,price,duration_minutes,active');
    expect(service).toMatchObject({
      id: SERVICE_UUID,
      name: 'Corte Premium',
      price: 80,
      durationMinutes: 50,
      commissionRate: 45
    });
  });

  it('owner removes a service from the current barbershop without leaking to another tenant', async () => {
    const appointmentsCountQuery = {
      eq: vi.fn(),
      count: 0,
      error: null
    };
    appointmentsCountQuery.eq.mockReturnValue(appointmentsCountQuery);
    const deleteQuery = {
      eq: vi.fn(),
      select: vi.fn().mockResolvedValue({ data: [{ id: SERVICE_UUID }], error: null })
    };
    deleteQuery.eq.mockReturnValue(deleteQuery);

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'appointments') {
        return {
          select: vi.fn().mockReturnValue(appointmentsCountQuery)
        };
      }

      if (table === 'services') {
        return {
          delete: vi.fn().mockReturnValue(deleteQuery)
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    const result = await removeService(SERVICE_UUID, OWNER_BARBERSHOP_UUID);

    expect(result).toEqual({
      action: 'deleted',
      serviceId: SERVICE_UUID
    });
    expect(deleteQuery.eq).toHaveBeenNthCalledWith(1, 'id', SERVICE_UUID);
    expect(deleteQuery.eq).toHaveBeenNthCalledWith(2, 'barbershop_id', OWNER_BARBERSHOP_UUID);
  });

  it('service with history is not deleted physically and is only deactivated', async () => {
    supabaseMock.rpc.mockImplementation(async (name: string) => (
      name === 'get_internal_services'
        ? {
            data: [{
              id: SERVICE_UUID,
              name: 'Corte Leo',
              barbershop_id: OWNER_BARBERSHOP_UUID,
              price: 70,
              duration_minutes: 45,
              commission_rate: 40,
              active: false
            }],
            error: null
          }
        : {
            data: [{ viewer_role: 'barber', service_id: SERVICE_UUID, barbershop_id: OWNER_BARBERSHOP_UUID }],
            error: null
          }
    ));
    const appointmentsCountQuery = {
      eq: vi.fn(),
      count: 2,
      error: null
    };
    appointmentsCountQuery.eq.mockReturnValue(appointmentsCountQuery);
    const single = vi.fn().mockResolvedValue({
      data: {
        id: SERVICE_UUID,
        name: 'Corte Leo',
        barbershop_id: OWNER_BARBERSHOP_UUID,
        price: 70,
        duration_minutes: 45,
        active: false
      },
      error: null
    });
    const updateQuery = {
      eq: vi.fn(),
      select: vi.fn().mockReturnValue({ single })
    };
    updateQuery.eq.mockReturnValue(updateQuery);
    const deleteSpy = vi.fn();

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'appointments') {
        return {
          select: vi.fn().mockReturnValue(appointmentsCountQuery)
        };
      }

      if (table === 'services') {
        return {
          update: vi.fn().mockReturnValue(updateQuery),
          delete: deleteSpy
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    const result = await removeService(SERVICE_UUID, OWNER_BARBERSHOP_UUID);

    expect(result).toEqual({
      action: 'deactivated',
      serviceId: SERVICE_UUID
    });
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('owner removes a barber only inside the current barbershop', async () => {
    const appointmentsCountQuery = {
      eq: vi.fn(),
      count: 0,
      error: null
    };
    appointmentsCountQuery.eq.mockReturnValue(appointmentsCountQuery);
    const deleteQuery = {
      eq: vi.fn(),
      select: vi.fn().mockResolvedValue({ data: [{ id: BARBER_UUID }], error: null })
    };
    deleteQuery.eq.mockReturnValue(deleteQuery);

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'appointments') {
        return {
          select: vi.fn().mockReturnValue(appointmentsCountQuery)
        };
      }

      if (table === 'barbers') {
        return {
          delete: vi.fn().mockReturnValue(deleteQuery)
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    const result = await removeBarber(BARBER_UUID, OWNER_BARBERSHOP_UUID);

    expect(result).toEqual({
      action: 'deleted',
      barberId: BARBER_UUID
    });
    expect(deleteQuery.eq).toHaveBeenNthCalledWith(1, 'id', BARBER_UUID);
    expect(deleteQuery.eq).toHaveBeenNthCalledWith(2, 'barbershop_id', OWNER_BARBERSHOP_UUID);
  });

  it('barber with history is not deleted physically and is only deactivated', async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: [{ viewer_role: 'barber', barber_id: BARBER_UUID, barbershop_id: OWNER_BARBERSHOP_UUID }],
      error: null
    });
    const appointmentsCountQuery = {
      eq: vi.fn(),
      count: 1,
      error: null
    };
    appointmentsCountQuery.eq.mockReturnValue(appointmentsCountQuery);
    const single = vi.fn().mockResolvedValue({
      data: { id: BARBER_UUID, name: 'Leo', barbershop_id: OWNER_BARBERSHOP_UUID, active: false },
      error: null
    });
    const updateQuery = {
      eq: vi.fn(),
      select: vi.fn().mockReturnValue({ single })
    };
    updateQuery.eq.mockReturnValue(updateQuery);
    const deleteSpy = vi.fn();

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'appointments') {
        return {
          select: vi.fn().mockReturnValue(appointmentsCountQuery)
        };
      }

      if (table === 'barbers') {
        return {
          update: vi.fn().mockReturnValue(updateQuery),
          delete: deleteSpy
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    const result = await removeBarber(BARBER_UUID, OWNER_BARBERSHOP_UUID);

    expect(result).toEqual({
      action: 'deactivated',
      barberId: BARBER_UUID
    });
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('does not send a local fallback id to Supabase when creating a service', async () => {
    await expect(createService({
      name: 'Corte Leo',
      price: 70,
      durationMinutes: 45,
      commissionRate: 40,
      barbershopId: INVALID_LOCAL_ID
    })).rejects.toThrow('Sua conta não possui uma barbearia válida para cadastrar serviço.');

    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('does not send a local fallback id to Supabase when creating a barber', async () => {
    await expect(createBarber({
      name: 'Leo',
      barbershopId: INVALID_LOCAL_ID
    })).rejects.toThrow('Sua conta não possui uma barbearia válida para cadastrar barbeiro.');

    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('does not update a service when the owner barbershop id is not a valid UUID', async () => {
    await expect(updateService(SERVICE_UUID, {
      name: 'Corte Premium'
    }, INVALID_LOCAL_ID)).rejects.toThrow('Sua conta não possui uma barbearia válida para atualizar serviço.');

    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('does not update a barber when the owner barbershop id is not a valid UUID', async () => {
    await expect(updateBarber(BARBER_UUID, {
      name: 'Leo Premium'
    }, INVALID_LOCAL_ID)).rejects.toThrow('Sua conta não possui uma barbearia válida para atualizar barbeiro.');

    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('does not remove a service when the owner barbershop id is not a valid UUID', async () => {
    await expect(removeService(SERVICE_UUID, INVALID_LOCAL_ID)).rejects.toThrow(
      'Sua conta não possui uma barbearia válida para remover serviço.'
    );

    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('does not remove a barber when the owner barbershop id is not a valid UUID', async () => {
    await expect(removeBarber(BARBER_UUID, INVALID_LOCAL_ID)).rejects.toThrow(
      'Sua conta não possui uma barbearia válida para remover barbeiro.'
    );

    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('resolves the real authenticated UUID for owner catalog actions', () => {
    expect(resolveOwnerScopedBarbershopId({
      authBarbershopId: OWNER_BARBERSHOP_UUID,
      fallbackBarbershopId: INVALID_LOCAL_ID,
      supabaseConfigured: true
    })).toBe(OWNER_BARBERSHOP_UUID);
  });

  it('blocks owner catalog actions when the authenticated profile has no valid UUID', () => {
    expect(resolveOwnerScopedBarbershopId({
      authBarbershopId: INVALID_LOCAL_ID,
      fallbackBarbershopId: 'local-barbershop',
      supabaseConfigured: true
    })).toBeUndefined();
  });

  it('public booking for a new barbershop shows the catalog after owner registration', () => {
    const snapshot = getOwnerCatalogPublicSnapshot(
      [
        { id: BARBER_UUID, name: 'Leo', barbershopId: OWNER_BARBERSHOP_UUID, active: true },
        { id: OTHER_BARBER_UUID, name: 'Gestão Máxima Barber', barbershopId: OTHER_BARBERSHOP_UUID, active: true }
      ],
      [
        { id: SERVICE_UUID, name: 'Corte Leo', price: 70, durationMinutes: 45, commissionRate: 40, barbershopId: OWNER_BARBERSHOP_UUID, active: true },
        { id: OTHER_SERVICE_UUID, name: 'Corte GM', price: 50, durationMinutes: 30, commissionRate: 35, barbershopId: OTHER_BARBERSHOP_UUID, active: true }
      ]
    );

    const scoped = getPublicBookingScopedSettings({
      ...DEFAULT_SETTINGS,
      barbers: snapshot.barbers,
      services: snapshot.services
    }, {
      id: OWNER_BARBERSHOP_UUID,
      name: 'Leo do Leo',
      slug: 'leo-do-leo',
      active: true
    });

    expect(scoped.barbers).toEqual([
      { id: BARBER_UUID, name: 'Leo', barbershopId: OWNER_BARBERSHOP_UUID, active: true }
    ]);
    expect(scoped.services).toEqual([
      { id: SERVICE_UUID, name: 'Corte Leo', price: 70, durationMinutes: 45, commissionRate: 40, barbershopId: OWNER_BARBERSHOP_UUID, active: true }
    ]);
  });

  it('does not leak catalog between Gestão Máxima and leo-do-leo', () => {
    const snapshot = getOwnerCatalogPublicSnapshot(
      [
        { id: BARBER_UUID, name: 'Leo', barbershopId: OWNER_BARBERSHOP_UUID, active: true },
        { id: OTHER_BARBER_UUID, name: 'Gestão Máxima Barber', barbershopId: OTHER_BARBERSHOP_UUID, active: true }
      ],
      [
        { id: SERVICE_UUID, name: 'Corte Leo', price: 70, durationMinutes: 45, commissionRate: 40, barbershopId: OWNER_BARBERSHOP_UUID, active: true },
        { id: OTHER_SERVICE_UUID, name: 'Corte GM', price: 50, durationMinutes: 30, commissionRate: 35, barbershopId: OTHER_BARBERSHOP_UUID, active: true }
      ]
    );

    const gestaoMaxima = getPublicBookingScopedSettings({
      ...DEFAULT_SETTINGS,
      barbers: snapshot.barbers,
      services: snapshot.services
    }, {
      id: OTHER_BARBERSHOP_UUID,
      name: 'Gestão Máxima',
      slug: 'gestao-maxima',
      active: true
    });

    const leoDoLeo = getPublicBookingScopedSettings({
      ...DEFAULT_SETTINGS,
      barbers: snapshot.barbers,
      services: snapshot.services
    }, {
      id: OWNER_BARBERSHOP_UUID,
      name: 'Leo do Leo',
      slug: 'leo-do-leo',
      active: true
    });

    expect(gestaoMaxima.barbers.map((barber) => barber.id)).toEqual([OTHER_BARBER_UUID]);
    expect(leoDoLeo.barbers.map((barber) => barber.id)).toEqual([BARBER_UUID]);
    expect(gestaoMaxima.services.map((service) => service.id)).toEqual([OTHER_SERVICE_UUID]);
    expect(leoDoLeo.services.map((service) => service.id)).toEqual([SERVICE_UUID]);
  });

  it('removed or deactivated services do not appear in the public booking snapshot', () => {
    const snapshot = getOwnerCatalogPublicSnapshot(
      [{ id: BARBER_UUID, name: 'Leo', barbershopId: OWNER_BARBERSHOP_UUID, active: true }],
      [
        { id: SERVICE_UUID, name: 'Corte Leo', price: 70, durationMinutes: 45, commissionRate: 40, barbershopId: OWNER_BARBERSHOP_UUID, active: false },
        { id: OTHER_SERVICE_UUID, name: 'Barba Leo', price: 40, durationMinutes: 30, commissionRate: 30, barbershopId: OWNER_BARBERSHOP_UUID, active: true }
      ]
    );

    expect(snapshot.services.map((service) => service.id)).toEqual([OTHER_SERVICE_UUID]);
  });
});
