import React, { useRef, useState, useEffect } from 'react';
import { X, DollarSign, ChevronDown } from 'lucide-react';
import { AppSettings, ValeFormData } from '../types';
import { parseBrazilianAmount } from '../utils/commissionPayments';

interface AddValeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (valeData: ValeFormData) => Promise<boolean> | boolean | void;
  settings?: AppSettings;
  remoteMode?: boolean;
}

export const AddValeModal: React.FC<AddValeModalProps> = ({
  isOpen, onClose, onAdd, settings, remoteMode = false
}) => {
  const barbers = settings?.barbers ?? [];
  const [barberSelection, setBarberSelection] = useState('');
  const [value, setValue] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setBarberSelection(barbers.length > 0 ? barbers[0].id : '');
      setValue('');
      setDescription('');
      setFormError('');
      setSubmitting(false);
      submittingRef.current = false;
    }
    // A seleção inicial usa a equipe carregada na abertura do modal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    const numericValue = parseBrazilianAmount(value);

    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      setFormError('Informe um valor de vale maior que zero.');
      return;
    }

    const selectedBarber = barbers.find((barberOption) => barberOption.id === barberSelection);
    if (remoteMode && !selectedBarber) {
      setFormError('Cadastre um profissional ativo para registrar o vale.');
      return;
    }
    if (!selectedBarber && !barberSelection.trim()) {
      setFormError('Informe quem está retirando o vale.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFormError('');
    try {
      const saved = await onAdd({
        barberId: selectedBarber?.id,
        barberName: selectedBarber?.name ?? barberSelection.trim(),
        value: numericValue,
        description: description || 'Adiantamento'
      });
      if (saved === false) {
        setFormError('Não foi possível registrar o vale. Confira os dados e tente novamente.');
        return;
      }
      onClose();
    } catch {
      setFormError('Não foi possível registrar o vale. Tente novamente.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="ui-modal rounded-md w-full max-w-md">
        <div className="ui-modal-header flex justify-between items-center p-6">
          <h2 className="text-xl font-bold font-display">Registrar Vale</h2>
          <button onClick={onClose} className="ui-modal-close" disabled={submitting}>
            <X size={24} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="ui-label block mb-1">Barbeiro</label>
             {barbers.length > 0 ? (
                 <div className="relative">
                    <select
                        required
                        value={barberSelection}
                        onChange={(e) => setBarberSelection(e.target.value)}
                        className="ui-input appearance-none"
                        disabled={submitting}
                    >
                       {barbers.map((barberOption) => (
  <option key={barberOption.id} value={barberOption.id}>
    {barberOption.name}
  </option>
))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
                 </div>
            ) : remoteMode ? (
                <p className="text-sm text-muted-foreground">
                  Cadastre um profissional ativo em Gestão para registrar vales.
                </p>
            ) : (
                <input
                required
                type="text"
                maxLength={80}
                value={barberSelection}
                onChange={(e) => setBarberSelection(e.target.value)}
                className="ui-input"
                placeholder="Quem está retirando?"
                disabled={submitting}
                />
            )}
          </div>

          <div>
            <label className="ui-label block mb-1">Valor (R$)</label>
            <input
              required
              type="text"
              inputMode="decimal"
              maxLength={15}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="ui-input"
              placeholder="0,00"
              disabled={submitting}
            />
          </div>

          <div>
            <label className="ui-label block mb-1">Descrição (Opcional)</label>
            <input
              type="text"
              maxLength={200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="ui-input"
              placeholder="Ex: Almoço, Adiantamento"
              disabled={submitting}
            />
          </div>

          <div className="pt-4">
            {formError && (
              <p className="text-[#b3261e] text-xs font-medium mb-3 text-center">
                {formError}
              </p>
            )}
            <button
              type="submit"
              className="ui-button ui-button-destructive w-full"
              disabled={submitting || (remoteMode && barbers.length === 0)}
            >
              <DollarSign size={20} />
              {submitting ? 'Registrando…' : 'Confirmar Retirada'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
