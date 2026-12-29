import { describe, expect, it, vi } from 'vitest';
import { shareOrCopyLoyaltyLink } from '../../utils/loyaltyShare';

const data = {
  title: 'Seus selos na Barbearia Exemplo',
  text: 'Olá, Cliente! Seus selos estão aqui:',
  url: 'https://exemplo.invalid/selos/token-de-teste'
};

describe('fidelidade por selos: compartilhar ou copiar link', () => {
  it('usa a folha nativa quando ela existe', async () => {
    const share = vi.fn(async () => undefined);
    await expect(shareOrCopyLoyaltyLink(data, { share })).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith(data);
  });

  it('cancelar a folha nativa não é erro nem sucesso falso', async () => {
    const abort = new Error('cancelado');
    abort.name = 'AbortError';
    const share = vi.fn(async () => { throw abort; });
    await expect(shareOrCopyLoyaltyLink(data, { share })).resolves.toBe('cancelled');
  });

  it('sem folha nativa copia o link', async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(
      shareOrCopyLoyaltyLink(data, { clipboard: { writeText } })
    ).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(data.url);
  });

  it('folha nativa falhando cai para copiar', async () => {
    const share = vi.fn(async () => { throw new Error('indisponível'); });
    const writeText = vi.fn(async () => undefined);
    await expect(
      shareOrCopyLoyaltyLink(data, { share, clipboard: { writeText } })
    ).resolves.toBe('copied');
  });

  it('sem folha e sem área de transferência falha com mensagem clara', async () => {
    await expect(shareOrCopyLoyaltyLink(data, {})).rejects.toThrow(
      'Não foi possível compartilhar nem copiar o link'
    );
  });
});
