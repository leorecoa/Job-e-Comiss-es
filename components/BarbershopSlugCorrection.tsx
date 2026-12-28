import React, { useState } from 'react';
import { correctBarbershopSlug } from '../services/barbershopRepository';
import {
  BARBERSHOP_SLUG_MAX_LENGTH, isValidBarbershopSlug, needsBarbershopSlugCorrection,
  normalizeBarbershopSlug
} from '../utils/barbershopOnboardingValidation';
import { Button, Input, Label } from './ui';

/**
 * Endereço do link público nas configurações. Endereço válido fica
 * somente leitura, para nenhum link compartilhado quebrar. Endereço
 * antigo fora da faixa de 3 a 80 caracteres ganha correção aqui,
 * porque o link público dele não abre.
 */
export const BarbershopSlugCorrection: React.FC<{ slug?: string | null }> = ({ slug }) => {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [correctedSlug, setCorrectedSlug] = useState<string | null>(null);

  const currentSlug = correctedSlug ?? slug;
  if (!currentSlug) return null;

  if (!needsBarbershopSlugCorrection(currentSlug)) {
    return (
      <div className="ui-branding-readonly rounded-md px-3 py-2 text-xs">
        Endereço do link (somente leitura): <span className="font-mono">/book/{currentSlug}</span>
      </div>
    );
  }

  const normalized = normalizeBarbershopSlug(value)
    .slice(0, BARBERSHOP_SLUG_MAX_LENGTH).replace(/-$/, '');

  const handleCorrect = async () => {
    if (!isValidBarbershopSlug(normalized) || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await correctBarbershopSlug(normalized);
      setCorrectedSlug(saved);
      setFeedback({
        tone: 'success',
        message: `Endereço corrigido. Seu link de agendamento agora é /book/${saved}.`
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: error instanceof Error
          ? error.message
          : 'Não foi possível corrigir o endereço do link. Tente novamente.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ui-owner-status-warning max-w-md rounded-md p-3 text-sm">
      <p className="font-semibold">O endereço atual do seu link não abre a página de agendamento.</p>
      <p className="mt-1">
        Ele foi criado fora do tamanho aceito hoje (3 a 80 caracteres). Escolha um novo
        endereço para o link voltar a funcionar. Nada do seu cadastro é apagado.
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
        disabled={saving || !isValidBarbershopSlug(normalized)}
        onClick={() => void handleCorrect()}
      >
        {saving ? 'Corrigindo…' : 'Corrigir endereço do link'}
      </Button>
    </div>
  );
};
