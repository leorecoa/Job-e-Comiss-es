import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), online: true, local: false, report: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() { return mocks.online; },
  get shouldUseLocalFallback() { return mocks.local; },
  supabase: {
    // As leituras de lista encadeiam ordenação e lote sobre a função;
    // as demais funções são aguardadas diretamente.
    rpc: (name: string, args?: unknown) => {
      const result = args === undefined ? mocks.rpc(name) : mocks.rpc(name, args);
      const builder: Record<string, unknown> = {
        order: () => builder,
        range: () => result,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => (
          result.then(resolve, reject)
        )
      };
      return builder;
    },
    from: mocks.from
  }
}));
vi.mock('../../utils/observability', () => ({ reportUnexpectedError: mocks.report }));
import { acceptTeamInvitation, getTeamInvitationAcceptanceErrorMessage, getTeamInvitationErrorMessage, issueTeamInvitation, listLinkedBarberIds, listPendingTeamInvitations, previewTeamInvitation, revokeTeamInvitation, unlinkBarberProfile } from '../../services/teamInvitationRepository';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const row = { invitation_id: id, token: 'a'.repeat(64), expires_at: '2030-10-01T10:00:00+00:00' };
describe('team invitation repository', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.online = true; mocks.local = false; });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('issues with only barber and normalized email; returns only validated fields', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ ...row, token_hash: 'must not escape', barbershop_id: id }], error: null });
    expect(await issueTeamInvitation(id, '  BARBER@Example.test ')).toEqual({ invitationId: id, token: row.token, expiresAt: row.expires_at });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('issue_team_invitation', { p_barber_id: id, p_recipient_email: 'barber@example.test' });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([
    null, [], [row, row], row,
    [{ ...row, token: 'a'.repeat(63) }], [{ ...row, token: 'A'.repeat(64) }],
    [{ ...row, invitation_id: 'bad' }], [{ ...row, invitation_id: null }],
    [{ ...row, expires_at: 'bad' }], [{ ...row, expires_at: '2030-02-30T10:00:00Z' }],
    [{ ...row, expires_at: '2030-10-01' }]
  ])('rejects invalid or ambiguous result %#', async (data) => {
    mocks.rpc.mockResolvedValue({ data, error: null });
    await expect(issueTeamInvitation(id, 'barber@example.test')).rejects.toThrow('Não foi possível concluir esta ação com o convite.');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it('revokes using only invitation id, accepts void', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(revokeTeamInvitation(id)).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('revoke_team_invitation', { p_invitation_id: id });
  });
  it.each([
    ['AUTH_REQUIRED', 'Entre novamente para continuar.'],
    ['TEAM_INVITATION_FORBIDDEN', 'Você não pode gerenciar convites nesta sessão.'],
    ['TEAM_INVITATION_INPUT_INVALID', 'Confira o profissional e o e-mail informado.'],
    ['TEAM_INVITATION_UNAVAILABLE', 'Não foi possível concluir esta ação com o convite.'],
    ['TEAM_INVITATION_RECIPIENT_INCOMPATIBLE', 'Este e-mail já pertence a uma conta de dono ou a um barbeiro vinculado a uma barbearia. Confira o e-mail do profissional.'],
    ['TEAM_INVITATION_RATE_LIMITED', 'Muitos convites gerados em pouco tempo. Aguarde alguns minutos e tente novamente.'],
    ['BILLING_WRITE_PAUSED', 'A assinatura está pausada. Regularize o plano em Gestão para convidar ou vincular profissionais.']
  ])('maps P0001 domain message %s without raw details', async (code, message) => {
    mocks.rpc.mockResolvedValue({ error: { code: 'P0001', message: code, details: row.token, hint: 'private SQL' } });
    for (const operation of [() => issueTeamInvitation(id, 'barber@example.test'), () => revokeTeamInvitation(id)]) {
      const error = await operation().catch((error) => error);
      expect(error).toMatchObject({ message, publicCode: code });
      expect(getTeamInvitationErrorMessage(error)).toBe(message);
      expect(getTeamInvitationAcceptanceErrorMessage(error)).toBe(
        code === 'AUTH_REQUIRED'
          ? 'Entre com o e-mail destinatário do convite para continuar.'
          : code === 'TEAM_INVITATION_UNAVAILABLE'
            ? 'Não foi possível concluir o aceite. Confira se entrou com o e-mail destinatário e tente novamente; se o link tiver expirado, peça um novo convite ao responsável pela barbearia.'
            : message
      );
      expect(error).not.toHaveProperty('details');
      expect(error).not.toHaveProperty('hint');
      expect(JSON.stringify(error)).not.toContain(row.token);
    }
  });
  it('sanitizes network rejection without retry, storage, logging or reporting', async () => {
    const storage = { setItem: vi.fn(), getItem: vi.fn() };
    vi.stubGlobal('localStorage', storage); vi.stubGlobal('sessionStorage', storage);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.rpc.mockRejectedValue(new Error(`network payload ${row.token}`));
    const error = await issueTeamInvitation(id, 'barber@example.test').catch((error) => error);
    expect(error.message).toBe('Não foi possível concluir esta ação com o convite.');
    expect(JSON.stringify(error)).not.toContain(row.token);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled(); expect(storage.getItem).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled(); expect(errorLog).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled();
    expect(getTeamInvitationErrorMessage(new Error(row.token))).not.toContain(row.token);
  });
  it('does not persist or log successful issuance', async () => {
    const storage = { setItem: vi.fn() };
    vi.stubGlobal('localStorage', storage); vi.stubGlobal('sessionStorage', storage);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.rpc.mockResolvedValue({ data: [row], error: null });
    await issueTeamInvitation(id, 'barber@example.test');
    expect(storage.setItem).not.toHaveBeenCalled(); expect(log).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled();
  });
  it.each([true, false])('fails closed without online mode (configured=%s)', async (online) => {
    mocks.online = online; mocks.local = true;
    await expect(issueTeamInvitation(id, 'barber@example.test')).rejects.toThrow('Convites disponíveis apenas no ambiente online.');
    await expect(revokeTeamInvitation(id)).rejects.toThrow('Convites disponíveis apenas no ambiente online.');
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled();
  });
  it('rejects invalid inputs before RPC', async () => {
    await expect(issueTeamInvitation('bad', 'barber@example.test')).rejects.toThrow('Confira');
    await expect(issueTeamInvitation(id, 'invalid')).rejects.toThrow('Confira');
    await expect(revokeTeamInvitation('bad')).rejects.toThrow('Confira');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('accepts void using only the unchanged token, without persistence or reporting', async () => {
    const storage = { setItem: vi.fn(), getItem: vi.fn() };
    vi.stubGlobal('localStorage', storage); vi.stubGlobal('sessionStorage', storage);
    const log = vi.spyOn(console, 'log'); const errorLog = vi.spyOn(console, 'error');
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(acceptTeamInvitation(row.token)).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('accept_team_invitation', { p_token: row.token });
    expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled(); expect(storage.getItem).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled(); expect(errorLog).not.toHaveBeenCalled();
  });
  it.each(['A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), ` ${row.token}`, `${row.token}\n`, ''])('rejects noncanonical acceptance token %#', async (token) => {
    await expect(acceptTeamInvitation(token)).rejects.toThrow();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each(['AUTH_REQUIRED', 'TEAM_INVITATION_UNAVAILABLE', 'TEAM_INVITATION_FORBIDDEN', 'unexpected'])('sanitizes acceptance %s with no retry', async (message) => {
    mocks.rpc.mockResolvedValue({ error: { message, details: row.token, hint: row.token } });
    const error = await acceptTeamInvitation(row.token).catch((failure) => failure);
    expect(error.publicCode).toBe(['AUTH_REQUIRED', 'TEAM_INVITATION_UNAVAILABLE'].includes(message) ? message : undefined);
    expect(error).not.toHaveProperty('details'); expect(error).not.toHaveProperty('hint');
    expect(error.message).not.toContain(row.token); expect(JSON.stringify(error)).not.toContain(row.token);
    expect(mocks.rpc).toHaveBeenCalledTimes(1); expect(mocks.from).not.toHaveBeenCalled();
  });
  it('sanitizes acceptance network failure and fails closed locally', async () => {
    mocks.rpc.mockRejectedValue(new Error(row.token));
    await expect(acceptTeamInvitation(row.token)).rejects.toThrow('Não foi possível concluir esta ação com o convite.');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    mocks.local = true;
    await expect(acceptTeamInvitation(row.token)).rejects.toThrow('Convites disponíveis apenas no ambiente online.');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it('lists pending invitations with only validated fields', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      invitation_id: id, barber_id: id, barber_name: 'Gabriel',
      recipient_email: 'barber@example.test', created_at: '2030-09-29T10:00:00+00:00',
      expires_at: row.expires_at, expired: false, token_hash: 'must not escape'
    }], error: null });
    expect(await listPendingTeamInvitations()).toEqual([{
      invitationId: id, barberId: id, barberName: 'Gabriel',
      recipientEmail: 'barber@example.test', createdAt: '2030-09-29T10:00:00+00:00',
      expiresAt: row.expires_at, expired: false
    }]);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('list_team_invitations');
  });
  it('rejects malformed pending invitation rows', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ invitation_id: 'bad' }], error: null });
    await expect(listPendingTeamInvitations()).rejects.toThrow('Não foi possível concluir esta ação com o convite.');
  });
  it('lists linked barbers and unlinks by barber id only', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ barber_id: id }], error: null });
    expect(await listLinkedBarberIds()).toEqual([id]);
    expect(mocks.rpc).toHaveBeenCalledWith('list_linked_barber_profiles');
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(unlinkBarberProfile(id)).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenLastCalledWith('unlink_barber_profile', { p_barber_id: id });
    await expect(unlinkBarberProfile('bad')).rejects.toThrow('Confira');
  });
  it.each([
    ['TEAM_INVITATION_EMAIL_MISMATCH', 'Este convite foi enviado para outro e-mail. Saia e entre com a conta destinatária para aceitar; se não tiver acesso a esse e-mail, peça um novo convite ao responsável pela barbearia.'],
    ['BILLING_WRITE_PAUSED', 'A assinatura está pausada. Regularize o plano em Gestão para convidar ou vincular profissionais.']
  ])('maps acceptance %s specifically', async (code, message) => {
    mocks.rpc.mockResolvedValue({ error: { message: code, details: row.token } });
    const error = await acceptTeamInvitation(row.token).catch((failure) => failure);
    expect(error).toMatchObject({ message, publicCode: code });
    expect(JSON.stringify(error)).not.toContain(row.token);
  });

  it('previews who invited with only validated fields', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      barbershop_name: 'Barbearia Norte', barber_name: 'Gabriel',
      expires_at: row.expires_at, recipient_email: 'must not escape', token_hash: 'must not escape'
    }], error: null });
    await expect(previewTeamInvitation(row.token)).resolves.toEqual({
      status: 'ok', barbershopName: 'Barbearia Norte', barberName: 'Gabriel', expiresAt: row.expires_at
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('preview_team_invitation', { p_token: row.token });
  });
  it('preview of invalid, expired or used token is generic invalid', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    await expect(previewTeamInvitation(row.token)).resolves.toEqual({ status: 'invalid' });
    await expect(previewTeamInvitation('bad')).resolves.toEqual({ status: 'invalid' });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it('preview failure degrades as unavailable without leaking details', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'function missing', details: row.token } });
    await expect(previewTeamInvitation(row.token)).resolves.toEqual({ status: 'unavailable' });
    mocks.rpc.mockRejectedValue(new Error(row.token));
    await expect(previewTeamInvitation(row.token)).resolves.toEqual({ status: 'unavailable' });
    mocks.rpc.mockResolvedValue({ data: [{ barbershop_name: '', barber_name: 'Gabriel', expires_at: row.expires_at }], error: null });
    await expect(previewTeamInvitation(row.token)).resolves.toEqual({ status: 'unavailable' });
  });
});
