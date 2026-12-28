
import React, { useState, useEffect } from 'react';
import { ServiceType, AppSettings, ClientType, Client, ClientFormData, ProductItem } from '../types';
import { X, Check } from 'lucide-react';
import { AddClientClientFields } from './AddClientClientFields';
import { AddClientServiceFields } from './AddClientServiceFields';

interface AddClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onSave: (clientData: ClientFormData) => void;
  initialData?: Client | null;
}

export const AddClientModal: React.FC<AddClientModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSave,
  initialData
}) => {
  // -- Form State --
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [address, setAddress] = useState('');

  const [barber, setBarber] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType>(ServiceType.CUT);
  const [clientType, setClientType] = useState<ClientType>(ClientType.RETURNING);
  const [time, setTime] = useState('');
  const [description, setDescription] = useState('');

  const [showDetails, setShowDetails] = useState(false);

  // -- Financial State --
  const [serviceValue, setServiceValue] = useState<string>('');
  const [extraValue, setExtraValue] = useState<string>('');
  const [selectedProducts, setSelectedProducts] = useState<ProductItem[]>([]);

  // -- Commission State --
  const [commissionValue, setCommissionValue] = useState<string>('');
  const [isCommissionEdited, setIsCommissionEdited] = useState(false);
  const [formError, setFormError] = useState('');

  // -- Initialization Effect --
  useEffect(() => {
    if (isOpen) {
      if (initialData) {
        // Edit Mode
        setName(initialData.name);
        setPhone(initialData.phone || '');
        setBirthDate(initialData.birthDate || '');
        setAddress(initialData.address || '');
        setBarber(initialData.barberName);
        setServiceType(initialData.serviceType);
        setClientType(initialData.clientType || ClientType.RETURNING);
        setDescription(initialData.description || '');

        if (initialData.phone || initialData.birthDate || initialData.address) {
          setShowDetails(true);
        } else {
          setShowDetails(false);
        }

        const d = new Date(initialData.timestamp);
        const h = String(d.getHours()).padStart(2, '0');
        const m = String(d.getMinutes()).padStart(2, '0');
        setTime(`${h}:${m}`);

        setServiceValue(initialData.serviceValue?.toString() || initialData.totalValue.toString());
        setExtraValue(initialData.extraValue?.toString() || '');
        setSelectedProducts(initialData.products || []);

        const initialCommissionValue = initialData.commissionValue;
        const fallbackCommission =
          initialData.serviceType === ServiceType.PRODUCT
            ? '0.00'
            : (((initialData.serviceValue || 0) + (initialData.extraValue || 0)) *
                (settings.commissionRate / 100)
              ).toFixed(2);

        setCommissionValue(
          initialCommissionValue !== undefined
            ? initialCommissionValue.toString()
            : fallbackCommission
        );

        setIsCommissionEdited(initialCommissionValue !== undefined);
        setFormError('');
      } else {
        // New Mode
        setName('');
        setPhone('');
        setBirthDate('');
        setAddress('');
        setShowDetails(false);

        setBarber(settings.barbers && settings.barbers.length > 0 ? settings.barbers[0].name : '');
        setServiceType(ServiceType.CUT);
        setClientType(ClientType.RETURNING);
        setDescription('');

        const now = new Date();
        setTime(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);

        setServiceValue(settings.priceCut.toString());
        setExtraValue('');
        setSelectedProducts([]);

        setCommissionValue('');
        setIsCommissionEdited(false);
        setFormError('');
      }
    }
  }, [isOpen, initialData, settings]);

  // -- Auto-Update Service Price on Type Change --
  const updateBasePrice = (type: ServiceType) => {
    setServiceType(type);
    setIsCommissionEdited(false);

    if (type === ServiceType.CUT) {
      setServiceValue(settings.priceCut.toString());
    } else if (type === ServiceType.BEARD) {
      setServiceValue((settings.priceBeard || 0).toString());
    } else if (type === ServiceType.COMBO) {
      setServiceValue(settings.priceCombo.toString());
    } else if (type === ServiceType.PRODUCT) {
      setServiceValue(settings.products?.length ? '0' : (settings.priceProduct || 0).toString());
    } else {
      setServiceValue('');
    }
  };

  // -- Calculations --
  const getNumericService = () => Number(serviceValue) || 0;
  const getNumericExtra = () => Number(extraValue) || 0;
  const getProductsTotal = () => selectedProducts.reduce((acc, p) => acc + p.price, 0);

  const getTotal = () => {
    return getNumericService() + getNumericExtra() + getProductsTotal();
  };

  // -- Commission Auto-Calc Effect --
  useEffect(() => {
    if (isOpen && !isCommissionEdited) {
      if (serviceType === ServiceType.PRODUCT) {
        setCommissionValue('0.00');
        return;
      }

      const baseForCommission = getNumericService() + getNumericExtra();
      const rate = settings.commissionRate / 100;
      const calculated = baseForCommission * rate;

      setCommissionValue(calculated.toFixed(2));
    }
  }, [serviceValue, extraValue, serviceType, settings.commissionRate, isOpen, isCommissionEdited]);

  // -- Handlers --
  const toggleProduct = (product: ProductItem) => {
    setSelectedProducts((prev) => {
      const exists = prev.find((p) => p.id === product.id);

      if (exists) {
        return prev.filter((p) => p.id !== product.id);
      }

      return [...prev, product];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const numericService = getNumericService();
    const numericExtra = getNumericExtra();
    const numericCommission = Number(commissionValue);

    if (numericService < 0 || numericExtra < 0) {
      setFormError('Valores de serviço e adicionais não podem ser negativos.');
      return;
    }

    if (!Number.isFinite(numericCommission) || numericCommission < 0) {
      setFormError('Informe uma comissão válida, maior ou igual a zero.');
      return;
    }

    if (getTotal() <= 0) {
      setFormError('O total do atendimento precisa ser maior que zero.');
      return;
    }

    let finalDesc = description;

    if (!finalDesc && selectedProducts.length > 0) {
      finalDesc = selectedProducts.map((p) => p.name).join(', ');
    }

    onSave({
      name,
      phone,
      birthDate,
      address,
      barberName: barber,
      serviceType,
      clientType,
      serviceValue: numericService,
      extraValue: numericExtra,
      totalValue: getTotal(),
      commissionValue: numericCommission,
      timeStr: time,
      description: finalDesc,
      products: selectedProducts
    });

    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="ui-modal-backdrop animate-slide-in">
      <div className="ui-modal flex max-h-[90vh] w-full max-w-md flex-col overflow-y-auto">
        {/* Header */}
        <div className="ui-modal-header sticky top-0 z-10 flex items-center justify-between p-5">
          <div>
            <h2 className="font-display text-xl font-bold text-foreground">
              {initialData ? 'Editar Atendimento' : 'Novo Atendimento'}
            </h2>
            <p className="text-xs text-muted-foreground">Preencha os dados do serviço</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="ui-modal-close"
          >
            <X size={20} />
          </button>
        </div>

        <form id="add-client-form" onSubmit={handleSubmit} className="p-6 space-y-6 flex-1 overflow-y-auto">
          <AddClientClientFields
            settings={settings}
            clientType={clientType}
            setClientType={setClientType}
            time={time}
            setTime={setTime}
            name={name}
            setName={setName}
            showDetails={showDetails}
            setShowDetails={setShowDetails}
            phone={phone}
            setPhone={setPhone}
            birthDate={birthDate}
            setBirthDate={setBirthDate}
            address={address}
            setAddress={setAddress}
            barber={barber}
            setBarber={setBarber}
          />

          <AddClientServiceFields
            settings={settings}
            serviceType={serviceType}
            updateBasePrice={updateBasePrice}
            serviceValue={serviceValue}
            setServiceValue={setServiceValue}
            extraValue={extraValue}
            setExtraValue={setExtraValue}
            setIsCommissionEdited={setIsCommissionEdited}
            selectedProducts={selectedProducts}
            toggleProduct={toggleProduct}
            getProductsTotal={getProductsTotal}
            description={description}
            setDescription={setDescription}
            commissionValue={commissionValue}
            setCommissionValue={setCommissionValue}
            isCommissionEdited={isCommissionEdited}
          />
        </form>

        {/* Footer: Total & Actions */}
        <div className="rounded-b-md border-t border-border bg-surface p-5">
          {formError && (
            <p className="text-[#b3261e] text-xs font-medium mb-3 text-center">
              {formError}
            </p>
          )}

          <div className="flex justify-between items-end mb-4">
            <div>
              <p className="mb-0.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Total a Receber
              </p>
              <div className="flex items-baseline gap-1">
                <span className="text-sm text-muted-foreground">R$</span>
                <span className="font-display text-3xl font-bold tracking-tight text-foreground">
                  {getTotal().toFixed(2)}
                </span>
              </div>
            </div>

            {serviceType !== ServiceType.PRODUCT && (
              <div className="text-right">
                <p className="text-xs font-bold uppercase text-muted-foreground">Lucro Casa (Liq)</p>
                <p className="text-sm font-bold text-accent-500 font-mono">
                  R$ {(getTotal() - (Number(commissionValue) || 0)).toFixed(2)}
                </p>
              </div>
            )}
          </div>

          <button
            type="submit"
            form="add-client-form"
            className="ui-button ui-button-primary w-full"
          >
            <Check size={20} />
            {initialData ? 'Salvar Alterações' : 'Confirmar Atendimento'}
          </button>
        </div>
      </div>
    </div>
  );
};
