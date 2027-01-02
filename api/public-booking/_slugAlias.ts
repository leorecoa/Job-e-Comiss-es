import { getServerCredentials } from './_shared.js';

/**
 * Resolve endereço anterior para a barbearia dona. Antes da migração
 * 080 a tabela de apelidos não existe: a leitura devolve null e o
 * endereço atual segue funcionando como antes, sem sucesso falso.
 */
export const resolveSlugAliasBarbershopId = async (
  slug: string
): Promise<string | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  try {
    const query = new URLSearchParams({
      select: 'barbershop_id',
      alias: `eq.${slug}`,
      limit: '1'
    });
    const response = await fetch(
      `${credentials.url}/rest/v1/barbershop_slug_aliases?${query}`,
      {
        headers: {
          apikey: credentials.key,
          authorization: `Bearer ${credentials.key}`
        },
        signal: AbortSignal.timeout(8_000)
      }
    );
    if (!response.ok) return null;
    const rows: unknown = await response.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    const row = rows[0] as Record<string, unknown>;
    return typeof row.barbershop_id === 'string' && row.barbershop_id
      ? row.barbershop_id
      : null;
  } catch {
    return null;
  }
};
