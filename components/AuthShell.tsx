import React from 'react';
import { Badge, Card } from './ui';

/**
 * Casca compartilhada das telas de acesso (redesign, etapas 2 e 3).
 *
 * Desktop: duas colunas — marca à esquerda (grafite, wordmark em Fraunces,
 * um único kicker, frase de apoio e prévia ilustrativa da agenda) e o
 * formulário à direita. Mobile: uma coluna, marca compacta no topo e a
 * prévia oculta para o formulário ficar em primeiro plano.
 *
 * A prévia é ilustrativa (horários de exemplo, sem dados reais) e fica fora
 * da árvore de acessibilidade para não competir com o formulário.
 */
export const AuthShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <main className="ui-auth-shell ui-auth-shell-split">
    <div className="ui-auth-grid">
      <section className="ui-auth-brand-col" aria-label="Job & Comissões">
        <p className="ui-auth-kicker">Sistema operacional para barbearias</p>
        <p className="ui-auth-wordmark">Job &amp; Comissões</p>
        <p className="ui-auth-brand-support">
          Agenda, equipe e comissões da sua barbearia em um só lugar.
        </p>

        <Card className="ui-auth-preview" aria-hidden="true">
          <div className="ui-auth-preview-head">
            <strong>Hoje na agenda</strong>
            <Badge tone="gold">Prévia</Badge>
          </div>
          <ul className="ui-auth-preview-list">
            <li>
              <span className="ui-auth-preview-time">09:00</span>
              <span className="ui-auth-preview-service">Corte degradê</span>
              <span className="ui-auth-preview-status">Confirmado</span>
            </li>
            <li>
              <span className="ui-auth-preview-time">10:30</span>
              <span className="ui-auth-preview-service">Barba desenhada</span>
              <span className="ui-auth-preview-status">Confirmado</span>
            </li>
          </ul>
        </Card>
      </section>

      <div className="ui-auth-form-col">{children}</div>

      <footer className="ui-auth-page-footer">
        © {new Date().getFullYear()} Job &amp; Comissões · Feito para barbearias
      </footer>
    </div>
  </main>
);
