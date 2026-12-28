import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Package, Plus, RotateCcw, Save, Scissors, Trash2 } from 'lucide-react';
import { BarberOption, Service } from '../types';
import { BarberPhoto } from './BarberPhoto';
import { validateBarberPhoto } from '../services/barberPhoto';
import { barberLimitMessage } from '../utils/subscription';
import { isPlayStoreAppSession } from '../utils/appRuntime';
import {
  duplicateBarberNameMessage,
  duplicateServiceNameMessage,
  findDuplicateCatalogName,
  parseCatalogCommission,
  parseCatalogDuration,
  parseCatalogPrice
} from '../utils/catalogValidation';
import { ConfirmDialog } from './ui';

type OwnerCatalogManagerProps = {
  barbers: BarberOption[];
  services: Service[];
  loading?: boolean;
  error?: string | null;
  onCreateBarber: (name: string) => Promise<boolean | void> | boolean | void;
  onUpdateBarber: (barberId: string, patch: { name?: string; active?: boolean }) => Promise<boolean | void> | boolean | void;
  onRemoveBarber: (barberId: string) => Promise<boolean | void> | boolean | void;
  onUploadBarberPhoto?: (barberId: string, file: File) => Promise<void>;
  /** Limite de barbeiros ativos do plano (E3); null/ausente = sem limite (grandfather). */
  barberLimit?: number | null;
  planName?: string | null;
  onUpgradePlan?: () => void;
  /** Aplicativo Android: limite apenas informativo, sem condução a troca de plano. */
  hidePurchaseFlow?: boolean;
  onCreateService: (input: { name: string; price: number; durationMinutes: number; commissionRate?: number | null }) => Promise<boolean | void> | boolean | void;
  onUpdateService: (serviceId: string, patch: { name?: string; price?: number; durationMinutes?: number; commissionRate?: number | null; active?: boolean }) => Promise<boolean | void> | boolean | void;
  onRemoveService: (serviceId: string) => Promise<boolean | void> | boolean | void;
};

type BarberDraftMap = Record<string, string>;
type ServiceDraftMap = Record<string, { name: string; price: string; durationMinutes: string; commissionRate: string }>;

export const getOwnerCatalogPublicSnapshot = (barbers: BarberOption[], services: Service[]) => ({
  barbers: barbers.filter((barber) => barber.active !== false),
  services: services.filter((service) => service.active !== false)
});

export const OwnerCatalogManager: React.FC<OwnerCatalogManagerProps> = ({
  barbers,
  services,
  loading = false,
  error = null,
  onCreateBarber,
  onUpdateBarber,
  onRemoveBarber,
  onUploadBarberPhoto,
  barberLimit = null,
  planName = null,
  onUpgradePlan,
  hidePurchaseFlow = isPlayStoreAppSession(),
  onCreateService,
  onUpdateService,
  onRemoveService
}) => {
  const [newBarberName, setNewBarberName] = useState('');
  const [newServiceName, setNewServiceName] = useState('');
  const [newServicePrice, setNewServicePrice] = useState('');
  const [newServiceDuration, setNewServiceDuration] = useState('30');
  const [newServiceCommission, setNewServiceCommission] = useState('50');
  const [pendingBarberId, setPendingBarberId] = useState<string | null>(null);
  const [pendingServiceId, setPendingServiceId] = useState<string | null>(null);
  const [isCreatingBarber, setCreatingBarber] = useState(false);
  const [isCreatingService, setCreatingService] = useState(false);
  const [barberDrafts, setBarberDrafts] = useState<BarberDraftMap>({});
  const [serviceDrafts, setServiceDrafts] = useState<ServiceDraftMap>({});
  const [createBarberError, setCreateBarberError] = useState('');
  const [createServiceError, setCreateServiceError] = useState('');
  const [serviceErrors, setServiceErrors] = useState<Record<string, string>>({});
  const [barberErrors, setBarberErrors] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<
    { kind: 'barber'; id: string; name: string } | { kind: 'service'; id: string; name: string } | null
  >(null);

  // Rascunho digitado não é apagado quando a lista recarrega: só campos
  // ainda iguais ao valor salvo acompanham o servidor.
  useEffect(() => {
    setBarberDrafts((prev) => Object.fromEntries(barbers.map((barber) => [
      barber.id,
      prev[barber.id] !== undefined && prev[barber.id] !== barber.name ? prev[barber.id] : barber.name
    ])));
  }, [barbers]);

  useEffect(() => {
    setServiceDrafts((prev) => Object.fromEntries(services.map((service) => {
      const saved = {
        name: service.name,
        price: String(service.price).replace('.', ','),
        durationMinutes: String(service.durationMinutes),
        commissionRate: service.commissionRate === undefined ? '' : String(service.commissionRate).replace('.', ',')
      };
      const draft = prev[service.id];
      const dirty = draft && (draft.name !== saved.name || draft.price !== saved.price
        || draft.durationMinutes !== saved.durationMinutes || draft.commissionRate !== saved.commissionRate);
      return [service.id, dirty ? draft : saved];
    })));
  }, [services]);

  const activeSnapshot = useMemo(
    () => getOwnerCatalogPublicSnapshot(barbers, services),
    [barbers, services]
  );

  const activeBarberCount = activeSnapshot.barbers.length;
  const barberLimitReached = barberLimit !== null && activeBarberCount >= barberLimit;

  const handleCreateBarber = async () => {
    const trimmedName = newBarberName.trim();
    if (barberLimitReached) return;
    if (!trimmedName) {
      setCreateBarberError('Informe o nome do barbeiro.');
      return;
    }
    if (findDuplicateCatalogName(barbers, trimmedName)) {
      setCreateBarberError(duplicateBarberNameMessage(trimmedName));
      return;
    }
    setCreateBarberError('');
    setCreatingBarber(true);
    try {
      const created = await onCreateBarber(trimmedName);
      // Formulário só limpa quando o cadastro realmente salvou.
      if (created !== false) setNewBarberName('');
    } finally {
      setCreatingBarber(false);
    }
  };

  const handleCreateService = async () => {
    const trimmedName = newServiceName.trim();
    if (!trimmedName) {
      setCreateServiceError('Informe o nome do serviço.');
      return;
    }
    if (findDuplicateCatalogName(services, trimmedName)) {
      setCreateServiceError(duplicateServiceNameMessage(trimmedName));
      return;
    }
    const price = parseCatalogPrice(newServicePrice);
    if (price.ok === false) { setCreateServiceError(price.error); return; }
    const duration = parseCatalogDuration(newServiceDuration);
    if (duration.ok === false) { setCreateServiceError(duration.error); return; }
    const commission = parseCatalogCommission(newServiceCommission);
    if (commission.ok === false) { setCreateServiceError(commission.error); return; }
    setCreateServiceError('');
    setCreatingService(true);
    try {
      const created = await onCreateService({
        name: trimmedName,
        price: price.value,
        durationMinutes: duration.value,
        commissionRate: commission.value
      });
      if (created !== false) {
        setNewServiceName('');
        setNewServicePrice('');
        setNewServiceDuration('30');
        setNewServiceCommission('50');
      }
    } finally {
      setCreatingService(false);
    }
  };

  const handleSaveService = async (service: Service) => {
    const draft = serviceDrafts[service.id];
    if (!draft) return;
    const name = draft.name.trim();
    const fail = (message: string) => setServiceErrors((prev) => ({ ...prev, [service.id]: message }));
    if (!name) { fail('Informe o nome do serviço.'); return; }
    if (findDuplicateCatalogName(services, name, service.id)) {
      fail(duplicateServiceNameMessage(name));
      return;
    }
    const price = parseCatalogPrice(draft.price);
    if (price.ok === false) { fail(price.error); return; }
    const duration = parseCatalogDuration(draft.durationMinutes);
    if (duration.ok === false) { fail(duration.error); return; }
    const commission = parseCatalogCommission(draft.commissionRate);
    if (commission.ok === false) { fail(commission.error); return; }
    setServiceErrors((prev) => ({ ...prev, [service.id]: '' }));
    setPendingServiceId(service.id);
    try {
      await onUpdateService(service.id, {
        name,
        price: price.value,
        durationMinutes: duration.value,
        // Vazio com taxa salva limpa a taxa; vazio sem taxa preserva a ausência.
        commissionRate: commission.value
      });
    } finally {
      setPendingServiceId(null);
    }
  };

  return (
    <section id="owner-catalog-manager" className="ui-owner-panel mb-6 scroll-mt-24">
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="ui-owner-warning text-xs font-bold uppercase tracking-widest">Operação</p>
          <h2 className="font-display text-2xl font-bold text-foreground">Catálogo operacional</h2>
          <p className="ui-owner-help mt-1">Cadastre equipe e serviços da sua própria barbearia. Itens com histórico são desativados para preservar agendamentos antigos.</p>
        </div>

        <div className="grid grid-cols-2 gap-3 md:w-[320px]">
          <SummaryPill label="Barbeiros ativos" value={activeSnapshot.barbers.length.toString()} icon={<Scissors size={16} />} />
          <SummaryPill label="Serviços ativos" value={activeSnapshot.services.length.toString()} icon={<Package size={16} />} />
        </div>
      </div>

      {error && (
        <div className="ui-owner-status-error mb-4 rounded-md px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="ui-owner-empty">
          Carregando catálogo da barbearia...
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[0.82fr_1.18fr]">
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
                        onClick={async () => {
                          const name = (barberDrafts[barber.id] || '').trim();
                          if (!name) {
                            setBarberErrors((prev) => ({ ...prev, [barber.id]: 'Informe o nome do barbeiro.' }));
                            return;
                          }
                          if (findDuplicateCatalogName(barbers, name, barber.id)) {
                            setBarberErrors((prev) => ({ ...prev, [barber.id]: duplicateBarberNameMessage(name) }));
                            return;
                          }
                          setBarberErrors((prev) => ({ ...prev, [barber.id]: '' }));
                          setPendingBarberId(barber.id);
                          try {
                            await onUpdateBarber(barber.id, { name });
                          } finally {
                            setPendingBarberId(null);
                          }
                        }}
                        disabled={pendingBarberId === barber.id}
                        className="ui-button ui-button-secondary"
                      >
                        <Save size={14} />
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setPendingBarberId(barber.id);
                          try {
                            await onUpdateBarber(barber.id, { active: barber.active === false });
                          } finally {
                            setPendingBarberId(null);
                          }
                        }}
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
                            onClick={async () => {
                              setPendingServiceId(service.id);
                              try {
                                await onUpdateService(service.id, { active: service.active === false });
                              } finally {
                                setPendingServiceId(null);
                              }
                            }}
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
        </div>
      )}
      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.kind === 'barber' ? 'Excluir este barbeiro?' : 'Excluir este serviço?'}
        description={pendingDelete
          ? `${pendingDelete.name} será excluído do catálogo. Se houver histórico, o item é desativado para preservar os agendamentos antigos. Agendamentos futuros precisam ser cancelados ou remarcados antes.`
          : undefined}
        confirmLabel="Excluir"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (!target) return;
          if (target.kind === 'barber') {
            setPendingBarberId(target.id);
            void Promise.resolve(onRemoveBarber(target.id)).finally(() => setPendingBarberId(null));
          } else {
            setPendingServiceId(target.id);
            void Promise.resolve(onRemoveService(target.id)).finally(() => setPendingServiceId(null));
          }
        }}
      />
    </section>
  );
};

const BarberPhotoControl: React.FC<{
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

const SummaryPill: React.FC<{ label: string; value: string; icon: React.ReactNode }> = ({ label, value, icon }) => (
  <div className="ui-owner-counter">
    <div className="ui-owner-warning mb-2">{icon}</div>
    <p className="text-lg font-bold text-foreground">{value}</p>
    <p className="text-xs uppercase tracking-widest text-muted-foreground">{label}</p>
  </div>
);

const StatusBadge: React.FC<{ active: boolean }> = ({ active }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
    active
      ? 'ui-owner-status-success'
      : 'ui-owner-status-warning'
  }`}>
    <CheckCircle2 size={12} />
    {active ? 'Ativo' : 'Inativo'}
  </span>
);

const EmptyState: React.FC<{ title: string; description: string; nextStep?: string }> = ({ title, description, nextStep }) => (
  <div className="ui-owner-empty">
    <p className="font-bold text-foreground">{title}</p>
    <p className="mt-1">{description}</p>
    {nextStep && <p className="ui-owner-pending-copy mt-2 text-xs font-bold uppercase tracking-widest">{nextStep}</p>}
  </div>
);
