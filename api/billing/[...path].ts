// Consolidação Hobby: um único arquivo de função para /api/billing/*.
// Os handlers originais vivem em arquivos _*.ts (não viram função) e
// são despachados aqui sem mudar URL, método, autenticação ou resposta.
import { GET as healthGET } from './_health.js';
import { GET as historyGET } from './_history.js';
import { POST as subscriptionPOST } from './_subscription.js';
import { POST as webhookPOST } from './_webhook.js';

type Handler = (request: Request) => Promise<Response>;
const routes: Record<string, Partial<Record<string, Handler>>> = {
  health: { GET: healthGET },
  history: { GET: historyGET },
  subscription: { POST: subscriptionPOST },
  webhook: { POST: webhookPOST },
};

const jsonError = (status: number, code: string): Response => new Response(
  JSON.stringify({ error: code }),
  { status, headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' } }
);

const dispatch = (request: Request): Promise<Response> => {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean);
  const name = segments[segments.length - 1] ?? '';
  const route = routes[name];
  if (!route) return Promise.resolve(jsonError(404, 'NOT_FOUND'));
  const handler = route[request.method];
  if (!handler) return Promise.resolve(jsonError(405, 'METHOD_NOT_ALLOWED'));
  return handler(request);
};

export const GET = dispatch;
export const POST = dispatch;
