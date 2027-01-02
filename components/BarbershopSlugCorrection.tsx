import React, { useState } from 'react';
import { changeBarbershopSlug } from '../services/barbershopRepository';
import {
  BARBERSHOP_SLUG_MAX_LENGTH, isReservedBarbershopSlug, isValidBarbershopSlug,
  needsBarbershopSlugCorrection, normalizeBarbershopSlug
} from '../utils/barbershopOnboardingValidation';
import { Button, Input, Label } from './ui';

/**
 * Endereço do link público nas configurações. O dono pode trocar o
 * nome do link; o endereço anterior continua abrindo e aponta para o
 * atual, então link já compartilhado não quebra.
 */
export const BarbershopSlugCorrection: React.FC<{ slug?: string | null }> = ({ slug }) => {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [savedSlug, setSavedSlug] = useState<string | null>(null);

  const currentSlug = savedSlug ?? slug;
  if (!currentSlug) return null;

  const needsCorrection = needsBarbershopSlugCorrection(currentSlug);
  const normalized = normalizeBarbershopSlug(value)
    .slice(0, BARBERSHOP_SLUG_MAX_LENGTH).replace(/-$/, '');
  const reserved = normalized.length > 0 && isReservedBarbershopSlug(normalized);
  const canSave = !saving
    && isValidBarbershopSlug(normalized)
    && normalized !== currentSlug.toLowerCase();

  const handleChange = async () => {
    if (!canSave) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await changeBarbershopSlug(normalized);
      setSavedSlug(saved);
      setValue('');
      setFeedback({
        tone: 'success',
        message: `Endereço atualizado. Seu link de agendamento agora é /book/${saved}. O link anterior continua abrindo.`
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: error instanceof Error
          ? error.message
          : 'Não foi possível trocar o endereço do link. Tente novamente.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`${needsCorrection ? 'ui-owner-status-warning' : 'ui-branding-readonly'} max-w-md rounded-md p-3 text-sm`}>
      <p className="font-semibold">
        {needsCorrection
          ? 'O endereço atual do seu link não abre a página de agendamento.'
          : 'Endereço do link de agendamento'}
      </p>
      <p className="mt-1">
        Atual: <span className="font-mono">/book/{currentSlug}</span>
      </p>
      <p className="ui-owner-help mt-1 text-xs">
        {needsCorrection
          ? 'Ele foi criado fora do tamanho aceito hoje (3 a 80 caracteres). Escolha um novo endereço para o link voltar a funcionar. Nada do seu cadastro é apagado.'
          : 'Você pode trocar o nome do link. O endereço anterior continua abrindo e aponta para o novo.'}
      </p>
      <div className="ui-field mt-3">
        <Label htmlFor="barbershop-slug-correction">Novo endereço do link</Label>
        <Input
          id="barbershop-slug-correction"
          value={value}
          maxLength={BARBERSHOP_SLUG_MAX_LENGTH}
          placeholder="barbearia-do-ze"
          aria-describedby={feedback ? 'barbershop-slug-correction-feedback' : undefined}
          onChange={(event) => setValue(event.target.value)}
        />
        {normalized && (
          <p className="ui-owner-help mt-1 text-xs">Seu link vai ficar assim: /book/{normalized}</p>
        )}
        {reserved && (
          <p className="mt-1 text-xs font-semibold" role="alert">
            Este endereço é reservado pelo sistema. Escolha outro.
          </p>
        )}
      </div>
      {feedback && (
        <p
          id="barbershop-slug-correction-feedback"
          role={feedback.tone === 'success' ? 'status' : 'alert'}
          className="mt-2 font-semibold"
        >
          {feedback.message}
        </p>
      )}
      <Button
        type="button"
        className="mt-3"
        loading={saving}
        disabled={!canSave}
        onClick={() => void handleChange()}
      >
        {saving ? 'Salvando…' : 'Salvar novo endereço'}
      </Button>
    </div>
  );
};
