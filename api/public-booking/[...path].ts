// Consolidação Hobby: um único arquivo de função para /api/public-booking/*.
// Os handlers originais vivem em arquivos _*.ts (não viram função) e
// são despachados aqui sem mudar URL, método, autenticação ou resposta.
import { GET as availabilityGET } from './_availability.js';
import { GET as barbersGET } from './_barbers.js';
import { GET as barbershopGET } from './_barbershop.js';
import { GET as catalogGET } from './_catalog.js';
import { POST as createPOST } from './_create.js';
import { GET as shareGET } from './_share.js';
import { GET as slotsGET } from './_slots.js';
import { POST as loyaltyPOST } from './_loyalty.js';
import { POST as loyaltyWalletPOST } from './_loyaltyWallet.js';
import { POST as loyaltyWalletSyncPOST } from './_loyaltyWalletSync.js';

type Handler = (request: Request) => Promise<Response>;
const routes: Record<string, Partial<Record<string, Handler>>> = {
  availability: { GET: availabilityGET },
  barbers: { GET: barbersGET },
  barbershop: { GET: barbershopGET },
  catalog: { GET: catalogGET },
  create: { POST: createPOST },
  share: { GET: shareGET },
  slots: { GET: slotsGET },
  loyalty: { POST: loyaltyPOST },
  'loyalty-wallet': { POST: loyaltyWalletPOST },
  'loyalty-wallet-sync': { POST: loyaltyWalletSyncPOST },
};

const jsonError = (status: number, code: string): Response => new Response(
  JSON.stringify({ error: code }),
  { status, headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' } }
);

const dispatch = (request: Request): Promise<Response> => {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean);
  // As reescritas /book/:slug e /selos/:token -> /api/public-booking/share
  // mantêm o caminho original na requisição; nesses casos o destino é
  // sempre a prévia de compartilhamento da barbearia.
  const name = segments[0] === 'book' || segments[0] === 'selos'
    ? 'share'
    : (segments[segments.length - 1] ?? '');
  const route = routes[name];
  if (!route) return Promise.resolve(jsonError(404, 'NOT_FOUND'));
  const handler = route[request.method];
  if (!handler) return Promise.resolve(jsonError(405, 'METHOD_NOT_ALLOWED'));
  return handler(request);
};

export const GET = dispatch;
export const POST = dispatch;
