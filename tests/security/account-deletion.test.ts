import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as deleteHandler } from '../../api/account/_delete';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

const json = (body: unknown, status = 200) => new Response(
  JSON.stringify(body),
  { status }
);

const routeFetch = (routes: Record<string, (init?: RequestInit) => Response>) => {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.includes(fragment)) return handler(init);
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
};

const deleteRequest = (body: unknown) => new Request(
  'https://example.test/api/account/delete',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer session-token'
    },
    body: JSON.stringify(body)
  }
);

const validBody = { confirmation: 'EXCLUIR', password: 'senha-atual' };

const sessionRoute = {
  '/auth/v1/user': () => json({ id: USER_ID, email: 'dono@example.test' })
};
const passwordRoute = {
  '/auth/v1/token': () => json({ user: { id: USER_ID } })
};
const gateRoute = {
  'account_deletion_password_gate': () => json({
    allowed: true, failures: 0, retry_after_seconds: 0
  }),
  'account_deletion_password_failed': () => json({ result: 'recorded' }),
  'account_deletion_password_succeeded': () => json({ result: 'cleared' }),
  '/rest/v1/profiles': () => json([{
    role: 'owner', barbershop_id: null
  }]),
  'billing_account_deletion_context': () => json({
    role: 'owner',
    status: 'trialing',
    asaas_subscription_id: null,
    proration_payment_id: null,
    cancel_at_period_end: false,
    provider_canceled: false
  })
};

describe('exclusão da própria conta (endpoint)', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('confirmação fraca ou id de outro usuário no corpo é recusado sem chamar ninguém', async () => {
    for (const body of [
      { confirmation: 'excluir', password: 'senha-atual' },
      { confirmation: 'EXCLUIR', password: '' },
      { ...validBody, userId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' }
    ]) {
      const response = await deleteHandler(deleteRequest(body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        code: 'ACCOUNT_DELETION_INVALID_INPUT'
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sem sessão válida é 401 e nada é apagado', async () => {
    routeFetch({ '/auth/v1/user': () => json({}, 401) });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(401);
    expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
  });

  it('senha incorreta é 403 e a função de exclusão não é chamada', async () => {
    routeFetch({
      ...sessionRoute,
      ...gateRoute,
      '/auth/v1/token': () => json({ error: 'invalid_grant' }, 400)
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      code: 'ACCOUNT_DELETION_PASSWORD_INVALID'
    });
    const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes('delete_own_account_data')))
      .toBe(false);
  });

  it('sem a migração aplicada responde 503 sem apagar nada', async () => {
    routeFetch({
      ...sessionRoute,
      ...gateRoute,
      ...passwordRoute,
      'delete_own_account_data': () => json(
        { code: 'PGRST202', message: 'function not found' },
        404
      )
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: 'ACCOUNT_DELETION_UNAVAILABLE'
    });
    const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes('/auth/v1/admin/users')))
      .toBe(false);
  });

  it('assinatura ativa bloqueia com 409 e código estável', async () => {
    routeFetch({
      ...sessionRoute,
      ...gateRoute,
      ...passwordRoute,
      'delete_own_account_data': () => json(
        { message: 'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE' },
        400
      )
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: 'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE'
    });
  });

  it('exclui só a própria conta: banco, arquivos e Auth, nessa ordem', async () => {
    const order: string[] = [];
    routeFetch({
      ...sessionRoute,
      ...gateRoute,
      '/auth/v1/token': () => {
        order.push('password');
        return json({ user: { id: USER_ID } });
      },
      'delete_own_account_data': (init) => {
        order.push('rpc');
        expect(JSON.parse(String(init?.body))).toEqual({ p_user_id: USER_ID });
        return json({
          result: 'deleted',
          role: 'owner',
          storage_prefix: SHOP_ID
        });
      },
      '/storage/v1/object/list/barbershop-branding': (init) => {
        const payload = JSON.parse(String(init?.body));
        if (payload.prefix === SHOP_ID) {
          return json([
            { name: 'logo.png', id: 'file-1' },
            { name: 'barbers', id: null }
          ]);
        }
        return json([{ name: 'foto.png', id: 'file-2' }]);
      },
      '/storage/v1/object/barbershop-branding': (init) => {
        order.push('storage');
        expect(JSON.parse(String(init?.body))).toEqual({
          prefixes: [`${SHOP_ID}/logo.png`, `${SHOP_ID}/barbers/foto.png`]
        });
        return json([]);
      },
      '/auth/v1/admin/users/': () => {
        order.push('auth');
        return json({});
      }
    });

    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(order).toEqual(['password', 'rpc', 'storage', 'auth']);
    const authUrl = vi.mocked(fetch).mock.calls
      .map(([input]) => String(input))
      .find((url) => url.includes('/auth/v1/admin/users/'));
    expect(authUrl).toContain(`/auth/v1/admin/users/${USER_ID}`);
  });

  it('falha ao excluir o Auth responde 502 para repetir e concluir', async () => {
    routeFetch({
      ...sessionRoute,
      ...gateRoute,
      ...passwordRoute,
      'delete_own_account_data': () => json({
        result: 'deleted',
        role: 'barber',
        storage_prefix: null
      }),
      '/auth/v1/admin/users/': () => json({}, 500)
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      code: 'ACCOUNT_DELETION_INCOMPLETE'
    });
  });
});

describe('migração de exclusão de conta', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20260809005500_account_deletion.sql',
      import.meta.url
    ),
    'utf8'
  );

  it('função transacional só do servidor, sem acesso do cliente', () => {
    expect(migration).toContain(
      'create or replace function public.delete_own_account_data(p_user_id uuid)'
    );
    expect(migration).toContain('security definer');
    expect(migration).toContain(
      'revoke all on function public.delete_own_account_data(uuid)'
    );
    expect(migration).toContain('from public, anon, authenticated, service_role');
    expect(migration).toContain(
      'grant execute on function public.delete_own_account_data(uuid)'
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.delete_own_account_data\(uuid\)\s+to (anon|authenticated)/
    );
  });

  it('anonimiza pessoas e retém valores financeiros sem identificação', () => {
    expect(migration).toContain("client_name = 'Cliente excluído'");
    expect(migration).toContain("barber_name = 'Profissional excluído'");
    expect(migration).toContain("name = 'Barbearia excluída'");
    expect(migration).toContain('delete from public.message_opt_outs');
    expect(migration).toContain('delete from public.team_invitations');
    expect(migration).not.toContain('delete from public.billing_charges');
    expect(migration).not.toContain('delete from public.financial_records');
    expect(migration).not.toContain('delete from public.barbershops');
  });

  it('bloqueia assinatura ativa e outro proprietário antes de apagar', () => {
    expect(migration).toContain('ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE');
    expect(migration).toContain('ACCOUNT_DELETION_OTHER_OWNER');
    expect(migration.indexOf('ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE'))
      .toBeLessThan(migration.indexOf('delete from public.appointments'));
  });

});
