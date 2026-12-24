import {
  AgendaTable,
  BookingPhonePreview,
  BookingSlotsPreview,
  CommissionPanel,
  DashboardPreview
} from './LandingProductPreview';
import './LandingPage.css';

const SUPPORT_URL = `https://wa.me/5581989064910?text=${encodeURIComponent(
  'Olá! Quero conhecer o Job & Comissões para a minha barbearia.'
)}`;

const plans = [
  {
    name: 'Essencial',
    audience: 'Para barbearias com 1–2 barbeiros',
    price: 'R$ 49,90',
    featured: false,
    features: [
      'Agenda e agendamento público',
      'Serviços, preços e profissionais',
      'Comissões e vales por barbeiro',
      'Fechamento mensal conferido'
    ]
  },
  {
    name: 'Equipe',
    audience: 'Para barbearias com 3–5 barbeiros',
    price: 'R$ 79,90',
    featured: true,
    features: [
      'Tudo do plano Essencial',
      'Equipe maior na mesma operação',
      'Agenda por profissional',
      'Relatórios de comissão e pagamento'
    ]
  }
];

export function LandingPage() {
  return (
    <div className="landing-page">
      <a className="landing-skip" href="#conteudo">Ir para o conteúdo</a>
      <header className="landing-header landing-container">
        <a className="landing-brand" href="/" aria-label="Job e Comissões, início">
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
              <a className="landing-button landing-button-outline" href="/book">
                Ver o agendamento público
              </a>
            </div>
            <p className="landing-hero-note">
              <strong className="landing-number">14 dias grátis</strong> para
              começar. Sem cartão no cadastro.
            </p>
          </div>
          <figure className="landing-hero-visual">
            <div className="landing-hero-dashboard" aria-hidden="true">
              <DashboardPreview compact />
            </div>
            <BookingPhonePreview />
            <figcaption>
              Telas do produto com dados fictícios de demonstração.
            </figcaption>
          </figure>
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
              <p>
                Veja quem chega, com qual profissional e quanto entra —
                sem reconstruir a conversa do WhatsApp.
              </p>
              <AgendaTable />
            </article>
            <article>
              <p className="landing-feature-number">02</p>
              <h3>Comissões</h3>
              <p>
                Comissão calculada por atendimento, vale descontado do
                saldo e pagamento registrado sem apagar o histórico.
              </p>
              <CommissionPanel />
            </article>
            <article>
              <p className="landing-feature-number">03</p>
              <h3>Booking público</h3>
              <p>
                Seu cliente escolhe serviço, profissional e horário pelo
                link da barbearia, a qualquer hora.
              </p>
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

        <section id="planos" className="landing-container landing-pricing" aria-labelledby="pricing-title">
          <div className="landing-section-head">
            <p className="landing-eyebrow">PLANOS</p>
            <h2 id="pricing-title">Preço de barbearia, sem surpresa.</h2>
            <p>
              Comece com 14 dias grátis. A cobrança recorrente está em
              ativação e nenhum pagamento é solicitado no cadastro.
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
                  <strong>{plan.price}</strong><span>/mês</span>
                </p>
                <ul>
                  {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
                <a className="landing-button" href="/cadastro">
                  Começar teste grátis
                </a>
              </article>
            ))}
          </div>
          <p className="landing-pricing-note">
            Depois do vencimento, são 3 dias de tolerância com a agenda
            funcionando normalmente.
          </p>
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
          <p>Agenda, equipe e comissões para barbearias.</p>
        </div>
        <nav aria-label="Links públicos">
          <a href="/privacidade">Privacidade</a>
          <a href="/excluir-conta">Excluir conta</a>
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">Suporte</a>
          <a href="/entrar">Entrar</a>
        </nav>
        <p className="landing-legal">© 2026 JOB &amp; COMISSÕES · RECIFE/PE</p>
      </footer>
    </div>
  );
}
