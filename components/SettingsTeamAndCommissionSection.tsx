import React, { type Dispatch, type SetStateAction } from 'react';
import { AppSettings } from '../types';
import { Users, Trash2, Plus } from 'lucide-react';

interface SettingsTeamAndCommissionSectionProps {
  formData: AppSettings;
  manageCatalogRemotely: boolean;
  handleChange: (field: keyof AppSettings, value: string | number) => void;
  newBarberName: string;
  setNewBarberName: Dispatch<SetStateAction<string>>;
  handleAddBarber: () => void;
  handleRemoveBarber: (barberId: string) => void;
}

export const SettingsTeamAndCommissionSection: React.FC<SettingsTeamAndCommissionSectionProps> = ({
  formData,
  manageCatalogRemotely,
  handleChange,
  newBarberName,
  setNewBarberName,
  handleAddBarber,
  handleRemoveBarber
}) => (
  <>
          {/* Local barber management for development/demo fallback. Supabase tenants use OwnerCatalogManager. */}
          {!manageCatalogRemotely && (
            <div className="p-4 rounded-md border border-border bg-surface space-y-3">
              <div className="flex items-center gap-2 text-[#1f4a38] mb-2">
                <Users size={18} />
                <h3 className="font-bold text-sm">Equipe</h3>
              </div>

              <div className="space-y-2">
                {(formData.barbers || []).map((barber) => (
                  <div
                    key={barber.id}
                    className="ui-owner-record-card flex items-center justify-between rounded-md p-2"
                  >
                    <span className="text-sm text-foreground">{barber.name}</span>

                    <button
                      type="button"
                      onClick={() => handleRemoveBarber(barber.id)}
                      className="text-[#b3261e] hover:text-[#b3261e]"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {(formData.barbers?.length || 0) < 4 ? (
                <div className="flex gap-2 mt-2">
                  <input
                    id="settings-new-barber-name"
                    name="newBarberName"
                    type="text"
                    value={newBarberName}
                    onChange={(e) => setNewBarberName(e.target.value)}
                    placeholder="Nome do Barbeiro"
                    className="ui-input flex-1 text-sm"
                  />

                  <button
                    type="button"
                    onClick={handleAddBarber}
                    className="ui-button ui-button-primary"
                  >
                    <Plus size={18} />
                  </button>
                </div>
              ) : (
                <p className="text-center text-xs text-muted-foreground">Limite de 4 barbeiros atingido.</p>
              )}
            </div>
          )}

          {!manageCatalogRemotely && (
          <div className="mt-2">
            <div>
              <label htmlFor="settings-commission-rate" className="ui-label mb-1 block">
                Comissão Serviços (%)
              </label>
              <input
                id="settings-commission-rate"
                name="commissionRate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={formData.commissionRate}
                onChange={(e) => handleChange('commissionRate', e.target.value)}
                className="ui-input w-full"
              />
            </div>

            <p className="mt-1 text-xs text-muted-foreground">
              A comissão se aplica estritamente a serviços. Produtos não geram comissão.
            </p>
          </div>
          )}
  </>
);
