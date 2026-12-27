/**
 * Leitura completa em lotes.
 *
 * O PostgREST devolve no máximo 1000 linhas por resposta (`max_rows`),
 * mesmo quando a consulta pede mais. Sem paginação, uma lista da
 * barbearia com mais de 1000 registros é truncada em silêncio: na
 * agenda interna, ordenada do mais antigo para o mais novo, os
 * agendamentos futuros somem depois do milésimo registro.
 *
 * `fetchAllPages` pede lotes consecutivos com `range` até receber um
 * lote parcial, que marca o fim da lista. Quem chama é responsável
 * pela ordenação estável da consulta (coluna principal com desempate
 * por identificador único): sem ela, linhas podem repetir ou sumir
 * na fronteira entre lotes. Erro em qualquer lote interrompe a
 * leitura e é devolvido a quem chamou — nunca vira lista parcial
 * apresentada como completa.
 */

export const PAGINATED_READ_PAGE_SIZE = 1000;

export interface PaginatedPageResult<Row> {
  data: Row[] | null;
  error: { message: string } | null;
}

export const fetchAllPages = async <Row>(
  fetchPage: (from: number, to: number) => PromiseLike<PaginatedPageResult<Row>>,
  pageSize: number = PAGINATED_READ_PAGE_SIZE
): Promise<PaginatedPageResult<Row>> => {
  const rows: Row[] = [];
  let from = 0;

  for (;;) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) return { data: null, error };
    if (!Array.isArray(data)) {
      return { data: null, error: { message: 'Resposta de leitura fora do formato esperado.' } };
    }
    rows.push(...data);
    if (data.length < pageSize) return { data: rows, error: null };
    from += pageSize;
  }
};
