import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Regressões da identidade pública e da Gestão (29/12/2026).
 *
 * 1. O link de selos compartilhado no WhatsApp mostrava a prévia genérica
 *    da plataforma, porque só `/book/:slug` era reescrito para a função de
 *    prévia da barbearia e `/selos/<token>` caía na SPA. Página pública do
 *    cliente veste a cara da barbearia; só a página institucional mantém a
 *    prévia da plataforma. Sem capa nem logo, nenhuma imagem genérica entra.
 * 2. O botão de subir a foto do barbeiro sumiu da Gestão na tela do
 *    celular: era um campo de arquivo cru, sem cara de botão. O controle
 *    deve ser um botão explícito, como Escolher logo/capa.
 */
const vercel = readFileSync('vercel.json', 'utf8');
const share = readFileSync('api/public-booking/_share.ts', 'utf8');
const dispatch = readFileSync('api/public-booking/[...path].ts', 'utf8');
const catalogParts = readFileSync('components/OwnerCatalogParts.tsx', 'utf8');
const barbersSection = readFileSync('components/OwnerCatalogBarbersSection.tsx', 'utf8');
const styles = readFileSync('styles.css', 'utf8');

describe('prévia pública com a cara da barbearia', () => {
  it('book e selos são reescritos para a prévia da barbearia', () => {
    expect(vercel).toContain('"/book/:slug"');
    expect(vercel).toContain('"/selos/:token"');
    expect(vercel).toContain('/api/public-booking/share?token=:token');
    expect(dispatch).toContain("segments[0] === 'selos'");
  });

  it('token dos selos só vira resumo e não entra nas meta tags', () => {
    expect(share).toContain("createHash('sha256')");
    expect(share).toContain('get_loyalty_card_by_token_hash');
    expect(share).not.toMatch(/og:url[^`]*\$\{[^}]*[Tt]oken/);
  });

  it('sem capa nem logo, a imagem genérica da plataforma não entra', () => {
    expect(share).not.toContain("|| `${origin}/og-image.png`");
    expect(share).toContain('if (!meta.image)');
  });

  it('rota de barbearia nunca devolve a prévia da plataforma', () => {
    // Token inválido/expirado, slug inexistente ou falha de consulta
    // caem na prévia neutra honesta, nunca no index original com a
    // imagem e a marca do sistema.
    expect(share).toContain('injectNeutralShareMeta');
    expect(share).toContain("injectNeutralShareMeta(html, 'selos')");
    expect(share).toContain("injectNeutralShareMeta(html, 'agendamento')");
    expect(share).not.toContain('prévia da plataforma) e a SPA');
  });

  it('ícone e manifesto da plataforma não vestem página de barbearia', () => {
    expect(share).toContain('rel="manifest"');
    expect(share).toContain('rel="apple-touch-icon"');
    expect(share).toContain('apple-mobile-web-app-title');
    expect(share).toContain("image ? 'summary_large_image' : 'summary'");
  });
});

describe('botão de foto do barbeiro na Gestão', () => {
  it('controle de foto é botão explícito ligado ao upload', () => {
    expect(catalogParts).toContain('Subir foto');
    expect(catalogParts).toContain('ui-button ui-button-secondary');
    expect(catalogParts).toContain('htmlFor={`barber-photo-${barber.id}`}');
    expect(barbersSection).toContain('<BarberPhotoControl barber={barber} onUpload={onUploadBarberPhoto} />');
    // O campo oculto não pode vazar da largura da tela na Gestão.
    expect(catalogParts).toContain('ui-barber-photo-file');
    expect(styles).toContain('input[type="file"].ui-barber-photo-file');
  });
});
