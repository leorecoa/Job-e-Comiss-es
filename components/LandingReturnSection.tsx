import './LandingReturnSection.css';

/**
 * Seção da landing sobre o cliente que volta: selos de fidelidade,
 * avaliações do Google e confirmação por e-mail. As telas mostradas são
 * desenhos de demonstração com dados fictícios, declarados na legenda.
 * O cartão salva na Google Wallet no Android, com saldo atualizado a
 * cada lançamento; no iPhone, o cliente guarda o link do cartão.
 */
export function LandingReturnSection() {
  return (
    <section
      className="landing-container landing-return"
      aria-labelledby="return-title"
    >
      <div className="landing-section-head">
        <p className="landing-eyebrow">CLIENTE QUE VOLTA</p>
        <h2 id="return-title">Cortar uma vez é fácil. Voltar é o jogo.</h2>
        <p>
          Cliente novo custa caro. O Job ajuda a tua barbearia a fazer quem
          já cortou contigo voltar — e a trazer o próximo pela avaliação.
        </p>
      </div>

      <div className="landing-return-grid">
        <article>
          <p className="landing-feature-number">04</p>
          <h3>Selos de fidelidade</h3>
          <p>
            Cartão de selos com a logo, o nome e a cor da tua barbearia.
            A equipe lança o selo no atendimento, o cliente acompanha pelo
            link próprio e sabe quanto falta para o corte grátis — sem
            cartão de papel perdido na carteira.
          </p>
          <div className="landing-wallet-phone" aria-hidden="true">
            <div className="landing-wallet-badges">
              <span>Google Wallet · Android</span>
              <span>Link · iPhone</span>
            </div>
            <div className="landing-stamp-card">
            <div className="landing-stamp-card-head">
              <span className="landing-stamp-logo">N</span>
              <span>
                <strong>Barbearia Norte</strong>
                <small>Cartão de selos</small>
              </span>
              <span className="landing-stamp-count">7 de 10</span>
            </div>
            <div className="landing-stamp-dots">
              {Array.from({ length: 10 }, (_, index) => (
                <span key={index} className={index < 7 ? 'is-filled' : undefined}>
                  {index < 7 ? '✂' : ''}
                </span>
              ))}
            </div>
            <p>Faltam 3 selos para o corte grátis.</p>
            <span className="landing-wallet-book">Agendar horário</span>
            </div>
          </div>
          <p className="landing-return-note">
            No Android, o cliente salva o cartão na Google Wallet e o
            saldo atualiza a cada selo lançado. No iPhone, guarda o link
            do cartão — ninguém fica de fora.
          </p>
        </article>

        <article>
          <p className="landing-feature-number">05</p>
          <h3>Avaliações do Google</h3>
          <p>
            Cliente satisfeito avalia onde o próximo cliente procura. Tu
            colas o link oficial das avaliações da tua barbearia, ligas a
            exibição, e quem agenda vê as avaliações e avalia no Google sem
            sair do fluxo.
          </p>
          <div className="landing-review-card" aria-hidden="true">
            <strong>Barbearia Norte</strong>
            <span className="landing-review-button">
              Ver avaliações no Google
            </span>
            <span className="landing-review-button is-outline">
              Avaliar no Google
            </span>
          </div>
          <p className="landing-return-note">
            A nota é a do teu perfil no Google: o sistema não inventa
            avaliação nem cobra por clique.
          </p>
        </article>

        <article>
          <p className="landing-feature-number">06</p>
          <h3>Confirmação por e-mail</h3>
          <p>
            Marcou, sabe que tá marcado. Quem informa o e-mail ao agendar
            recebe a confirmação na hora, com a logo, o nome e a cor da tua
            barbearia — sem o cliente mandar “tá marcado mesmo?” no meio do
            teu atendimento.
          </p>
          <div className="landing-email-card" aria-hidden="true">
            <div className="landing-email-head">
              <span className="landing-stamp-logo">N</span>
              <span>
                <strong>Barbearia Norte</strong>
                <small>Horário confirmado</small>
              </span>
            </div>
            <p>
              Corte + barba · sábado, 10:00
              <br />
              com Rafael
            </p>
          </div>
          <p className="landing-return-note">
            O e-mail veste a tua barbearia, não o sistema. Quem recebe
            lembra da tua marca, não da nossa.
          </p>
        </article>
      </div>

      <p className="landing-return-caption">
        TELAS DE DEMONSTRAÇÃO · DADOS FICTÍCIOS
      </p>
    </section>
  );
}
