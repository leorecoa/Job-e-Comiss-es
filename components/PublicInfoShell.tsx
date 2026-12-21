import React from 'react';

/**
 * Canal de contato publicado do produto. É o mesmo WhatsApp comercial da
 * apresentação pública; não existe caixa de e-mail de atendimento, e o
 * endereço de envio dos e-mails automáticos não recebe respostas.
 */
export const PUBLIC_CONTACT_WHATSAPP_URL = `https://wa.me/5581989064910?text=${encodeURIComponent(
  'Olá! Preciso de ajuda com minha conta no Job & Comissões.'
)}`;

export const PUBLIC_DELETION_WHATSAPP_URL = `https://wa.me/5581989064910?text=${encodeURIComponent(
  'Olá! Quero pedir a exclusão da minha conta no Job & Comissões. Meu e-mail de acesso é: '
)}`;

/**
 * Moldura das páginas públicas de informação (privacidade e exclusão de
 * conta): sem login, sem sessão e sem inicializar o painel. Identidade
 * grafite/dourado, leitura confortável no celular e links cruzados.
 */
export const PublicInfoShell: React.FC<{
  eyebrow: string;
  title: string;
  lead: string;
  updatedAt: string;
  children: React.ReactNode;
}> = ({ eyebrow, title, lead, updatedAt, children }) => (
  <div className="min-h-screen bg-[var(--color-background)] font-sans text-foreground">
    <a
      href="#conteudo"
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-lg focus:bg-[var(--color-surface)] focus:p-3"
    >
      Ir para o conteúdo
    </a>
    <header className="border-b border-[var(--color-border)]">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-5 py-4">
        <a href="/" className="flex min-h-11 items-center gap-2 font-semibold" aria-label="Job & Comissões, início">
          <img src="/brand-mark.svg" width="34" height="34" alt="" />
          <span>
            Job <span className="text-[var(--color-warning)]">&</span> Comissões
          </span>
        </a>
        <nav aria-label="Páginas públicas" className="flex flex-wrap gap-x-5">
          <a href="/privacidade" className="flex min-h-11 items-center underline-offset-4 hover:underline">
            Privacidade
          </a>
          <a href="/excluir-conta" className="flex min-h-11 items-center underline-offset-4 hover:underline">
            Excluir conta
          </a>
        </nav>
      </div>
    </header>

    <main id="conteudo" className="mx-auto w-full max-w-3xl px-5 pb-16 pt-10">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--color-warning)]">
        {eyebrow}
      </p>
      <h1 className="mt-3 font-display text-4xl font-bold leading-tight">
        {title}
      </h1>
      <p className="mt-4 text-base leading-relaxed text-[var(--color-muted)]">
        {lead}
      </p>
      <p className="mt-3 text-sm text-[var(--color-muted)]">
        Última atualização: {updatedAt}.
      </p>
      <div className="mt-10 space-y-10">{children}</div>
    </main>

    <footer className="border-t border-[var(--color-border)]">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-[var(--color-muted)]">
        <span>
          <strong className="text-foreground">Job & Comissões</strong> — gestão
          para a rotina real da barbearia.
        </span>
        <span className="flex flex-wrap gap-x-5">
          <a href="/privacidade" className="flex min-h-11 items-center underline-offset-4 hover:underline">
            Política de privacidade
          </a>
          <a href="/excluir-conta" className="flex min-h-11 items-center underline-offset-4 hover:underline">
            Excluir conta
          </a>
        </span>
      </div>
    </footer>
  </div>
);

export const PublicInfoSection: React.FC<{
  title: string;
  children: React.ReactNode;
}> = ({ title, children }) => (
  <section aria-label={title}>
    <h2 className="font-display text-2xl font-bold">{title}</h2>
    <div className="mt-3 space-y-3 text-base leading-relaxed text-foreground">
      {children}
    </div>
  </section>
);

export const PublicInfoList: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="list-disc space-y-2 pl-5">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);
