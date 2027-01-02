import React, { useRef, useState } from 'react';
import { ExternalLink, Star } from 'lucide-react';
import type { Barbershop } from '../types';
import { Button, InlineNotice, Input, Label, Surface } from './ui';
import { getGoogleReviewsError, normalizeGoogleReviewsUrl } from '../utils/googleReviews';
import { updateBarbershopGoogleReviews } from '../services/barbershopRepository';

/**
 * Avaliações do Google na Gestão: link oficial da ficha, exibição
 * opt-in e prévia do botão que o cliente vê no agendamento público.
 * Sem nota inventada: o cliente lê as avaliações no próprio Google.
 */
export const GoogleReviewsSettings = ({ barbershop, onSave, featureAllowed }: {
  barbershop: Barbershop;
  onSave?: (input: { url: string; enabled: boolean }) => Promise<void>;
  /** Recurso no plano vigente (082); undefined antes da migração. */
  featureAllowed?: boolean;
}) => {
  const [url, setUrl] = useState(() => barbershop.googleReviewsUrl ?? '');
  const [enabled, setEnabled] = useState(() => barbershop.googleReviewsEnabled === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const pending = useRef(false);

  const previewUrl = enabled && featureAllowed !== false ? normalizeGoogleReviewsUrl(url) : null;
  const linkError = getGoogleReviewsError(url);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending.current) return;
    if (linkError) { setError(linkError); return; }
    if (enabled && featureAllowed === false) {
      setError('As avaliações do Google fazem parte dos planos Equipe e Rede. O link fica guardado; troque de plano para mostrar na página de agendamento.');
      return;
    }
    if (enabled && !normalizeGoogleReviewsUrl(url)) {
      setError('Cole o link das avaliações do Google antes de ligar a exibição.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      if (onSave) await onSave({ url: url.trim(), enabled });
      else await updateBarbershopGoogleReviews(barbershop.id, { url: url.trim(), enabled });
      setSuccess(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível salvar as avaliações do Google.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <Surface className="mt-6 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[14rem] flex-1">
          <h2 className="font-display text-xl font-bold text-foreground">Avaliações do Google</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Mostre o botão das avaliações da sua barbearia na página de agendamento.
            O cliente lê no próprio Google — nenhuma nota é inventada aqui.
          </p>
        </div>
        <span className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-[var(--accent-soft)] px-3 text-sm font-bold text-foreground">
          <Star size={16} aria-hidden="true" /> Prova social
        </span>
      </div>

      {featureAllowed === false && (
        <InlineNotice className="mt-4">
          As avaliações do Google fazem parte dos planos Equipe e Rede.
          Você pode guardar o link aqui; a exibição na página de
          agendamento volta ao trocar de plano, sem apagar nada.
        </InlineNotice>
      )}
      <form onSubmit={submit} aria-busy={saving} className="mt-5 space-y-4">
        <div>
          <Label htmlFor="google-reviews-url">Link das avaliações no Google</Label>
          <Input
            id="google-reviews-url"
            value={url}
            disabled={saving}
            inputMode="url"
            autoComplete="off"
            placeholder="https://g.page/r/.../review"
            aria-invalid={Boolean(linkError)}
            onChange={(event) => { setUrl(event.target.value); setSuccess(false); setError(null); }}
          />
          <p className="mt-2 text-sm text-muted-foreground">
            No Perfil da Empresa no Google, abra Avaliações e copie o link de compartilhar.
            Só links oficiais do Google são aceitos.
          </p>
        </div>

        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-md border border-border px-4 py-3">
          <span>
            <span className="block text-sm font-bold text-foreground">Mostrar na página de agendamento</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              Ligado, o cliente vê o botão e pode avaliar depois de agendar. Desligado, nada aparece.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Mostrar avaliações do Google na página de agendamento"
            checked={enabled}
            disabled={saving || (featureAllowed === false && !enabled)}
            onChange={(event) => { setEnabled(event.target.checked); setSuccess(false); setError(null); }}
            className="h-6 w-6 shrink-0 accent-[#1f4a38]"
          />
        </label>

        <div className="rounded-md border border-border bg-[var(--surface)] p-4" aria-label="Prévia no agendamento público">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Prévia</p>
          {previewUrl ? (
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="ui-button ui-button-secondary mt-3 min-h-11"
            >
              <Star size={16} aria-hidden="true" /> Ver avaliações no Google
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              {enabled
                ? 'Cole um link válido para ver o botão que o cliente verá.'
                : 'Desligado: nenhum botão aparece para o cliente.'}
            </p>
          )}
        </div>

        <Button type="submit" loading={saving}>Salvar avaliações do Google</Button>
        {error && <InlineNotice tone="error" role="alert">{error}</InlineNotice>}
        {success && <InlineNotice tone="success" role="status">Avaliações do Google salvas.</InlineNotice>}
      </form>
    </Surface>
  );
};
