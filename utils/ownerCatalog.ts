import type { BarberOption, Service } from '../types';

/**
 * Resultado da carga do catálogo do dono (barbeiros e serviços).
 *
 * As duas listas são independentes: a falha de uma nunca apaga nem
 * esconde a outra na Gestão. Cadastro existente não some da tela por
 * erro de leitura da lista vizinha — a lista que carregou é exibida e
 * o erro nomeia a que falhou, para ninguém recadastrar o que já existe.
 */
export interface OwnerCatalogLoad {
  barbers: BarberOption[] | null;
  services: Service[] | null;
  barbersError: unknown;
  servicesError: unknown;
}

export const resolveOwnerCatalogLoad = (
  barbersResult: PromiseSettledResult<BarberOption[]>,
  servicesResult: PromiseSettledResult<Service[]>
): OwnerCatalogLoad => ({
  barbers: barbersResult.status === 'fulfilled' ? barbersResult.value : null,
  services: servicesResult.status === 'fulfilled' ? servicesResult.value : null,
  barbersError: barbersResult.status === 'rejected' ? barbersResult.reason : null,
  servicesError: servicesResult.status === 'rejected' ? servicesResult.reason : null
});

/**
 * Mensagem clara para recusas conhecidas do banco no catálogo.
 * Retorna null quando o erro não é um código conhecido e quem chama
 * deve usar a mensagem operacional padrão.
 */
export const ownerCatalogKnownErrorMessage = (error: unknown): string | null => {
  const rawMessage = (error as { message?: string })?.message || '';
  if (rawMessage.includes('BILLING_BARBER_LIMIT_EXCEEDED')) {
    return 'Sua equipe atingiu o limite de barbeiros ativos do plano. Troque para o plano Equipe na tela de planos para cadastrar mais um.';
  }
  if (rawMessage.includes('BILLING_WRITE_PAUSED')) {
    return 'A assinatura da barbearia está pausada, então cadastros e alterações estão temporariamente bloqueados. Regularize o plano na tela de planos para voltar a alterar o catálogo; nada foi apagado.';
  }
  if (rawMessage.includes('CATALOG_BARBER_FUTURE_APPOINTMENTS')) {
    return 'Este barbeiro tem agendamentos futuros e não pode ser desativado agora. Cancele ou remarque os horários futuros antes de desativar.';
  }
  if (rawMessage.includes('CATALOG_SERVICE_FUTURE_APPOINTMENTS')) {
    return 'Este serviço tem agendamentos futuros e não pode ser desativado agora. Cancele ou remarque os horários futuros antes de desativar.';
  }
  return null;
};

/** Lista que falhou na carga, com o nome exibido no erro da Gestão. */
export const ownerCatalogLoadFailure = (
  load: OwnerCatalogLoad
): { error: unknown; label: string } | null => (
  load.barbersError
    ? { error: load.barbersError, label: 'os barbeiros' }
    : load.servicesError
      ? { error: load.servicesError, label: 'os serviços' }
      : null
);

/**
 * Catálogo ativo para as configurações, só das listas que carregaram:
 * a lista que falhou preserva o que já estava nas configurações.
 */
export const activeCatalogSettingsPatch = (load: OwnerCatalogLoad) => ({
  ...(load.barbers
    ? { barbers: load.barbers.filter((barber) => barber.active !== false) }
    : {}),
  ...(load.services
    ? { services: load.services.filter((service) => service.active !== false) }
    : {})
});
