
import React, { useEffect, useState } from 'react';
import { AppSettings, UserProfile, ProductItem, Client, Vale, Appointment } from '../types';
import { X, Save } from 'lucide-react';
import { SettingsCatalogSections } from './SettingsCatalogSections';
import { SettingsTeamAndCommissionSection } from './SettingsTeamAndCommissionSection';
import { SettingsBackupSection } from './SettingsBackupSection';
import { generateId } from '../utils';
import { logOperationalError } from '../utils/errorHandling';
import { APPOINTMENT_STORAGE_KEY } from '../utils/scheduling';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onSave: (newSettings: AppSettings) => void;
  userProfile: UserProfile;
  clients: Client[];
  vales: Vale[];
  appointments: Appointment[];
  manageCatalogRemotely?: boolean;
  allowLocalBackupRestore?: boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSave,
  userProfile,
  clients,
  vales,
  appointments,
  manageCatalogRemotely = false,
  allowLocalBackupRestore = false
}) => {
  const [formData, setFormData] = useState<AppSettings>(settings);
  const [newBarberName, setNewBarberName] = useState('');

  // Product Form State
  const [newProductName, setNewProductName] = useState('');
  const [newProductPrice, setNewProductPrice] = useState('');

  useEffect(() => {
    if (isOpen) {
      setFormData(settings);
      setNewBarberName('');
      setNewProductName('');
      setNewProductPrice('');
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;
  const handleChange = (field: keyof AppSettings, value: string | number) => {
    if (typeof formData[field] === 'number') {
      const numericValue = Number(value);
      const safeValue = Number.isFinite(numericValue) ? numericValue : 0;
      const normalizedValue = field === 'commissionRate'
        ? Math.min(100, Math.max(0, safeValue))
        : Math.max(0, safeValue);

      setFormData((prev) => ({
        ...prev,
        [field]: normalizedValue
      }));

      return;
    }

    setFormData((prev) => ({
      ...prev,
      [field]: value
    }));
  };

  const handleAddBarber = () => {
    const trimmedName = newBarberName.trim();

    const alreadyExists = (formData.barbers || []).some(
      (barber) => barber.name.toLowerCase() === trimmedName.toLowerCase()
    );

    if (trimmedName && !alreadyExists && (formData.barbers?.length || 0) < 4) {
      setFormData((prev) => ({
        ...prev,
        barbers: [
          ...(prev.barbers || []),
          {
            id: generateId(),
            name: trimmedName
          }
        ]
      }));

      setNewBarberName('');
    }
  };

  const handleRemoveBarber = (barberId: string) => {
    setFormData((prev) => ({
      ...prev,
      barbers: prev.barbers?.filter((barber) => barber.id !== barberId) || []
    }));
  };

  const handleAddProduct = () => {
    const productPrice = Number(newProductPrice);

    if (newProductName.trim() && Number.isFinite(productPrice) && productPrice > 0) {
      const newItem: ProductItem = {
        id: generateId(),
        name: newProductName.trim(),
        price: productPrice
      };

      setFormData((prev) => ({
        ...prev,
        products: [...(prev.products || []), newItem]
      }));

      setNewProductName('');
      setNewProductPrice('');
    }
  };

  const handleRemoveProduct = (id: string) => {
    setFormData((prev) => ({
      ...prev,
      products: prev.products?.filter((p) => p.id !== id) || []
    }));
  };

  const handleServiceChange = (
    id: string,
    field: 'price' | 'durationMinutes',
    value: string
  ) => {
    const numericValue = Math.max(field === 'durationMinutes' ? 1 : 0, Number(value) || 0);

    setFormData((prev) => ({
      ...prev,
      services: (prev.services || []).map((service) => (
        service.id === id ? { ...service, [field]: numericValue } : service
      ))
    }));
  };

  const isObjectRecord = (value: unknown): value is Record<string, unknown> => {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  };

  const hasValidBackupShape = (data: unknown): data is {
    clients: Client[];
    vales: Vale[];
    appointments?: Appointment[];
    settings: AppSettings;
  } => {
    if (!isObjectRecord(data)) return false;
    if (!Array.isArray(data.clients) || !Array.isArray(data.vales)) return false;
    if (!isObjectRecord(data.settings)) return false;

    const restoredSettings = data.settings;

    return typeof restoredSettings.shopName === 'string'
      && typeof restoredSettings.priceCut === 'number'
      && typeof restoredSettings.priceBeard === 'number'
      && typeof restoredSettings.priceCombo === 'number'
      && typeof restoredSettings.commissionRate === 'number'
      && Array.isArray(restoredSettings.products)
      && Array.isArray(restoredSettings.barbers);
  };

  const handleBackup = () => {
    if (!allowLocalBackupRestore) return;

    const data = {
      clients,
      vales,
      appointments,
      settings: formData,
      profile: userProfile,
      backupDate: new Date().toISOString(),
      version: '1.0'
    };

    const jsonString = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `backup_gestao_maxima_${new Date().toISOString().slice(0, 10)}.json`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRestore = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!allowLocalBackupRestore) {
      event.target.value = '';
      return;
    }

    const file = event.target.files?.[0];

    if (!file) return;

    if (!window.confirm('ATENÇÃO: Isso irá substituir TODOS os dados atuais pelos do arquivo de backup. Tem certeza?')) {
      return;
    }

    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const data = JSON.parse(content);

        if (!hasValidBackupShape(data)) {
          alert('Arquivo de backup inválido ou incompleto.');
          return;
        }

        localStorage.setItem('barbearia_clients', JSON.stringify(data.clients));
        localStorage.setItem('barbearia_vales', JSON.stringify(data.vales));
        localStorage.setItem(APPOINTMENT_STORAGE_KEY, JSON.stringify(data.appointments || []));
        localStorage.setItem('barbearia_settings', JSON.stringify(data.settings));

        alert('Backup restaurado com sucesso! O sistema será reiniciado.');
        window.location.reload();
      } catch (error) {
        alert('Erro ao ler arquivo de backup. Verifique se é um arquivo válido.');
        logOperationalError('settings:restore-backup', error);
      }
    };

    reader.readAsText(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData);
    onClose();
  };

  return (
    <div className="ui-modal-backdrop animate-slide-in">
      <div className="ui-modal max-h-[90vh] w-full max-w-md overflow-y-auto">
        <div className="ui-modal-header flex items-center justify-between p-6">
          <h2 className="font-display text-xl font-bold text-foreground">Configurações</h2>
          <button type="button" onClick={onClose} className="ui-modal-close">
            <X size={24} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label htmlFor="settings-shop-name" className="ui-label mb-1 block">
              Nome da Barbearia
            </label>
            <input
              id="settings-shop-name"
              name="shopName"
              type="text"
              value={formData.shopName}
              onChange={(e) => handleChange('shopName', e.target.value)}
              className="ui-input w-full"
            />
          </div>

          <SettingsCatalogSections
            formData={formData}
            manageCatalogRemotely={manageCatalogRemotely}
            handleChange={handleChange}
            handleServiceChange={handleServiceChange}
            newProductName={newProductName}
            setNewProductName={setNewProductName}
            newProductPrice={newProductPrice}
            setNewProductPrice={setNewProductPrice}
            handleAddProduct={handleAddProduct}
            handleRemoveProduct={handleRemoveProduct}
          />

          <SettingsTeamAndCommissionSection
            formData={formData}
            manageCatalogRemotely={manageCatalogRemotely}
            handleChange={handleChange}
            newBarberName={newBarberName}
            setNewBarberName={setNewBarberName}
            handleAddBarber={handleAddBarber}
            handleRemoveBarber={handleRemoveBarber}
          />

          <SettingsBackupSection
            allowLocalBackupRestore={allowLocalBackupRestore}
            handleBackup={handleBackup}
            handleRestore={handleRestore}
          />

          <div className="pt-4 mt-2">
            <button
              type="submit"
              className="ui-button ui-button-secondary w-full"
            >
              <Save size={20} />
              Salvar Alterações
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
