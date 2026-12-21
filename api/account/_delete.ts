import {
  authenticateOwner,
  getSupabaseServerCredentials,
  jsonResponse,
  readJsonBody
} from '../billing/_shared.js';

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }
  void authenticateOwner;
  void getSupabaseServerCredentials;
  void readJsonBody;
  return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
}
