import { landingDemoDateLabel } from '../utils/landingDemoDate';
import './LandingProductPreview.css';

const appointments = [
  ['09:00', 'Cliente A', 'Corte + barba', 'Rafael', 'R$ 70,00', 'Confirmado'],
  ['09:45', 'Cliente B', 'Barba', 'Thiago', 'R$ 35,00', 'Confirmado'],
  ['10:30', 'Cliente C', 'Corte', 'Rafael', 'R$ 45,00', 'Aguardando'],
  ['11:15', 'Cliente D', 'Degradê', 'Thiago', 'R$ 50,00', 'Confirmado']
];

const commissions = [
  ['Rafael', 'R$ 286,00', 'R$ 40,00', 'R$ 246,00'],
  ['Thiago', 'R$ 226,00', 'R$ 0,00', 'R$ 226,00']
];

export function BookingPhonePreview() {
  return (
    <div className="landing-phone" aria-label="Prévia do agendamento público com dados fictícios">
      <div className="landing-phone-bar" aria-hidden="true"><span /></div>
      <div className="landing-booking-head">
        <span className="landing-monogram" aria-hidden="true">BN</span>
        <div>
          <strong>Barbearia Norte</strong>
          <span>Agendamento online</span>
        </div>
        <span className="landing-demo-tag">DEMO</span>
      </div>
      <ol className="landing-steps" aria-label="Etapas do agendamento">
        <li className="is-current"><span>1</span>Serviço</li>
        <li><span>2</span>Profissional</li>
        <li><span>3</span>Horário</li>
        <li><span>4</span>Confirmar</li>
      </ol>
      <h3>Escolha o serviço</h3>
      <ul className="landing-services">
        <li className="is-selected">
          <span><strong>Corte + barba</strong><small>60 min</small></span>
          <strong className="landing-number">R$ 70,00</strong>
        </li>
        <li>
          <span><strong>Corte</strong><small>40 min</small></span>
          <strong className="landing-number">R$ 45,00</strong>
        </li>
        <li>
          <span><strong>Barba</strong><small>30 min</small></span>
          <strong className="landing-number">R$ 35,00</strong>
        </li>
      </ul>
      <div className="landing-date-strip" aria-label="Datas de demonstração">
        <span>SEG<strong>22</strong></span>
        <span className="is-selected">TER<strong>23</strong></span>
        <span>QUA<strong>24</strong></span>
        <span>QUI<strong>25</strong></span>
      </div>
      <div className="landing-slots" aria-label="Horários de demonstração">
        <span>09:00</span><span className="is-selected">09:45</span>
        <span>10:30</span><span>11:15</span>
      </div>
      <span className="landing-phone-button">Confirmar agendamento</span>
      <p className="landing-phone-note">Você recebe a confirmação por e-mail.</p>
    </div>
  );
}

export function DashboardPreview({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`landing-dashboard${compact ? ' is-compact' : ''}`}>
      <aside aria-hidden="true">
        <div className="landing-dashboard-brand">
          <img src="/brand-mark.svg" width="34" height="34" alt="" />
          <strong>Job &amp;<br />Comissões</strong>
        </div>
        <nav>
          <span className="is-active">Hoje</span>
          <span>Agenda</span>
          <span>Barbeiros</span>
          <span>Serviços</span>
          <span>Comissões</span>
          <span>Fechamento</span>
          {!compact && <span>Configurações</span>}
        </nav>
      </aside>
      <div className="landing-dashboard-main">
        <div className="landing-dashboard-title">
          <div>
            <span className="landing-kicker">BARBEARIA NORTE · DEMONSTRAÇÃO</span>
            <h3>Hoje na barbearia</h3>
          </div>
          <span className="landing-number">{landingDemoDateLabel()}</span>
        </div>
        <KpiStrip />
        <AgendaTable />
        {!compact && <CommissionPanel />}
      </div>
    </div>
  );
}

/**
 * Faixa de indicadores da demonstração. A versão completa fica só na
 * seção do painel do dono; no hero, a versão compacta traz três números
 * diferentes, para os dois blocos não repetirem a mesma tela.
 */
export function KpiStrip({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="landing-kpis-compact">
        <dl className="landing-kpis is-compact">
          <div><dt>Faturamento do dia</dt><dd>R$ 860</dd></div>
          <div><dt>Comissão da equipe</dt><dd>R$ 344</dd></div>
          <div><dt>Saldo a pagar</dt><dd>R$ 316</dd></div>
        </dl>
        <p className="landing-kpis-caption">dados fictícios</p>
      </div>
    );
  }
  return (
    <dl className="landing-kpis">
      <div><dt>Faturamento bruto</dt><dd>R$ 1.240</dd></div>
      <div><dt>Comissão calculada</dt><dd>R$ 512</dd></div>
      <div><dt>Saldo estimado</dt><dd>R$ 728</dd></div>
      <div><dt>Vales em aberto</dt><dd>R$ 150</dd></div>
    </dl>
  );
}

export function AgendaTable({ limit = appointments.length, hero = false }: { limit?: number; hero?: boolean }) {
  return (
    <div className="landing-table-wrap">
      <table className="landing-table">
        <caption>Agenda do dia com dados fictícios</caption>
        <thead>
          <tr>
            <th scope="col">Hora</th><th scope="col">Cliente</th>
            <th scope="col">Serviço</th>
            {!hero && <th scope="col">Barbeiro</th>}
            <th scope="col">Valor</th>
            {!hero && <th scope="col">Status</th>}
          </tr>
        </thead>
        <tbody>
          {appointments.slice(0, limit).map(([time, client, service, barber, value, status]) => (
            <tr key={`${time}-${client}`}>
              <th scope="row" className="landing-number">
                {time}
                {hero && <span className="landing-status landing-status-under">{status}</span>}
              </th>
              <td>{client}</td><td>{service}</td>
              {!hero && <td>{barber}</td>}
              <td className="landing-number">{value}</td>
              {!hero && <td><span className="landing-status">{status}</span></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CommissionPanel() {
  return (
    <div className="landing-commissions">
      <div className="landing-commissions-head">
        <h4>Comissões de hoje</h4>
        <span>por profissional</span>
      </div>
      <table className="landing-table">
        <caption>Comissões por profissional com dados fictícios</caption>
        <thead>
          <tr>
            <th scope="col">Profissional</th><th scope="col">Comissão</th>
            <th scope="col">Vales</th><th scope="col">Saldo</th>
          </tr>
        </thead>
        <tbody>
          {commissions.map(([name, commission, vales, balance]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td className="landing-number">{commission}</td>
              <td className="landing-number">{vales}</td>
              <td className="landing-number">{balance}</td>
            </tr>
          ))}
          <tr className="landing-total-row">
            <th scope="row">Total do dia</th>
            <td className="landing-number">R$ 512,00</td>
            <td className="landing-number">R$ 40,00</td>
            <td className="landing-number">R$ 472,00</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function AgendaCrop() {
  return (
    <table className="landing-table landing-crop-table">
      <caption>Agenda do dia com dados fictícios</caption>
      <thead>
        <tr>
          <th scope="col">Hora</th><th scope="col">Serviço</th>
          <th scope="col">Valor</th>
        </tr>
      </thead>
      <tbody>
        {appointments.slice(0, 3).map(([time, , service, , value]) => (
          <tr key={time}>
            <th scope="row" className="landing-number">{time}</th>
            <td>{service}</td>
            <td className="landing-number">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CommissionCrop() {
  return (
    <table className="landing-table landing-crop-table">
      <caption>Saldo de comissão por profissional com dados fictícios</caption>
      <thead>
        <tr>
          <th scope="col">Profissional</th><th scope="col">Saldo</th>
        </tr>
      </thead>
      <tbody>
        {commissions.map(([name, , , balance]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td className="landing-number">{balance}</td>
          </tr>
        ))}
        <tr className="landing-total-row">
          <th scope="row">Total do dia</th>
          <td className="landing-number">R$ 472,00</td>
        </tr>
      </tbody>
    </table>
  );
}

export function BookingSlotsPreview() {
  return (
    <div className="landing-booking-crop" aria-label="Horários livres do agendamento público, dados fictícios">
      <div className="landing-booking-crop-head">
        <span>BN</span>
        <div><strong>Barbearia Norte</strong><small>Escolha um horário</small></div>
      </div>
      <div className="landing-slots landing-slots-large">
        <span>09:00</span><span className="is-selected">09:45</span>
        <span>10:30</span><span>11:15</span>
      </div>
      <p>Horário livre entra direto na agenda.</p>
    </div>
  );
}
