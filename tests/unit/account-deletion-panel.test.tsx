import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AccountDeletionPanel,
  accountDeletionWarnings
} from '../../components/AccountDeletionPanel';
import {
  accountDeletionErrorMessage,
  canSubmitAccountDeletion
} from '../../services/accountDeletionRepository';

describe('painel de exclusão da própria conta', () => {
  it('começa recolhido, com caminho para privacidade e página pública', () => {
    const html = renderToStaticMarkup(<AccountDeletionPanel role="owner" />);
    expect(html).toContain('Excluir minha conta');
    expect(html).toContain('Quero excluir minha conta');
    expect(html).toContain('href="/privacidade"');
    expect(html).toContain('href="/excluir-conta"');
    expect(html).not.toContain('Digite EXCLUIR para confirmar');
  });

  it('avisos do proprietário cobrem equipe, agendamentos futuros e retenção', () => {
    const warnings = accountDeletionWarnings('owner').join(' ');
    expect(warnings).toContain('contas dos profissionais não são apagadas');
    expect(warnings).toContain('Agendamentos futuros são apagados');
    expect(warnings).toContain('obrigações fiscais e trabalhistas');
    expect(warnings).toContain('assinatura ativa');
    expect(warnings).toContain('programa de selos é encerrado');
    expect(warnings).toContain('Google Wallet são inativados');
    expect(warnings).toContain('Não há como desfazer');
  });

  it('avisos do profissional preservam dados da barbearia sem o nome dele', () => {
    const warnings = accountDeletionWarnings('barber').join(' ');
    expect(warnings).toContain('Sua conta');
    expect(warnings).toContain('permanecem com a barbearia');
    expect(warnings).toContain('Não há como desfazer');
  });

  it('falha da carteira avisa claro que nada foi apagado', () => {
    expect(accountDeletionErrorMessage(
      'ACCOUNT_DELETION_WALLET_INACTIVATION_FAILED'
    )).toContain('nada foi apagado');
  });

  it('botão só libera com EXCLUIR exato e senha preenchida', () => {
    expect(canSubmitAccountDeletion('EXCLUIR', 'senha')).toBe(true);
    expect(canSubmitAccountDeletion('excluir', 'senha')).toBe(false);
    expect(canSubmitAccountDeletion('EXCLUIR ', 'senha')).toBe(false);
    expect(canSubmitAccountDeletion('EXCLUIR', '')).toBe(false);
    expect(canSubmitAccountDeletion('', '')).toBe(false);
  });
});
