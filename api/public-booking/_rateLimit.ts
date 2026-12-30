// Limite de taxa simples por origem para as rotas públicas de selos.
//
// Enumerar cartão é inviável (token aleatório, só resumo no banco), mas
// sem limite dá para martelar consulta e assinatura gerando custo. O
// balde em memória por instância é a menor barreira que prova: freia
// abuso repetido sem serviço externo nem custo, e cliente legítimo
// (poucas aberturas por minuto) nunca encosta no teto.
const buckets = new Map<string, { count: number; resetAt: number }>();

export const clientRateKey = (request: Request, route: string): string => {
  const forwarded = request.headers.get('x-forwarded-for') ?? '';
  const ip = forwarded.split(',')[0]?.trim() || 'sem-origem';
  return `${route}:${ip}`;
};

export const checkRateLimit = (
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): boolean => {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
};

/** Só para teste: limpa os baldes entre cenários. */
export const resetRateLimits = (): void => buckets.clear();
