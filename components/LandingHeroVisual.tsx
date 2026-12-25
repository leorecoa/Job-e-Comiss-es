import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LandingBookingDemo } from './LandingBookingDemo';
import {
  AgendaTable,
  BookingPhonePreview,
  CommissionPanel,
  KpiStrip
} from './LandingProductPreview';
import './LandingHeroVisual.css';

/**
 * Visual interativo do hero da página pública: celular com a demonstração
 * fictícia do agendamento público (a mesma de `/book`, dados fictícios
 * declarados, nenhuma reserva gravada) sobre um painel com abas do dono.
 * As prévias do painel são fiéis ao produto com dados fictícios, sem
 * acoplar os componentes internos do painel logado. Sem avanço automático
 * de abas; no celular o painel some e a demonstração só monta após o toque,
 * para a manchete continuar sendo o elemento principal da primeira tela.
 */

const TABS = [
  { id: 'painel', label: 'Painel do dono' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'comissoes', label: 'Comissões' }
] as const;

type TabId = (typeof TABS)[number]['id'];

function OwnerPanel() {
  return (
    <>
      <div className="landing-dashboard-title">
        <div>
          <span className="landing-kicker">BARBEARIA NORTE · DEMONSTRAÇÃO</span>
          <h3>Hoje na barbearia</h3>
        </div>
        <span className="landing-number">TER · 23 DEZ</span>
      </div>
      <KpiStrip />
      <AgendaTable limit={3} />
    </>
  );
}

function AgendaPanel() {
  return (
    <>
      <div className="landing-dashboard-title">
        <div>
          <span className="landing-kicker">BARBEARIA NORTE · DEMONSTRAÇÃO</span>
          <h3>Agenda de hoje</h3>
        </div>
        <span className="landing-number">TER · 23 DEZ</span>
      </div>
      <AgendaTable />
    </>
  );
}

export function LandingHeroVisual() {
  const [activeTab, setActiveTab] = useState<TabId>('painel');
  const [demoReady, setDemoReady] = useState(false);
  const [demoKey, setDemoKey] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (window.matchMedia('(min-width: 901px)').matches) {
      setDemoReady(true);
    }
  }, []);

  const selectTab = (index: number, focus = false) => {
    const next = TABS[(index + TABS.length) % TABS.length];
    setActiveTab(next.id);
    if (focus) {
      tabRefs.current[(index + TABS.length) % TABS.length]?.focus();
    }
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      selectTab(index + 1, true);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      selectTab(index - 1, true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectTab(0, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectTab(TABS.length - 1, true);
    }
  };

  return (
    <figure className="landing-hero-visual">
      <div className="landing-hero-panel">
        <div
          className="landing-hero-tabs"
          role="tablist"
          aria-label="Telas do painel com dados fictícios"
        >
          {TABS.map((tab, index) => (
            <button
              key={tab.id}
              ref={(element) => { tabRefs.current[index] = element; }}
              type="button"
              role="tab"
              id={`landing-hero-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              aria-controls={`landing-hero-panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => selectTab(index)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`landing-hero-panel-${activeTab}`}
          aria-labelledby={`landing-hero-tab-${activeTab}`}
        >
          {activeTab === 'painel' && <OwnerPanel />}
          {activeTab === 'agenda' && <AgendaPanel />}
          {activeTab === 'comissoes' && <CommissionPanel />}
        </div>
      </div>

      <div className="landing-hero-phone-wrap">
        <span className="landing-hero-demo-badge">DEMO · dados fictícios</span>
        {demoReady ? (
          <div className="landing-hero-phone">
            <div className="landing-phone-bar" aria-hidden="true"><span /></div>
            <LandingBookingDemo key={demoKey} embedded />
          </div>
        ) : (
          <>
            <BookingPhonePreview />
            <button
              type="button"
              className="landing-button landing-hero-demo-start"
              onClick={() => setDemoReady(true)}
            >
              Testar o agendamento
            </button>
          </>
        )}
        {demoReady && (
          <button
            type="button"
            className="landing-hero-reload"
            onClick={() => setDemoKey((key) => key + 1)}
          >
            Recarregar
          </button>
        )}
      </div>

      <figcaption>
        <span className="landing-hero-caption-wide">
          Telas do produto com dados fictícios de demonstração.
        </span>
        <span className="landing-hero-caption-narrow">
          Agendamento público · demonstração
        </span>
      </figcaption>
    </figure>
  );
}
