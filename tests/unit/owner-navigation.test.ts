import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getOwnerNavigationHash,
  getOwnerNavigationRoute,
  getOwnerPanelNavigationRoute,
  getOwnerRouteHash,
  isManagementSectionHash,
  MANAGEMENT_SECTION_HASHES,
  type OwnerNavigationRoute
} from '../../utils/ownerNavigation';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

const route = (partial: Partial<OwnerNavigationRoute>): OwnerNavigationRoute => ({
  mainSection: 'appointments',
  managementSection: '#management-public-presence',
  homeView: 'agenda',
  reportsView: 'sales',
  ...partial
});

// As seis abas do painel: item tocado, hash que ele grava e rota completa
// que atualizar a página precisa restaurar. '' (Agenda) e '#reports'
// (Vendas) são os hashes já publicados e não mudam.
const PANEL_TABS = [
  { itemId: 'today', hash: '#today', expected: route({ homeView: 'today' }) },
  { itemId: 'appointments', hash: '', expected: route({}) },
  { itemId: 'messages', hash: '#messages', expected: route({ homeView: 'messages' }) },
  { itemId: 'clients', hash: '#clients', expected: route({ mainSection: 'clients' }) },
  { itemId: 'sales', hash: '#reports', expected: route({ mainSection: 'reports' }) },
  {
    itemId: 'commissions',
    hash: '#commissions',
    expected: route({ mainSection: 'reports', reportsView: 'commissions' })
  }
] as const;

describe('owner URL navigation', () => {
  it.each(PANEL_TABS)(
    'round-trips the $itemId tab through its hash ($hash)',
    ({ itemId, hash, expected }) => {
      const panelRoute = getOwnerPanelNavigationRoute(itemId);
      expect(panelRoute).toEqual(expected);
      expect(getOwnerRouteHash(panelRoute!)).toBe(hash);
      // Atualizar a página: o hash gravado relê para a mesma rota.
      expect(getOwnerNavigationRoute(hash)).toEqual(expected);
      expect(getOwnerRouteHash(getOwnerNavigationRoute(hash))).toBe(hash);
    }
  );

  it('opens the agenda for an empty or unknown hash', () => {
    expect(getOwnerNavigationRoute('')).toEqual(route({}));
    expect(getOwnerNavigationRoute('#unknown')).toEqual(route({}));
  });

  it('keeps the reports sidebar item on sales, like the sales tab', () => {
    expect(getOwnerPanelNavigationRoute('reports')).toEqual(
      getOwnerPanelNavigationRoute('sales')
    );
  });

  it('round-trips vales through its hash', () => {
    const valesRoute = getOwnerPanelNavigationRoute('vales');
    expect(valesRoute).toEqual(route({ mainSection: 'vales' }));
    expect(getOwnerRouteHash(valesRoute!)).toBe('#vales');
    expect(getOwnerNavigationRoute('#vales')).toEqual(valesRoute);
  });

  it.each(MANAGEMENT_SECTION_HASHES)('restores management section %s', (hash) => {
    expect(isManagementSectionHash(hash)).toBe(true);
    const managementRoute = route({ mainSection: 'management', managementSection: hash });
    expect(getOwnerNavigationRoute(hash)).toEqual(managementRoute);
    expect(getOwnerRouteHash(managementRoute)).toBe(hash);
  });

  it('reopens the last management section from the management item', () => {
    const managementRoute = getOwnerPanelNavigationRoute('management', '#management-team');
    expect(managementRoute).toEqual(
      route({ mainSection: 'management', managementSection: '#management-team' })
    );
    expect(getOwnerRouteHash(managementRoute!)).toBe('#management-team');
    expect(getOwnerNavigationRoute('#management-team')).toEqual(managementRoute);
  });

  it('ignores an unknown panel item instead of navigating', () => {
    expect(getOwnerPanelNavigationRoute('unknown')).toBeNull();
  });

  it('maps every main owner section to a shareable hash', () => {
    expect(getOwnerNavigationHash('appointments')).toBe('');
    expect(getOwnerNavigationHash('appointments', undefined, { homeView: 'today' })).toBe('#today');
    expect(getOwnerNavigationHash('appointments', undefined, { homeView: 'messages' })).toBe('#messages');
    expect(getOwnerNavigationHash('clients')).toBe('#clients');
    expect(getOwnerNavigationHash('vales')).toBe('#vales');
    expect(getOwnerNavigationHash('reports')).toBe('#reports');
    expect(getOwnerNavigationHash('reports', undefined, { reportsView: 'commissions' })).toBe('#commissions');
    expect(getOwnerNavigationHash('management', '#management-team')).toBe('#management-team');
  });
});

describe('owner navigation synchronization ownership', () => {
  it('keeps hash listening and writing in useOwnerNavigation only', () => {
    const navigation = read('hooks/useOwnerNavigation.ts');
    expect(navigation).toContain("addEventListener('hashchange'");
    expect(navigation).toContain("addEventListener('popstate'");
    expect(navigation).toContain('setOwnerHomeView(route.homeView)');
    expect(navigation).toContain('setReportsView(route.reportsView)');

    const panel = read('hooks/useOwnerPanelNavigation.ts');
    expect(panel).not.toContain('useState');
    expect(panel).not.toContain('hashchange');
    expect(panel).not.toContain('location.hash');

    const tour = read('hooks/useAppTour.ts');
    expect(tour).not.toContain('setViewMode');
    expect(tour).toContain('navigateToAgenda()');
  });

  it('seeds the subviews from the initial hash so refresh restores them', () => {
    const viewState = read('hooks/useOwnerViewState.ts');
    expect(viewState).toContain('useState<OwnerHomeView>(initialOwnerNavigation.homeView)');
    expect(viewState).toContain('useState<OwnerReportsView>(initialOwnerNavigation.reportsView)');
  });
});
