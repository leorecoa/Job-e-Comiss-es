import React from 'react';
import { createRoot } from 'react-dom/client';
import { AccountDeletionPage } from '../../components/AccountDeletionPage';
import { PrivacyPolicyPage } from '../../components/PrivacyPolicyPage';
import '../../styles.css';

export const PUBLIC_INFO_PATHS = ['/privacidade', '/excluir-conta'] as const;

export const isPublicInfoPath = (pathname: string): boolean =>
  PUBLIC_INFO_PATHS.includes(
    pathname.replace(/\/$/, '') as typeof PUBLIC_INFO_PATHS[number]
  );

/**
 * Páginas públicas de informação (privacidade e exclusão de conta):
 * montadas sem sessão, sem autenticação e sem inicializar o painel,
 * para funcionarem deslogadas e como endereço web das lojas.
 */
export function mountPublicInfoPage(pathname: string) {
  const isPrivacy = pathname.replace(/\/$/, '') === '/privacidade';
  document.title = isPrivacy
    ? 'Política de privacidade | Job & Comissões'
    : 'Excluir conta | Job & Comissões';
  const description = isPrivacy
    ? 'Como o Job & Comissões trata dados pessoais de proprietários, profissionais e clientes das barbearias.'
    : 'Como excluir sua conta do Job & Comissões dentro do sistema ou pedir a exclusão sem entrar.';
  document.querySelector('meta[name="description"]')?.setAttribute('content', description);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', description);
  const root = document.getElementById('root');
  if (!root) throw new Error('Application root unavailable');
  createRoot(root).render(
    <React.StrictMode>
      {isPrivacy ? <PrivacyPolicyPage /> : <AccountDeletionPage />}
    </React.StrictMode>
  );
  document.getElementById('splash-screen')?.remove();
}
