import { LandingHeroVisual } from './LandingHeroVisual';
import {
  AgendaCrop,
  BookingSlotsPreview,
  CommissionCrop,
  DashboardPreview
} from './LandingProductPreview';
import { LandingReturnSection } from './LandingReturnSection';
import './LandingPage.css';

const SUPPORT_EMAIL = 'suporte@jobecomissoes.com.br';

// Contato de WhatsApp da página pública: só aparece com número real
// configurado em VITE_WHATSAPP_CONTACT (somente dígitos, com DDI e DDD).
// Sem a variável, nenhum link é renderizado.
const WHATSAPP_CONTACT = (import.meta.env.VITE_WHATSAPP_CONTACT ?? '')
  .replace(/\D/g, '');

const plans = [
  {
    name: 'Essencial',
    audience: 'Para barbearias com 1–2 barbeiros',
    price: 'R$ 59,90',
    annualPrice: 'ou R$ 599,00/ano',
    featured: false,
    features: [
      'Agenda e agendamento público',
      'Serviços, preços e profissionais',
      'Comissões e vales por barbeiro',
      'Fechamento mensal conferido',
      'Sem selos de fidelidade, Google Wallet e avaliações do Google'
    ]
  },
  {
    name: 'Equipe',
    audience: 'Para barbearias com 3–5 barbeiros',
    price: 'R$ 89,90',
    annualPrice: 'ou R$ 899,00/ano',
    featured: true,
    features: [
      'Tudo do plano Essencial',
      'Selos de fidelidade e Google Wallet',
      'Avaliações do Google no agendamento',
      'Agenda por profissional',
      'Relatórios de comissão e pagamento'
    ]
  },
  {
    name: 'Rede',
    audience: 'Para barbearias com 6+ barbeiros',
    price: 'R$ 129,90',
    annualPrice: 'ou R$ 1.299,00/ano',
    featured: false,
    features: [
      'Tudo do plano Equipe',
      'Equipe maior na mesma operação',
      'Contratação por contato, sem autosserviço'
    ]
  }
];

const faq = [
  {
    question: 'Preciso instalar algo?',
    answer: 'Não. O Job funciona no navegador, sem instalação.'
  },
  {
    question: 'Funciona no celular?',
    answer: 'Sim. Painel e agendamento público foram feitos para o celular.'
  },
  {
    question: 'Meus dados ficam separados dos de outras barbearias?',
    answer: 'Sim. Cada barbearia só enxerga os próprios dados.'
  },
  {
    question: 'Como funciona o teste grátis?',
    answer: 'Ao criar a barbearia você ganha 14 dias no plano Essencial, sem cartão e sem selos de fidelidade, Google Wallet e avaliações do Google durante o teste. Depois há 3 dias de tolerância; se não assinar, novos agendamentos pausam e a agenda continua visível.'
  },
  {
    question: 'O cliente precisa instalar aplicativo?',
    answer: 'Não. No Android, o cliente salva o cartão de selos na Google Wallet; no iPhone, acompanha pelo link do cartão.'
  },
  {
    question: 'Como funcionam os selos de fidelidade?',
    answer: 'A equipe lança o selo no atendimento e o cliente vê o saldo e quanto falta para o corte grátis.'
  },
  {
    question: 'Tem contrato de fidelidade?',
    answer: 'Não. Sem contrato de fidelidade: cancela quando quiser, sem multa.'
  },
  {
    question: 'Consigo cancelar quando quiser?',
    answer: 'Sim, sem multa. E sem assinar não há cobrança automática: o teste simplesmente termina.'
  }
];

export function LandingPage() {
  return (
    <div className="landing-page">
      <a className="landing-skip" href="#conteudo">Ir para o conteúdo</a>
      <header className="landing-header landing-container">
        <a className="landing-brand" href="/" aria-label="Job & Comissões, início">
          <img src="/brand-mark.svg" width="40" height="40" alt="" />
          <span>Job <span aria-hidden="true">&amp;</span> Comissões</span>
        </a>
        <nav aria-label="Página pública">
          <a href="#produto">Produto</a>
          <a href="#planos">Planos</a>
          <a className="landing-login-link" href="/entrar">Entrar</a>
        </nav>
      </header>

      <main id="conteudo">
        <section className="landing-hero landing-container" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow">SISTEMA OPERACIONAL PARA BARBEARIAS</p>
            <h1 id="landing-title">Chega de fechar o mês no caderno.</h1>
            <p className="landing-lead">
              Agenda, equipe e comissões em um só lugar — com o cliente
              marcando sozinho e cada barbeiro sabendo quanto tem a receber.
            </p>
            <div className="landing-actions">
              <a className="landing-button" href="/cadastro">Começar agora</a>
              <a className="landing-button landing-button-outline" href="#planos">
                Ver planos
              </a>
            </div>
            <p className="landing-hero-note">
              <strong>14 dias grátis no plano Essencial.</strong>
              <span>Sem cartão no cadastro.</span>
            </p>
          </div>
          <LandingHeroVisual />
        </section>

        {/* Depoimentos reais entram aqui quando houver barbearias piloto
            com autorização de uso; nenhum número ou logo inventado. */}
        <section className="landing-container landing-operation" aria-labelledby="operation-title">
          <h2 id="operation-title" className="landing-eyebrow">Em operação</h2>
          <ul>
            <li>Sistema em produção</li>
            <li>14 dias grátis, sem cartão</li>
            <li>Google Wallet no Android e link no iPhone</li>
            <li>Dados de cada barbearia separados</li>
          </ul>
        </section>

        <section id="produto" className="landing-container landing-features" aria-labelledby="features-title">
          <div className="landing-section-head">
            <p className="landing-eyebrow">A OPERAÇÃO INTEIRA</p>
            <h2 id="features-title">O dia da barbearia, sem conta de cabeça.</h2>
          </div>
          <div className="landing-feature-grid">
            <article>
              <p className="landing-feature-number">01</p>
              <h3>Agenda</h3>
              <p>Quem chega, com quem e quanto entra, em uma olhada.</p>
              <AgendaCrop />
            </article>
            <article>
              <p className="landing-feature-number">02</p>
              <h3>Comissões</h3>
              <p>Saldo de cada barbeiro calculado, vale já descontado.</p>
              <CommissionCrop />
            </article>
            <article>
              <p className="landing-feature-number">03</p>
              <h3>Agendamento público</h3>
              <p>Cliente escolhe serviço e horário pelo link da barbearia.</p>
              <BookingSlotsPreview />
            </article>
          </div>
        </section>

        <section className="landing-container landing-product-shot" aria-labelledby="dashboard-title">
          <div className="landing-section-head landing-section-head-split">
            <div>
              <p className="landing-eyebrow">PAINEL DO DONO</p>
              <h2 id="dashboard-title">Hoje na barbearia, em uma olhada.</h2>
            </div>
            <p>
              Faturamento, comissão, saldo e vales no mesmo recibo do dia —
              número conferido, não estimado de cabeça.
            </p>
          </div>
          <figure>
            <DashboardPreview />
            <figcaption>
              FIG. 01 — PAINEL DO DONO · DADOS FICTÍCIOS DE DEMONSTRAÇÃO
            </figcaption>
          </figure>
        </section>

        <LandingReturnSection />

        <section id="planos" className="landing-container landing-pricing" aria-labelledby="pricing-title">
          <div className="landing-section-head">
            <p className="landing-eyebrow">PLANOS E TESTE GRÁTIS</p>
            <h2 id="pricing-title">14 dias grátis para testar.</h2>
            <p>
              Ao criar a barbearia, o teste de 14 dias no plano Essencial
              começa na hora, sem cartão. Depois, assine o plano da sua
              equipe para continuar agendando.
            </p>
          </div>
          <div className="landing-plan-grid">
            {plans.map((plan) => (
              <article
                className={`landing-plan${plan.featured ? ' is-featured' : ''}`}
                key={plan.name}
              >
                {plan.featured && <p className="landing-plan-flag">PARA EQUIPE</p>}
                <h3>{plan.name}</h3>
                <p>{plan.audience}</p>
                <p className="landing-price">
                  {plan.price}<span>/mês</span>
                </p>
                <p>{plan.annualPrice}</p>
                <ul>
                  {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
                {plan.name === 'Rede' ? (
                  <a className="landing-button" href={`mailto:${SUPPORT_EMAIL}`}>
                    Falar com a gente
                  </a>
                ) : (
                  <a className="landing-button" href="/cadastro">
                    Começar teste grátis
                  </a>
                )}
              </article>
            ))}
            <article className="landing-plan landing-plan-slim">
              <div>
                <h3>Preço de fundador</h3>
                <p>
                  Durante a oferta de fundador, Essencial sai por
                  R$ 49,90/mês ou R$ 499,00/ano e Equipe por
                  R$ 79,90/mês ou R$ 799,00/ano, com o preço travado
                  enquanto a assinatura seguir ativa. Cancelar perde
                  o preço de fundador. A oferta vigente aparece na
                  tela de planos da sua barbearia.
                </p>
              </div>
              <a className="landing-button landing-button-outline" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </a>
              {WHATSAPP_CONTACT && (
                <a
                  className="landing-button landing-button-outline"
                  href={`https://wa.me/${WHATSAPP_CONTACT}`}
                  target="_blank"
                  rel="noopener"
                >
                  WhatsApp
                </a>
              )}
            </article>
          </div>
          <p className="landing-pricing-note">
            Nenhum pagamento é solicitado no cadastro e não há cobrança
            automática ao fim do teste: sem assinar, novos agendamentos
            pausam após a tolerância de 3 dias. O teste é no Essencial,
            sem selos de fidelidade, Google Wallet e avaliações do Google.
          </p>
        </section>

        <section className="landing-container landing-faq" aria-labelledby="faq-title">
          <div className="landing-section-head">
            <p className="landing-eyebrow">PERGUNTAS FREQUENTES</p>
            <h2 id="faq-title">Antes de começar.</h2>
          </div>
          <dl className="landing-faq-list">
            {faq.map((item, index) => (
              <div key={item.question}>
                <dt>
                  <span className="landing-faq-number">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  {item.question}
                </dt>
                <dd>{item.answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="landing-container landing-final-cta" aria-labelledby="final-cta-title">
          <p className="landing-eyebrow">PRÓXIMO FECHAMENTO</p>
          <h2 id="final-cta-title">Fecha o mês sabendo quanto deve pra cada barbeiro.</h2>
          <a className="landing-button" href="/cadastro">Começar agora</a>
        </section>
      </main>

      <footer className="landing-footer landing-container">
        <div>
          <strong>Job &amp; Comissões</strong>
          <p>Agenda, equipe, comissões e fidelidade para barbearias.</p>
        </div>
        <nav aria-label="Links públicos">
          <a href="/privacidade">Privacidade</a>
          <a href="/excluir-conta">Excluir conta</a>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Suporte</a>
          <a href="/entrar">Entrar</a>
        </nav>
        <p className="landing-legal">© 2026 JOB &amp; COMISSÕES · RECIFE/PE</p>
      </footer>
    </div>
  );
}

