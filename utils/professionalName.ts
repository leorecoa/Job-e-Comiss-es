// O nome do profissional vindo do banco pode chegar nulo ou vazio em
// registros legados ou respostas parciais. A interface sempre exibe um
// rótulo seguro, em vez de propagar valor nulo para telas que esperam texto.
export const normalizeProfessionalName = (name: unknown): string => {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return trimmed || 'Profissional';
};
