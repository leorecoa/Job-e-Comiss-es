import { expect, test } from 'playwright/test';
import { build } from 'vite';
import { readFileSync } from 'node:fs';

let bundle: string;
test.beforeAll(async () => {
  // Exercise the actual JSX composition from the management section, without unrelated operational loaders.
  const app = readFileSync(new URL('../components/OwnerManagementSection.tsx', import.meta.url), 'utf8');
  const slot = app.slice(app.indexOf('commercialStateContent={'), app.indexOf('publicPresence={', app.indexOf('commercialStateContent={')));
  const output = await build({ configFile: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"development"' },
    build: { write: false, minify: false, lib: { entry: '/commercial-integration.tsx', name: 'CommercialIntegration', formats: ['iife'] } },
    plugins: [{ name: 'commercial-integration', enforce: 'pre', resolveId(id) {
      if (id.endsWith('commercial-integration.tsx')) return '/commercial-integration.tsx';
      if (id.includes('tenantCommercialRepository')) return '\0commercial-mock';
      if (id.includes('billingRepository')) return '\0billing-mock';
    },
      load(id) { if (id === '\0commercial-mock') return 'export const getTenantCommercialState=()=>new Promise((resolve,reject)=>window.requests.push({resolve,reject})); export const getTenantSubscriptionState=async()=>({status:"trialing",effectiveStatus:"trial",planCode:"essencial",planName:"Essencial",priceCents:4990,maxBarbers:2,trialEndsAt:new Date(Date.now()+86400000).toISOString(),currentPeriodEnd:null,graceUntil:null,paymentMethod:null,canCreateNewAppointments:true,evaluatedAt:new Date().toISOString()});';
        if (id === '\0billing-mock') return 'export class BillingError extends Error { constructor(code,status,message){ super(message); this.code=code; this.httpStatus=status; } } export const postBillingAction=async()=>{ throw new BillingError("BILLING_UNAVAILABLE",503,"A cobrança ainda não está ativada nesta barbearia."); }; export const getBillingHealth=async()=>null; export const billingHealthAlert=()=>null; export const getBillingHistory=async()=>null;';
        if (id === '/commercial-integration.tsx') return `
        import React from 'react'; import {createRoot} from 'react-dom/client';
        import {SettingsWorkspace} from '/components/SettingsWorkspace.tsx';
        import {TenantCommercialStateCard} from '/components/TenantCommercialStateCard.tsx';
        import {OwnerBillingPanel} from '/components/OwnerBillingPanel.tsx';
        window.requests=[]; const root=createRoot(document.getElementById('root'));
        window.renderWorkspace=({isSupabaseConfigured=true,shouldUseLocalFallback=false,isAuthLoading=false,
          authSession={role:'owner',userId:'owner',barbershopId:'tenant'},activeOwnerSection='management',
          ownerCatalogBarbers=[],refreshSubscription=()=>{},subscriptionAccess=null}={})=>root.render(
          <SettingsWorkspace ${slot} publicPresence={<button onClick={()=>window.operationalClicks++}>Operational action</button>}
            readiness={<p>Readiness</p>} team={<p>Team</p>} catalog={<p>Catalog</p>}
            activeSection="#management-team" onNavigate={()=>{}} />);
        window.operationalClicks=0;
      `; } }] });
  bundle = (Array.isArray(output) ? output[0] : output as any).output[0].code;
});

test.describe('commercial App slot and workspace integration', () => {
  test('isolates commercial errors from operations and scopes requests to active remote owners', async ({ page }) => {
      await page.setContent('<div id="root"></div>');
      await page.addScriptTag({ content: bundle });
      await page.waitForFunction(() => Boolean((window as any).renderWorkspace));
      for (const props of [{ activeOwnerSection: 'schedule' }, { shouldUseLocalFallback: true },
        { isSupabaseConfigured: false }, { isAuthLoading: true },
        { authSession: { role: 'barber', userId: 'b', barbershopId: 't' } },
        { authSession: { role: 'owner', userId: 'o', barbershopId: '' } }]) {
        await page.evaluate(props => (window as any).renderWorkspace(props), props);
        await page.getByRole('button', { name: 'Operational action' }).waitFor();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        expect(await page.evaluate(() => (window as any).requests.length)).toBe(0);
      }
      await page.evaluate(() => (window as any).renderWorkspace());
      await page.waitForFunction(() => (window as any).requests.length === 1);
      await page.getByRole('heading', { name: 'Plano da barbearia' }).waitFor();
      await page.waitForFunction(() => document.body.innerText.includes('R$ 49,90')
        && document.body.innerText.includes('Assine agora e a primeira cobrança só vem no fim do teste.'));
      await page.evaluate(() => (window as any).requests[0].reject(new Error('private SQL')));
      await page.getByText('Estado comercial indisponível', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Operational action' }).click();
      expect(await page.evaluate(() => (window as any).operationalClicks)).toBe(1);
      expect(await page.locator('body').innerText()).toContain('Catalog');
      expect(await page.locator('body').innerText()).not.toMatch(/private SQL|Não atribuído/);
      await page.getByRole('button', { name: 'Tentar novamente' }).click();
      await page.waitForFunction(() => (window as any).requests.length === 2);
      await page.evaluate(() => (window as any).renderWorkspace({ authSession: { role: 'owner', userId: 'new', barbershopId: 'new' } }));
      await page.waitForFunction(() => (window as any).requests.length === 3);
      await page.evaluate(() => (window as any).requests[1].resolve({ status: 'active', planCode: 'old', trialStartedAt: null, trialEndsAt: null, currentPeriodStart: null, currentPeriodEnd: null }));
      expect(await page.locator('body').innerText()).not.toContain('Código do plano: old');
  });
});

