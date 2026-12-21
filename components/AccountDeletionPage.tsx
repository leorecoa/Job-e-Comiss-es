import React from 'react';
import {
  PUBLIC_DELETION_WHATSAPP_URL,
  PublicInfoList,
  PublicInfoSection,
  PublicInfoShell
} from './PublicInfoShell';

const deletionCompleted = (): boolean => {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('concluida') === '1';
};

/**
 * Página pública de pedido de exclusão de conta, sem login: explica o
 * caminho dentro do sistema, o canal para quem não acessa a conta, o que
 * é apagado ou anonimizado, o que é retido e o prazo. É o endereço web
 * exigido pelas lojas de aplicativo ao lado da exclusão dentro do app.
 */
export const AccountDeletionPage: React.FC = () => (
  <PublicInfoShell
    eyebrow="Sua conta"
    title="Excluir conta"
    lead="Você pode excluir sua conta do Job & Comissões dentro do sistema ou pedir a exclusão por esta página, mesmo sem conseguir entrar."
    updatedAt="21 de dezembro de 2026"
  >
    {deletionCompleted() && (
      <div
        role="status"
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-base leading-relaxed"
      >
        <strong>Sua conta foi excluída.</strong> O acesso foi encerrado e os
        dados pessoais foram apagados ou anonimizados, ressalvados os
        valores financeiros retidos sem identificação. Obrigado por ter
        usado o Job & Comissões.
      </div>
    )}

    <PublicInfoSection title="Excluir dentro do sistema (mais rápido)">
      <PublicInfoList
        items={[
          'Proprietário da barbearia: entre na conta e abra Gestão → Conta → Excluir minha conta.',
          'Profissional: entre na conta e abra o fim do painel do barbeiro → Excluir minha conta.',
          'Leia os avisos, digite EXCLUIR e confirme com a senha atual. A exclusão é concluída na confirmação.'
        ]}
      />
      <p>
        Se a exclusão pelo sistema estiver temporariamente indisponível, a
        tela avisa e nada é apagado pela metade: use o pedido abaixo.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Pedir a exclusão sem entrar na conta">
      <p>
        Se você perdeu o acesso, trocou de e-mail ou prefere pedir por fora,
        chame no{' '}
        <a
          href={PUBLIC_DELETION_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-auth-link"
        >
          WhatsApp comercial publicado
        </a>{' '}
        informando o e-mail de acesso da conta. Podemos pedir uma
        confirmação de identidade antes de excluir, para ninguém apagar a
        conta de outra pessoa. Nunca pedimos sua senha nesse canal.
      </p>
      <p>
        Pedidos por esse canal são atendidos em até <strong>15 dias</strong>,
        com confirmação de conclusão pelo mesmo canal.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="O que é apagado ou anonimizado">
      <PublicInfoList
        items={[
          'Sua conta de acesso, nome, e-mail e foto.',
          'Se você é proprietário: nome, telefones, endereço e imagens da barbearia, link público de agendamento, agendamentos futuros, convites, mensagens e dados dos clientes, apagados ou anonimizados. As contas dos profissionais não são apagadas, mas eles perdem o vínculo com a barbearia.',
          'Se você é profissional: vínculo com a barbearia, jornada, folgas e seu nome nos atendimentos, vales e pagamentos já registrados.',
          'Observações e textos livres ligados a você, como notas de agendamento e descrições de vales.'
        ]}
      />
    </PublicInfoSection>

    <PublicInfoSection title="O que é mantido, sem identificação">
      <p>
        Valores de atendimentos, comissões, vales, pagamentos de comissão e
        cobranças da assinatura são mantidos sem nome, telefone ou qualquer
        identificação, pelo prazo exigido por obrigações fiscais e
        trabalhistas. Depois desse prazo, esses registros também são
        eliminados ou anonimizados de forma definitiva.
      </p>
      <p>
        Se a barbearia tiver uma assinatura ativa, ela precisa ser cancelada
        antes da exclusão, em Gestão → Plano, para não gerar cobrança nova.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Antes de excluir">
      <PublicInfoList
        items={[
          'Avise clientes com agendamento futuro: os horários futuros são apagados e o link público deixa de funcionar.',
          'Exporte o que precisar guardar, como relatórios de comissões, porque não há como recuperar os dados depois.',
          'A exclusão é definitiva e não pode ser desfeita.'
        ]}
      />
      <p>
        Para entender o tratamento de dados antes da exclusão, leia a{' '}
        <a href="/privacidade" className="ui-auth-link">
          política de privacidade
        </a>
        .
      </p>
    </PublicInfoSection>
  </PublicInfoShell>
);
