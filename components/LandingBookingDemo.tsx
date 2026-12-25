import React, { useState } from 'react';
import './LandingBookingDemo.css';

/**
 * Demonstração fictícia do agendamento público, aberta pelo botão da
 * página pública em `/book` (sem slug de barbearia). Segue o mesmo fluxo
 * do agendamento real — serviço, profissional, data e hora, confirmação —
 * com dados fictícios declarados e nenhuma reserva gravada: a seleção
 * vive só no estado local e nada é enviado ao servidor. O link real de
 * cada barbearia continua em `/book/:slug`, inalterado. Com `embedded`,
 * o cartão do hero mostra toda a informação na primeira tela do
 * aparelho — serviço, dia, horário e confirmação clicáveis de uma vez,
 * sem rolagem dentro da moldura do celular.
 */

const SERVICES = [
  { name: 'Corte + barba', detail: '60 min', price: 'R$ 70,00' },
  { name: 'Corte', detail: '40 min', price: 'R$ 45,00' },
  { name: 'Barba', detail: '30 min', price: 'R$ 35,00' }
];

const BARBERS = ['Rafael', 'Thiago'];

const DAYS = [
  { weekday: 'SEG', day: '22' },
  { weekday: 'TER', day: '23' },
  { weekday: 'QUA', day: '24' },
  { weekday: 'QUI', day: '25' },
  { weekday: 'SEX', day: '26' }
];

const SLOTS = ['08:30', '09:00', '09:45', '10:30', '11:15', '13:00'];

const STEPS = ['Serviço', 'Profissional', 'Data e hora', 'Confirmar'];

export function LandingBookingDemo({ embedded = false }: { embedded?: boolean }) {
  const [step, setStep] = useState(0);
  const [service, setService] = useState(0);
  const [barber, setBarber] = useState(0);
  const [day, setDay] = useState(1);
  const [slot, setSlot] = useState(2);
  const [confirmed, setConfirmed] = useState(false);

  const summary = `${SERVICES[service].name} com ${BARBERS[barber]} · ${DAYS[day].weekday} ${DAYS[day].day} às ${SLOTS[slot]} · ${SERVICES[service].price}`;


  if (embedded) {
    return (
      <section
        className="landing-demo-card is-embedded"
        aria-label="Demonstração do agendamento público"
      >
        <div className="landing-demo-shop">
          <span className="landing-demo-monogram" aria-hidden="true">BN</span>
          <div>
            <strong>Barbearia Norte</strong>
            <span>Agendamento online</span>
          </div>
          <span className="landing-demo-tag">DEMO</span>
        </div>

        <ol className="landing-demo-steps" aria-label="Etapas do agendamento">
          {STEPS.map((label, index) => (
            <li key={label} className={index === 0 && !confirmed ? 'is-current' : undefined}>
              <span>{index + 1}</span>{label}
            </li>
          ))}
        </ol>

        {confirmed ? (
          <div className="landing-demo-success" role="status">
            <h2>Horário reservado na demonstração.</h2>
            <p>{summary}</p>
            <p className="landing-demo-note">
              No agendamento real, o cliente recebe a confirmação no
              WhatsApp e o horário entra direto na agenda da barbearia.
            </p>
            <button
              type="button"
              className="landing-demo-button landing-demo-button-outline"
              onClick={() => setConfirmed(false)}
            >
              Ver de novo
            </button>
          </div>
        ) : (
          <>
            <fieldset className="landing-demo-fieldset">
              <legend>Escolha o serviço</legend>
              {SERVICES.map((item, index) => (
                <button
                  key={item.name}
                  type="button"
                  className={`landing-demo-option${index === service ? ' is-selected' : ''}`}
                  aria-pressed={index === service}
                  onClick={() => setService(index)}
                >
                  <span><strong>{item.name}</strong><small>{item.detail}</small></span>
                  <strong className="landing-demo-number">{item.price}</strong>
                </button>
              ))}
            </fieldset>

            <fieldset className="landing-demo-fieldset">
              <legend>Escolha o dia</legend>
              <div className="landing-demo-days">
                {DAYS.map((item, index) => (
                  <button
                    key={item.day}
                    type="button"
                    className={index === day ? 'is-selected' : undefined}
                    aria-pressed={index === day}
                    onClick={() => setDay(index)}
                  >
                    {item.weekday}<strong>{item.day}</strong>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="landing-demo-fieldset">
              <legend>Escolha o horário</legend>
              <div className="landing-demo-slots">
                {SLOTS.slice(0, 4).map((item, index) => (
                  <button
                    key={item}
                    type="button"
                    className={index === slot ? 'is-selected' : undefined}
                    aria-pressed={index === slot}
                    onClick={() => setSlot(index)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="landing-demo-actions">
              <button
                type="button"
                className="landing-demo-button"
                onClick={() => setConfirmed(true)}
              >
                Confirmar agendamento
              </button>
            </div>
            <p className="landing-demo-note landing-demo-embedded-note">
              Você recebe a confirmação no WhatsApp.
            </p>
          </>
        )}
      </section>
    );
  }

  const card = (
        <section className="landing-demo-card" aria-label="Demonstração do agendamento público">
          <div className="landing-demo-shop">
            <span className="landing-demo-monogram" aria-hidden="true">BN</span>
            <div>
              <strong>Barbearia Norte</strong>
              <span>Agendamento online</span>
            </div>
            <span className="landing-demo-tag">DEMO</span>
          </div>

          <ol className="landing-demo-steps" aria-label="Etapas do agendamento">
            {STEPS.map((label, index) => (
              <li key={label} className={index === step && !confirmed ? 'is-current' : undefined}>
                <span>{index + 1}</span>{label}
              </li>
            ))}
          </ol>

          {confirmed ? (
            <div className="landing-demo-success" role="status">
              <h2>Horário reservado na demonstração.</h2>
              <p>{summary}</p>
              <p className="landing-demo-note">
                No agendamento real, o cliente recebe a confirmação no
                WhatsApp e o horário entra direto na agenda da barbearia.
              </p>
              <button
                type="button"
                className="landing-demo-button landing-demo-button-outline"
                onClick={() => { setConfirmed(false); setStep(0); }}
              >
                Ver de novo
              </button>
            </div>
          ) : (
            <>
              {step === 0 && (
                <fieldset className="landing-demo-fieldset">
                  <legend>Escolha o serviço</legend>
                  {SERVICES.map((item, index) => (
                    <button
                      key={item.name}
                      type="button"
                      className={`landing-demo-option${index === service ? ' is-selected' : ''}`}
                      aria-pressed={index === service}
                      onClick={() => setService(index)}
                    >
                      <span><strong>{item.name}</strong><small>{item.detail}</small></span>
                      <strong className="landing-demo-number">{item.price}</strong>
                    </button>
                  ))}
                </fieldset>
              )}

              {step === 1 && (
                <fieldset className="landing-demo-fieldset">
                  <legend>Escolha o profissional</legend>
                  {BARBERS.map((name, index) => (
                    <button
                      key={name}
                      type="button"
                      className={`landing-demo-option${index === barber ? ' is-selected' : ''}`}
                      aria-pressed={index === barber}
                      onClick={() => setBarber(index)}
                    >
                      <span><strong>{name}</strong><small>Barbeiro</small></span>
                    </button>
                  ))}
                </fieldset>
              )}

              {step === 2 && (
                <fieldset className="landing-demo-fieldset">
                  <legend>Escolha o dia e o horário</legend>
                  <div className="landing-demo-days">
                    {DAYS.map((item, index) => (
                      <button
                        key={item.day}
                        type="button"
                        className={index === day ? 'is-selected' : undefined}
                        aria-pressed={index === day}
                        onClick={() => setDay(index)}
                      >
                        {item.weekday}<strong>{item.day}</strong>
                      </button>
                    ))}
                  </div>
                  <div className="landing-demo-slots">
                    {SLOTS.map((item, index) => (
                      <button
                        key={item}
                        type="button"
                        className={index === slot ? 'is-selected' : undefined}
                        aria-pressed={index === slot}
                        onClick={() => setSlot(index)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {step === 3 && (
                <div className="landing-demo-review">
                  <h2>Confira e confirme</h2>
                  <p>{summary}</p>
                  <p className="landing-demo-note">
                    Demonstração com dados fictícios: confirmar aqui não
                    reserva horário nem envia mensagem.
                  </p>
                </div>
              )}

              <div className="landing-demo-actions">
                {step > 0 ? (
                  <button
                    type="button"
                    className="landing-demo-button landing-demo-button-outline"
                    onClick={() => setStep(step - 1)}
                  >
                    Voltar
                  </button>
                ) : (
                  <a className="landing-demo-button landing-demo-button-outline" href="/">
                    Voltar ao início
                  </a>
                )}
                {step < 3 ? (
                  <button
                    type="button"
                    className="landing-demo-button"
                    onClick={() => setStep(step + 1)}
                  >
                    Continuar
                  </button>
                ) : (
                  <button
                    type="button"
                    className="landing-demo-button"
                    onClick={() => setConfirmed(true)}
                  >
                    Confirmar agendamento
                  </button>
                )}
              </div>
            </>
          )}
        </section>
  );

  return (
    <div className="landing-demo">
      <header className="landing-demo-header">
        <a className="landing-demo-brand" href="/" aria-label="Job e Comissões, voltar ao início">
          <img src="/brand-mark.svg" width="36" height="36" alt="" />
          <span>Job &amp; Comissões</span>
        </a>
        <span className="landing-demo-tag">DEMONSTRAÇÃO</span>
      </header>

      <main className="landing-demo-main">
        <p className="landing-demo-eyebrow">AGENDAMENTO PÚBLICO · DADOS FICTÍCIOS</p>
        <h1>Assim seu cliente agenda sozinho.</h1>
        <p className="landing-demo-lead">
          Esta é a página que o cliente da sua barbearia abre pelo link de
          agendamento. Toque nas opções para ver o fluxo — é só demonstração,
          nenhum horário é reservado de verdade.
        </p>

        {card}

        <section className="landing-demo-cta">
          <h2>Quer esse link para a sua barbearia?</h2>
          <p>Grátis durante o piloto. Sem cartão no cadastro.</p>
          <a className="landing-demo-button" href="/cadastro">Começar agora</a>
        </section>
      </main>

      <footer className="landing-demo-footer">
        <span>JOB &amp; COMISSÕES · DEMONSTRAÇÃO COM DADOS FICTÍCIOS</span>
        <a href="/">Voltar à página inicial</a>
      </footer>
    </div>
  );
}
