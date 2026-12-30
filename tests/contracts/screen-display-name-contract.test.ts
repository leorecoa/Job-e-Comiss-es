import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Nome estável das telas no monitoramento.
 *
 * Em produção a minificação troca o nome da função do componente, então a
 * pilha de componentes de um erro de renderização chegava com nomes como
 * "wI" e não localizava a tela. Toda tela preguiçosa passa pelo invólucro
 * nomeado e toda tela de rota direta declara o nome de exibição; uma tela
 * nova sem nome estável volta a sumir do alerta.
 */
const lazyViews = readFileSync('components/lazyViews.tsx', 'utf8');

const directScreens: Array<[string, string]> = [
  ['components/OwnerDailyView.tsx', 'OwnerDailyView'],
  ['components/OwnerManagementSection.tsx', 'OwnerManagementSection'],
  ['components/OwnerReportsView.tsx', 'OwnerReportsView'],
  ['components/PublicBookingPage.tsx', 'PublicBookingPage'],
  ['components/LoyaltyStampsPage.tsx', 'LoyaltyStampsPage'],
  ['components/PlatformAdminPanel.tsx', 'PlatformAdminPanel'],
  ['components/SupportPanel.tsx', 'SupportPanel'],
  ['components/AuthCallbackScreen.tsx', 'AuthCallbackScreen'],
  ['components/ResetPasswordScreen.tsx', 'ResetPasswordScreen']
];

describe('nome estável das telas no monitoramento', () => {
  it('toda tela preguiçosa usa o invólucro nomeado com o próprio nome', () => {
    const exports = [...lazyViews.matchAll(/export const (\w+) = (\w+)\((?:'(\w+)', )?/g)]
      .filter(([, name]) => name !== 'ViewFallback' && name !== 'SectionFallback');
    expect(exports.length).toBeGreaterThan(0);
    for (const [, name, factory, displayName] of exports) {
      expect(factory, name).toBe('namedLazy');
      expect(displayName, name).toBe(name);
    }
    expect(lazyViews).toContain('NamedLazyComponent.displayName = displayName');
  });

  it('toda tela de rota direta declara o nome de exibição', () => {
    for (const [path, name] of directScreens) {
      const source = readFileSync(path, 'utf8');
      expect(source, path).toContain(`${name}.displayName = '${name}'`);
    }
  });
});
