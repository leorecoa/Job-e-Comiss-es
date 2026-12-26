import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigEnv, UserConfig } from 'vite';
import viteConfig from '../../vite.config';

describe('Vercel build metadata', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('injects VERCEL_GIT_COMMIT_SHA and VERCEL_ENV into client build metadata', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'vercel-preview-sha');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const factory = viteConfig as (env: ConfigEnv) => UserConfig | Promise<UserConfig>;
    const config = await factory({
      command: 'build',
      mode: 'production',
      isSsrBuild: false,
      isPreview: false
    });

    expect(config.define).toMatchObject({
      'import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA': JSON.stringify('vercel-preview-sha'),
      'import.meta.env.VITE_VERCEL_ENV': JSON.stringify('preview')
    });
  });
  it('não embute chave de servidor no pacote do cliente', async () => {
    const factory = viteConfig as (env: ConfigEnv) => UserConfig | Promise<UserConfig>;
    const config = await factory({
      command: 'build',
      mode: 'production',
      isSsrBuild: false,
      isPreview: false
    });

    expect(config.define).not.toHaveProperty('process.env.API_KEY');
    expect(config.define).not.toHaveProperty('process.env.GEMINI_API_KEY');

    const source = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(source).not.toContain('GEMINI_API_KEY');
    expect(source).not.toContain('process.env.API_KEY');
    // Prefixo vazio carregaria todas as variáveis do servidor no build.
    expect(source).toContain("loadEnv(mode, '.', 'VITE_')");
    expect(source).not.toMatch(/loadEnv\(mode, '\.', ''\)/);
  });
});
