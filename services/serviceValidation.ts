import { duplicateServiceNameMessage, SERVICE_DURATION_MAX_MINUTES, SERVICE_DURATION_MIN_MINUTES } from '../utils/catalogValidation';

/**
 * Validação de valores e tradução de erro de escrita de serviço.
 * Extraído de serviceRepository sem mudança de comportamento.
 */

export const validateServiceValues = (input: {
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

export const mapServiceWriteError = (error: { code?: string; message?: string }, name?: string): Error => {
  const details = `${error.code || ''} ${error.message || ''}`;
  if (details.includes('23505') || details.includes('services_unique_barbershop_name_ci')) {
    return new Error(duplicateServiceNameMessage(name || ''));
  }
  return error instanceof Error ? error : new Error(error.message || 'Não foi possível salvar o serviço.');
};
