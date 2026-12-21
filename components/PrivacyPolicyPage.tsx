import React from 'react';
import {
  PUBLIC_CONTACT_WHATSAPP_URL,
  PublicInfoList,
  PublicInfoSection,
  PublicInfoShell
} from './PublicInfoShell';

/**
 * Política de privacidade pública, coerente com a coleta real do
 * sistema: conta, barbearia, clientes e agendamentos, comissões e
 * vales, cobrança via Asaas (hoje em ambiente de teste), Turnstile,
 * Sentry sanitizado, Resend, Supabase e Vercel como operadores.
 */
export const PrivacyPolicyPage: React.FC = () => (
  <PublicInfoShell
    eyebrow="Privacidade"
    title="Política de privacidade"
    lead="Como o Job & Comissões trata dados pessoais de proprietários, profissionais e clientes das barbearias, em linguagem direta e sem promessa que o sistema não cumpre."
    updatedAt="21 de dezembro de 2026"
  >
    <PublicInfoSection title="Quem trata seus dados">
      <p>
        O Job & Comissões é o sistema de gestão usado pela barbearia para
        agenda, agendamento online, equipe, serviços e comissões. Para os
        dados da sua conta de acesso, a plataforma é a controladora. Para os
        dados dos clientes cadastrados ou que agendam pelo link público, a
        barbearia é a controladora e a plataforma trata os dados a pedido
        dela, para operar o serviço.
      </p>
      <p>
        O canal de contato publicado é o{' '}
        <a
          href={PUBLIC_CONTACT_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-auth-link"
        >
          WhatsApp comercial
        </a>
        . Os e-mails automáticos do sistema saem de um endereço apenas de
        envio e não recebem respostas; não envie pedidos de privacidade
        para ele.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Dados que o sistema guarda">
      <PublicInfoList
        items={[
          'Conta de acesso: nome, e-mail, papel (proprietário ou profissional) e senha guardada apenas como resumo criptográfico pelo provedor de autenticação. Nunca vemos sua senha em texto.',
          'Barbearia: nome, endereço do link público, endereço físico, telefones e WhatsApp, redes sociais, descrição, imagens de marca, horários de funcionamento e fuso horário.',
          'Equipe: nome e foto dos profissionais, jornada, folgas, percentuais de comissão e e-mails de convite.',
          'Clientes e agendamentos: nome, telefone, serviço, profissional, data e hora e observações registradas pela barbearia ou pelo cliente no agendamento online.',
          'Financeiro da operação: atendimentos concluídos, valores, comissões calculadas, vales (adiantamentos), fechamentos mensais e pagamentos de comissão registrados.',
          'Assinatura: plano, situação, datas do período de teste e da assinatura e histórico de cobranças. O CPF ou CNPJ informado ao assinar é enviado ao provedor de cobrança para emitir a cobrança e não fica gravado no banco do sistema. Não guardamos número de cartão.',
          'Dados técnicos: registros de acesso e de erro necessários para segurança e diagnóstico, sempre reduzidos ao mínimo (ver Monitoramento).'
        ]}
      />
    </PublicInfoSection>

    <PublicInfoSection title="Para que usamos">
      <PublicInfoList
        items={[
          'Operar a agenda, o agendamento online e o painel de cada barbearia, com isolamento entre barbearias.',
          'Calcular comissões, descontar vales, fechar o mês e registrar pagamentos.',
          'Criar e proteger contas, enviar e-mails de confirmação, convite e recuperação de senha.',
          'Gerenciar a assinatura e as cobranças do plano contratado.',
          'Prevenir abuso no agendamento público, diagnosticar erros e manter a segurança do serviço.',
          'Atender pedidos de suporte e cumprir obrigações legais.'
        ]}
      />
      <p>
        Não vendemos dados pessoais e não usamos os dados para publicidade
        de terceiros. O sistema não tem rastreadores de publicidade nem
        cookies de marketing.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Cobrança e o estado atual">
      <p>
        A assinatura é cobrada pelo Asaas, que recebe os dados necessários
        para emitir e confirmar a cobrança, como nome, CPF ou CNPJ e
        e-mail. No momento desta política, a integração está validada em
        ambiente de teste do provedor e a cobrança real ainda não está
        ativada em produção; quando for ativada, esta página continuará
        valendo para esse tratamento.
      </p>
      <p>
        Dentro do aplicativo Android, assinatura e pagamento não são
        conduzidos: plano e histórico aparecem apenas para consulta.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Quem opera o serviço com a gente">
      <PublicInfoList
        items={[
          'Supabase: banco de dados, autenticação e armazenamento das imagens, com isolamento por barbearia no banco.',
          'Vercel: hospedagem do site e das funções do servidor.',
          'Asaas: emissão e confirmação das cobranças da assinatura.',
          'Resend: envio dos e-mails automáticos do sistema.',
          'Cloudflare Turnstile: proteção anti-robô do agendamento público.',
          'Sentry: monitoramento de erros, com remoção de dados pessoais antes do envio (ver Monitoramento).',
          'Google Fonts: carregamento das fontes da interface.'
        ]}
      />
      <p>
        Esses operadores tratam dados apenas para prestar o serviço e podem
        processar dados fora do Brasil, conforme a infraestrutura de cada
        um. Não compartilhamos dados com outros terceiros, salvo obrigação
        legal ou ordem de autoridade competente.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Monitoramento e armazenamento no aparelho">
      <p>
        Erros inesperados podem ser enviados ao Sentry apenas com
        informações técnicas sanitizadas: sem nome, e-mail, telefone,
        conteúdo de formulários, senhas ou dados de clientes. Não usamos
        gravação de sessão nem rastreamento de comportamento.
      </p>
      <p>
        No navegador, guardamos a sessão de acesso para você não precisar
        entrar toda vez, preferências da interface e, na sessão aberta pelo
        aplicativo Android, uma marca temporária que apenas esconde a
        condução a pagamento. Sair da conta encerra a sessão.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Por quanto tempo guardamos">
      <p>
        Enquanto a conta e a barbearia estiverem ativas, os dados ficam
        disponíveis para a operação. Ao excluir a conta, dados pessoais são
        apagados ou anonimizados, e valores financeiros são mantidos sem
        identificação pelo prazo exigido por obrigações fiscais e
        trabalhistas. Registros técnicos e de segurança são mantidos pelo
        tempo necessário para proteger o serviço e investigar incidentes.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Seus direitos e como exercer">
      <p>
        Pela Lei Geral de Proteção de Dados, você pode pedir confirmação do
        tratamento, acesso, correção, anonimização, portabilidade e
        exclusão dos seus dados, além de informações sobre
        compartilhamento. Para dados de cliente de uma barbearia, o pedido
        pode ser feito diretamente à barbearia; para dados da sua conta,
        use os caminhos abaixo.
      </p>
      <PublicInfoList
        items={[
          'Excluir a conta dentro do sistema: proprietário em Gestão → Conta; profissional no fim do painel do barbeiro, com confirmação por senha.',
          'Pedir a exclusão sem entrar na conta: página Excluir conta, com o canal de contato publicado.',
          'Outros pedidos de privacidade: WhatsApp comercial publicado nesta página. Podemos pedir uma confirmação de identidade antes de atender, para proteger sua conta.'
        ]}
      />
      <p>
        Pedidos feitos pelo canal de contato são atendidos em até 15 dias.
        A exclusão feita dentro do sistema é concluída na confirmação,
        ressalvados os valores financeiros retidos sem identificação.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Segurança">
      <p>
        Cada barbearia é isolada no banco por regras de acesso por tenant,
        a comunicação usa HTTPS, senhas ficam com o provedor de
        autenticação e operações sensíveis são validadas no servidor.
        Nenhum sistema é invulnerável: se um incidente afetar seus dados,
        comunicaremos os envolvidos e a autoridade competente conforme a
        lei.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Crianças e adolescentes">
      <p>
        O sistema é feito para barbearias e seus clientes adultos. Dados de
        menores só devem ser cadastrados pela barbearia com autorização do
        responsável, quando o atendimento for para eles.
      </p>
    </PublicInfoSection>

    <PublicInfoSection title="Mudanças nesta política">
      <p>
        Se a coleta ou o uso de dados mudar de forma relevante, esta página
        será atualizada com nova data antes de a mudança valer. O uso
        contínuo do sistema depois da atualização indica ciência da nova
        versão.
      </p>
    </PublicInfoSection>
  </PublicInfoShell>
);
