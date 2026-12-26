import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // Só variáveis públicas (prefixo VITE_) entram no ambiente do cliente:
  // segredo de servidor nunca é carregado nem embutido no pacote do navegador.
  const env = loadEnv(mode, '.', 'VITE_');
  const vercelCommitSha = process.env.VERCEL_GIT_COMMIT_SHA || env.VITE_VERCEL_GIT_COMMIT_SHA || '';
  const vercelEnvironment = process.env.VERCEL_ENV || env.VITE_VERCEL_ENV || '';

  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [
      react(),
      tailwindcss()
    ],
    define: {
      'import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA': JSON.stringify(vercelCommitSha),
      'import.meta.env.VITE_VERCEL_ENV': JSON.stringify(vercelEnvironment)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
