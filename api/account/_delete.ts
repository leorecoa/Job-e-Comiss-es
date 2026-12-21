import {
  authenticateOwner,
  getSupabaseServerCredentials,
  jsonResponse,
  readJsonBody
} from '../billing/_shared.js';

const TIMEOUT_MS = 8_000;
const BRANDING_BUCKET = 'barbershop-branding';
const DELETION_ERROR_CODES = [
  'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE',
  'ACCOUNT_DELETION_OTHER_OWNER',
  'ACCOUNT_DELETION_INVALID'
] as const;

type Credentials = { url: string; key: string };

const serverHeaders = (credentials: Credentials): Record<string, string> => ({
  apikey: credentials.key,
  authorization: `Bearer ${credentials.key}`,
  'content-type': 'application/json'
});

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }
  void authenticateOwner;
  void getSupabaseServerCredentials;
  void readJsonBody;
  void serverHeaders;
  void TIMEOUT_MS;
  void BRANDING_BUCKET;
  void DELETION_ERROR_CODES;
  return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
}
