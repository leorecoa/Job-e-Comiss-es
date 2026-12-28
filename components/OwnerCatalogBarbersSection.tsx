import React from 'react';
import { Plus, RotateCcw, Save, Scissors, Trash2 } from 'lucide-react';
import { BarberOption } from '../types';
import { barberLimitMessage } from '../utils/subscription';
import { BarberDraftMap, BarberPhotoControl, EmptyState, OwnerCatalogPendingDelete, StatusBadge } from './OwnerCatalogParts';

type OwnerCatalogBarbersSectionProps = {
  barbers: BarberOption[];
  barberLimit: number | null;
  planName: string | null;
  hidePurchaseFlow: boolean;
  onUpgradePlan?: () => void;
  activeBarberCount: number;
  barberLimitReached: boolean;
  newBarberName: string;
  setNewBarberName: React.Dispatch<React.SetStateAction<string>>;
  handleCreateBarber: () => Promise<void>;
  isCreatingBarber: boolean;
  createBarberError: string;
  barberDrafts: BarberDraftMap;
  setBarberDrafts: React.Dispatch<React.SetStateAction<BarberDraftMap>>;
  barberErrors: Record<string, string>;
  pendingBarberId: string | null;
  onUploadBarberPhoto?: (barberId: string, file: File) => Promise<void>;
  handleSaveBarber: (barber: BarberOption) => Promise<void>;
  handleToggleBarber: (barber: BarberOption) => Promise<void>;
  setPendingDelete: React.Dispatch<React.SetStateAction<OwnerCatalogPendingDelete | null>>;
};

export const OwnerCatalogBarbersSection: React.FC<OwnerCatalogBarbersSectionProps> = ({
  barbers, barberLimit, planName, hidePurchaseFlow, onUpgradePlan, activeBarberCount,
  barberLimitReached, newBarberName, setNewBarberName, handleCreateBarber, isCreatingBarber,
  createBarberError, barberDrafts, setBarberDrafts, barberErrors, pendingBarberId,
  onUploadBarberPhoto, handleSaveBarber, handleToggleBarber, setPendingDelete
}) => (
    <div className="ui-owner-card space-y-4">
      <div className="flex items-center gap-2 text-foreground">
        <Scissors size={18} />
        <h3 className="font-bold text-foreground">Barbeiros</h3>
      </div>

      {barberLimit !== null && (
        <div className="ui-owner-empty" role="status">
          <p className="font-bold text-foreground">
            {activeBarberCount} de {barberLimit} barbeiros ativos no plano {planName || 'atual'}.
          </p>
          {barberLimitReached && (
            <>
              <p className="mt-1">{barberLimitMessage(planName, barberLimit, hidePurchaseFlow)}</p>
              {onUpgradePlan && !hidePurchaseFlow && (
                <button type="button" onClick={onUpgradePlan} className="ui-button ui-button-primary mt-3">
                  Ver planos e trocar para o Equipe
                </button>
              )}
            </>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <input
          value={newBarberName}
          onChange={(event) => setNewBarberName(event.target.value)}
          placeholder="Nome do barbeiro"
          className="ui-input flex-1"
        />
        <button
          type="button"
          onClick={handleCreateBarber}
          disabled={isCreatingBarber || barberLimitReached}
          title={barberLimitReached && barberLimit !== null ? barberLimitMessage(planName, barberLimit, hidePurchaseFlow) : undefined}
          aria-label="Adicionar barbeiro"
          className="ui-button ui-button-primary"
        >
          <Plus size={18} />
        </button>
      </div>

      {createBarberError && <p role="alert" className="ui-owner-help text-sm">{createBarberError}</p>}
      <div className="space-y-3">
        {barbers.length === 0 ? (
          <EmptyState
            title="Nenhum barbeiro cadastrado ainda."
            description="Cadastre pelo menos um barbeiro para liberar profissionais no agendamento público."
            nextStep="Use o campo acima para adicionar o primeiro barbeiro."
          />
        ) : (
          barbers.map((barber) => (
            <div key={barber.id} className="ui-owner-record-card">
              <BarberPhotoControl barber={barber} onUpload={onUploadBarberPhoto} />
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  value={barberDrafts[barber.id] || ''}
                  onChange={(event) => setBarberDrafts((prev) => ({ ...prev, [barber.id]: event.target.value }))}
                  className="ui-input flex-1"
                />
                <StatusBadge active={barber.active !== false} />
              </div>
              {barberErrors[barber.id] && <p role="alert" className="ui-owner-help mt-2 text-sm">{barberErrors[barber.id]}</p>}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveBarber(barber)}
                  disabled={pendingBarberId === barber.id}
                  className="ui-button ui-button-secondary"
                >
                  <Save size={14} />
                  Salvar
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleBarber(barber)}
                  disabled={pendingBarberId === barber.id || (barber.active === false && barberLimitReached)}
                  title={barber.active === false && barberLimitReached && barberLimit !== null ? barberLimitMessage(planName, barberLimit, hidePurchaseFlow) : undefined}
                  className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-bold disabled:opacity-50 ${
                    barber.active === false
                      ? 'ui-button ui-button-secondary'
                      : 'ui-button ui-button-danger'
                  }`}
                  >
                    <RotateCcw size={14} />
                    {barber.active === false ? 'Ativar' : 'Desativar'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDelete({ kind: 'barber', id: barber.id, name: barber.name })}
                  disabled={pendingBarberId === barber.id}
                  className="ui-button ui-button-danger"
                >
                  <Trash2 size={14} />
                  Excluir
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
);
