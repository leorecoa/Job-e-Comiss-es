import React from 'react';
import { Package, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { Service } from '../types';
import { EmptyState, OwnerCatalogPendingDelete, ServiceDraftMap, StatusBadge } from './OwnerCatalogParts';

type OwnerCatalogServicesSectionProps = {
  services: Service[];
  newServiceName: string;
  setNewServiceName: React.Dispatch<React.SetStateAction<string>>;
  newServicePrice: string;
  setNewServicePrice: React.Dispatch<React.SetStateAction<string>>;
  newServiceDuration: string;
  setNewServiceDuration: React.Dispatch<React.SetStateAction<string>>;
  newServiceCommission: string;
  setNewServiceCommission: React.Dispatch<React.SetStateAction<string>>;
  handleCreateService: () => Promise<void>;
  isCreatingService: boolean;
  createServiceError: string;
  serviceDrafts: ServiceDraftMap;
  setServiceDrafts: React.Dispatch<React.SetStateAction<ServiceDraftMap>>;
  serviceErrors: Record<string, string>;
  pendingServiceId: string | null;
  handleSaveService: (service: Service) => Promise<void>;
  handleToggleService: (service: Service) => Promise<void>;
  setPendingDelete: React.Dispatch<React.SetStateAction<OwnerCatalogPendingDelete | null>>;
};

export const OwnerCatalogServicesSection: React.FC<OwnerCatalogServicesSectionProps> = ({
  services, newServiceName, setNewServiceName, newServicePrice, setNewServicePrice,
  newServiceDuration, setNewServiceDuration, newServiceCommission, setNewServiceCommission,
  handleCreateService, isCreatingService, createServiceError, serviceDrafts, setServiceDrafts,
  serviceErrors, pendingServiceId, handleSaveService, handleToggleService, setPendingDelete
}) => (
    <div className="ui-owner-card space-y-4">
      <div className="flex items-center gap-2 text-foreground">
        <Package size={18} />
        <h3 className="font-bold text-foreground">Serviços</h3>
      </div>

      <div className="grid gap-2 md:grid-cols-[1.4fr_0.75fr_0.75fr_0.75fr_auto]">
        <input
          value={newServiceName}
          onChange={(event) => setNewServiceName(event.target.value)}
          placeholder="Nome do serviço"
          className="ui-input"
        />
        <input
          value={newServicePrice}
          onChange={(event) => setNewServicePrice(event.target.value)}
          placeholder="Valor (ex.: 35,00)"
          type="text"
          inputMode="decimal"
          aria-label="Valor do novo serviço"
          className="ui-input"
        />
        <input
          value={newServiceDuration}
          onChange={(event) => setNewServiceDuration(event.target.value)}
          placeholder="Min (5 a 480)"
          type="number"
          min="5"
          max="480"
          step="1"
          className="ui-input"
        />
        <input
          value={newServiceCommission}
          onChange={(event) => setNewServiceCommission(event.target.value)}
          placeholder="% comissão"
          type="text"
          inputMode="decimal"
          aria-label="Comissão do novo serviço em percentual"
          className="ui-input"
        />
        <button
          type="button"
          onClick={handleCreateService}
          disabled={isCreatingService}
          className="ui-button ui-button-primary"
        >
          <Plus size={18} />
        </button>
      </div>

      {createServiceError && <p role="alert" className="ui-owner-help text-sm">{createServiceError}</p>}
      <div className="space-y-3">
        {services.length === 0 ? (
          <EmptyState
            title="Nenhum serviço cadastrado ainda."
            description="Cadastre pelo menos um serviço com valor e duração para permitir agendamentos."
            nextStep="Use os campos acima para criar o primeiro serviço."
          />
        ) : (
          services.map((service) => {
            const draft = serviceDrafts[service.id] || {
              name: service.name,
              price: String(service.price).replace('.', ','),
              durationMinutes: String(service.durationMinutes),
              commissionRate: service.commissionRate === undefined ? '' : String(service.commissionRate).replace('.', ',')
            };

            return (
              <div key={service.id} className="ui-owner-record-card">
                <div className="grid gap-2 md:grid-cols-[1.35fr_0.8fr_0.8fr_0.8fr]">
                  <input
                    value={draft.name}
                    onChange={(event) => setServiceDrafts((prev) => ({
                      ...prev,
                      [service.id]: { ...draft, name: event.target.value }
                    }))}
                    className="ui-input"
                  />
                  <input
                    aria-label={`Valor de ${service.name}`}
                    value={draft.price}
                    onChange={(event) => setServiceDrafts((prev) => ({
                      ...prev,
                      [service.id]: { ...draft, price: event.target.value }
                    }))}
                    type="text"
                    inputMode="decimal"
                    placeholder="35,00"
                    className="ui-input"
                  />
                  <input
                    aria-label={`Duração de ${service.name} em minutos`}
                    value={draft.durationMinutes}
                    onChange={(event) => setServiceDrafts((prev) => ({
                      ...prev,
                      [service.id]: { ...draft, durationMinutes: event.target.value }
                    }))}
                    type="number"
                    min="5"
                    max="480"
                    step="1"
                    className="ui-input"
                  />
                  <input
                    aria-label={`Comissão de ${service.name} em percentual`}
                    placeholder="% (vazio = sem taxa)"
                    value={draft.commissionRate}
                    onChange={(event) => setServiceDrafts((prev) => ({
                      ...prev,
                      [service.id]: { ...draft, commissionRate: event.target.value }
                    }))}
                    type="text"
                    inputMode="decimal"
                    className="ui-input"
                  />
                </div>
                {serviceErrors[service.id] && <p role="alert" className="ui-owner-help mt-2 text-sm">{serviceErrors[service.id]}</p>}

                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <StatusBadge active={service.active !== false} />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveService(service)}
                      disabled={pendingServiceId === service.id}
                      className="ui-button ui-button-secondary"
                    >
                      <Save size={14} />
                      Salvar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleService(service)}
                      disabled={pendingServiceId === service.id}
                      className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-bold disabled:opacity-50 ${
                        service.active === false
                          ? 'ui-button ui-button-secondary'
                          : 'ui-button ui-button-danger'
                      }`}
                    >
                      <RotateCcw size={14} />
                      {service.active === false ? 'Ativar' : 'Desativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete({ kind: 'service', id: service.id, name: service.name })}
                      disabled={pendingServiceId === service.id}
                      className="ui-button ui-button-danger"
                    >
                      <Trash2 size={14} />
                      Excluir
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
);
