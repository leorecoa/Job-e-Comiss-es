import { describe, expect, it } from 'vitest';
import {
  activeCatalogSettingsPatch,
  ownerCatalogKnownErrorMessage,
  ownerCatalogLoadFailure,
  resolveOwnerCatalogLoad
} from '../../utils/ownerCatalog';

const barber = { id: 'barber-1', name: 'Profissional', active: true };
const service = {
  id: 'service-1',
  name: 'Corte',
  price: 60,
  durationMinutes: 30,
  active: true
};

describe('carga do catálogo do dono', () => {
  it('falha dos serviços não esconde os barbeiros cadastrados', () => {
    const load = resolveOwnerCatalogLoad(
      { status: 'fulfilled', value: [barber] },
      { status: 'rejected', reason: new Error('permission denied') }
    );

    expect(load.barbers).toEqual([barber]);
    expect(load.services).toBeNull();
    expect(ownerCatalogLoadFailure(load)?.label).toBe('os serviços');
    // Só a lista que carregou entra nas configurações; a que falhou
    // preserva o cadastro já conhecido, nunca vira lista vazia.
    expect(activeCatalogSettingsPatch(load)).toEqual({ barbers: [barber] });
  });

  it('falha dos barbeiros não esconde os serviços cadastrados', () => {
    const load = resolveOwnerCatalogLoad(
      { status: 'rejected', reason: new Error('network') },
      { status: 'fulfilled', value: [service] }
    );

    expect(load.services).toEqual([service]);
    expect(load.barbers).toBeNull();
    expect(ownerCatalogLoadFailure(load)?.label).toBe('os barbeiros');
    expect(activeCatalogSettingsPatch(load)).toEqual({ services: [service] });
  });

  it('carga completa não reporta falha', () => {
    const load = resolveOwnerCatalogLoad(
      { status: 'fulfilled', value: [barber] },
      { status: 'fulfilled', value: [service] }
    );

    expect(ownerCatalogLoadFailure(load)).toBeNull();
    expect(activeCatalogSettingsPatch(load)).toEqual({
      barbers: [barber],
      services: [service]
    });
  });

  it('assinatura pausada tem mensagem clara, sem erro genérico', () => {
    const message = ownerCatalogKnownErrorMessage(
      new Error('BILLING_WRITE_PAUSED')
    );
    expect(message).toContain('assinatura da barbearia está pausada');
    expect(message).toContain('nada foi apagado');
  });

  it('desativação com agendamentos futuros tem mensagem clara', () => {
    expect(ownerCatalogKnownErrorMessage(
      new Error('CATALOG_BARBER_FUTURE_APPOINTMENTS')
    )).toContain('agendamentos futuros');
    expect(ownerCatalogKnownErrorMessage(
      new Error('CATALOG_SERVICE_FUTURE_APPOINTMENTS')
    )).toContain('agendamentos futuros');
  });

  it('erro desconhecido não ganha mensagem inventada', () => {
    expect(ownerCatalogKnownErrorMessage(new Error('outra falha'))).toBeNull();
  });
});
