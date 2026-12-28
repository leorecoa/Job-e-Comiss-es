import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { BarberOption } from '../types';
import { BarberPhoto } from './BarberPhoto';
import { validateBarberPhoto } from '../services/barberPhoto';

export type BarberDraftMap = Record<string, string>;
export type ServiceDraftMap = Record<string, { name: string; price: string; durationMinutes: string; commissionRate: string }>;
export type OwnerCatalogPendingDelete =
  { kind: 'barber'; id: string; name: string } | { kind: 'service'; id: string; name: string };

export const BarberPhotoControl: React.FC<{
  barber: BarberOption;
  onUpload?: (barberId: string, file: File) => Promise<void>;
}> = ({ barber, onUpload }) => {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const uploading = React.useRef(false);
  return (
    <div className="mb-3 space-y-2">
      <BarberPhoto barber={barber} />
      <label className="block text-sm font-bold text-foreground" htmlFor={`barber-photo-${barber.id}`}>
        {barber.photoPath ? 'Alterar foto' : 'Adicionar foto'} de {barber.name}
      </label>
      <input id={`barber-photo-${barber.id}`} type="file" accept="image/png,image/jpeg,image/webp"
        className="ui-input min-h-11 w-full" disabled={!onUpload || pending}
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file || !onUpload || uploading.current) return;
          uploading.current = true;
          setPending(true);
          setMessage('');
          try {
            validateBarberPhoto(file);
            await onUpload(barber.id, file);
            setMessage('Foto salva.');
          } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Não foi possível salvar a foto. Tente novamente.');
          } finally {
            uploading.current = false;
            setPending(false);
          }
        }} />
      <p className="ui-owner-help text-sm">{onUpload ? 'PNG, JPEG ou WebP, até 5 MB.' : 'Fotos disponíveis somente no modo conectado.'}</p>
      <p role="status" aria-live="polite" className="text-sm text-foreground">{pending ? 'Salvando foto...' : message}</p>
    </div>
  );
};

export const SummaryPill: React.FC<{ label: string; value: string; icon: React.ReactNode }> = ({ label, value, icon }) => (
  <div className="ui-owner-counter">
    <div className="ui-owner-warning mb-2">{icon}</div>
    <p className="text-lg font-bold text-foreground">{value}</p>
    <p className="text-xs uppercase tracking-widest text-muted-foreground">{label}</p>
  </div>
);

export const StatusBadge: React.FC<{ active: boolean }> = ({ active }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
    active
      ? 'ui-owner-status-success'
      : 'ui-owner-status-warning'
  }`}>
    <CheckCircle2 size={12} />
    {active ? 'Ativo' : 'Inativo'}
  </span>
);

export const EmptyState: React.FC<{ title: string; description: string; nextStep?: string }> = ({ title, description, nextStep }) => (
  <div className="ui-owner-empty">
    <p className="font-bold text-foreground">{title}</p>
    <p className="mt-1">{description}</p>
    {nextStep && <p className="ui-owner-pending-copy mt-2 text-xs font-bold uppercase tracking-widest">{nextStep}</p>}
  </div>
);
