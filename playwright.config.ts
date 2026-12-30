import { defineConfig } from 'playwright/test';

const PORT = 4173;
const HOST = '127.0.0.1';
const BASE_URL = `http://${HOST}:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  globalTeardown: './e2e/global-teardown.ts',
  testMatch: '**/*.e2e.ts',
  // Esperas com folga para execução sob carga: telas de Gestão e agenda
  // carregam dados simulados e a asserção curta falhava sem defeito.
  timeout: 45_000,
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  workers: 1,
  // Fluxos críticos rodam em série sob carga variável: uma repetição no
  // CI separa oscilação de ambiente de defeito, que falha nas duas.
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  webServer: {
    command: `npm run dev -- --host ${HOST} --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: true,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: 'https://e2e.supabase.test',
      VITE_SUPABASE_ANON_KEY: 'e2e-anon-key',
      VITE_TURNSTILE_SITE_KEY: 'e2e-turnstile-site-key'
    }
  }
});
