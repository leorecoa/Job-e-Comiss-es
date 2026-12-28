import React, { useEffect, useMemo, useState } from 'react';
import { Package, Scissors } from 'lucide-react';
import { BarberOption, Service } from '../types';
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
import { BarberDraftMap, OwnerCatalogPendingDelete, ServiceDraftMap, SummaryPill } from './OwnerCatalogParts';
import { OwnerCatalogBarbersSection } from './OwnerCatalogBarbersSection';
import { OwnerCatalogServicesSection } from './OwnerCatalogServicesSection';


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
  const [pendingDelete, setPendingDelete] = useState<OwnerCatalogPendingDelete | null>(null);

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

  const handleSaveBarber = async (barber: BarberOption) => {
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
  };

  const handleToggleBarber = async (barber: BarberOption) => {
    setPendingBarberId(barber.id);
    try {
      await onUpdateBarber(barber.id, { active: barber.active === false });
    } finally {
      setPendingBarberId(null);
    }
  };

  const handleToggleService = async (service: Service) => {
    setPendingServiceId(service.id);
    try {
      await onUpdateService(service.id, { active: service.active === false });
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
          <OwnerCatalogBarbersSection
            barbers={barbers}
            barberLimit={barberLimit}
            planName={planName}
            hidePurchaseFlow={hidePurchaseFlow}
            onUpgradePlan={onUpgradePlan}
            activeBarberCount={activeBarberCount}
            barberLimitReached={barberLimitReached}
            newBarberName={newBarberName}
            setNewBarberName={setNewBarberName}
            handleCreateBarber={handleCreateBarber}
            isCreatingBarber={isCreatingBarber}
            createBarberError={createBarberError}
            barberDrafts={barberDrafts}
            setBarberDrafts={setBarberDrafts}
            barberErrors={barberErrors}
            pendingBarberId={pendingBarberId}
            onUploadBarberPhoto={onUploadBarberPhoto}
            handleSaveBarber={handleSaveBarber}
            handleToggleBarber={handleToggleBarber}
            setPendingDelete={setPendingDelete}
          />
          <OwnerCatalogServicesSection
            services={services}
            newServiceName={newServiceName}
            setNewServiceName={setNewServiceName}
            newServicePrice={newServicePrice}
            setNewServicePrice={setNewServicePrice}
            newServiceDuration={newServiceDuration}
            setNewServiceDuration={setNewServiceDuration}
            newServiceCommission={newServiceCommission}
            setNewServiceCommission={setNewServiceCommission}
            handleCreateService={handleCreateService}
            isCreatingService={isCreatingService}
            createServiceError={createServiceError}
            serviceDrafts={serviceDrafts}
            setServiceDrafts={setServiceDrafts}
            serviceErrors={serviceErrors}
            pendingServiceId={pendingServiceId}
            handleSaveService={handleSaveService}
            handleToggleService={handleToggleService}
            setPendingDelete={setPendingDelete}
          />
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
