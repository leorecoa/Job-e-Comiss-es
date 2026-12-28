import React, { type Dispatch, type SetStateAction } from 'react';
import { ServiceType, AppSettings, ProductItem } from '../types';
import {
  Check,
  Tag,
  FileText,
  ShoppingBag,
  Calculator,
  Scissors,
  Plus
} from 'lucide-react';

interface AddClientServiceFieldsProps {
  settings: AppSettings;
  serviceType: ServiceType;
  updateBasePrice: (type: ServiceType) => void;
  serviceValue: string;
  setServiceValue: Dispatch<SetStateAction<string>>;
  extraValue: string;
  setExtraValue: Dispatch<SetStateAction<string>>;
  setIsCommissionEdited: Dispatch<SetStateAction<boolean>>;
  selectedProducts: ProductItem[];
  toggleProduct: (product: ProductItem) => void;
  getProductsTotal: () => number;
  description: string;
  setDescription: Dispatch<SetStateAction<string>>;
  commissionValue: string;
  setCommissionValue: Dispatch<SetStateAction<string>>;
  isCommissionEdited: boolean;
}

export const AddClientServiceFields: React.FC<AddClientServiceFieldsProps> = ({
  settings,
  serviceType,
  updateBasePrice,
  serviceValue,
  setServiceValue,
  extraValue,
  setExtraValue,
  setIsCommissionEdited,
  selectedProducts,
  toggleProduct,
  getProductsTotal,
  description,
  setDescription,
  commissionValue,
  setCommissionValue,
  isCommissionEdited
}) => (
  <>
          <hr className="border-border" />

          {/* Section 2: Service Selection */}
          <div>
            <label className="ui-label mb-2 flex items-center gap-1 text-xs uppercase tracking-wider">
              <Scissors size={12} /> Tipo de Serviço
            </label>

            <div className="grid grid-cols-3 gap-2 mb-3">
              {[ServiceType.CUT, ServiceType.BEARD, ServiceType.COMBO].map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => updateBasePrice(type)}
                  className={`py-2.5 px-1 rounded-md text-xs font-bold transition-all ${
                    serviceType === type
                      ? 'bg-accent-500 text-[#f7f5ee] scale-[1.02]'
                      : 'ui-button ui-button-secondary'
                  }`}
                >
                  {type}
                </button>
              ))}

              <button
                type="button"
                onClick={() => updateBasePrice(ServiceType.OTHER)}
                className={`py-2.5 px-1 rounded-md text-xs font-bold transition-all ${
                  serviceType === ServiceType.OTHER
                    ? 'ui-button ui-button-primary'
                    : 'ui-button ui-button-secondary'
                }`}
              >
                Outros
              </button>

              <button
                type="button"
                onClick={() => updateBasePrice(ServiceType.PRODUCT)}
                className={`col-span-2 py-2.5 px-1 rounded-md text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                  serviceType === ServiceType.PRODUCT
                    ? 'bg-accent-500 text-[#f7f5ee]'
                    : 'ui-button ui-button-secondary'
                }`}
              >
                <ShoppingBag size={14} /> Apenas Produto
              </button>
            </div>

            <div className="flex gap-3">
              <div className="flex-1">
                <label className="ui-label mb-1 block text-xs uppercase">
                  Valor Serviço
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                    R$
                  </span>
                  <input
                    id="client-service-value"
                    name="serviceValue"
                    type="number"
                    min="0"
                    step="0.01"
                    value={serviceValue}
                    onChange={(e) => {
                      setServiceValue(e.target.value);
                      setIsCommissionEdited(false);
                    }}
                    placeholder="0.00"
                    className="ui-input w-full pl-8 font-mono"
                  />
                </div>
              </div>

              <div className="flex-1">
                <label className="ui-label mb-1 block text-xs uppercase">
                  Adicionais
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                    +
                  </span>
                  <input
                    id="client-extra-value"
                    name="extraValue"
                    type="number"
                    min="0"
                    step="0.01"
                    value={extraValue}
                    onChange={(e) => {
                      setExtraValue(e.target.value);
                      setIsCommissionEdited(false);
                    }}
                    placeholder="0.00"
                    className="ui-input w-full pl-6 font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Products Add-on */}
          {settings.products && settings.products.length > 0 && (
            <div className="ui-owner-card rounded-md p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Tag size={14} className="text-accent-500" />
                  <span className="text-xs font-bold uppercase text-foreground">Produtos</span>
                </div>

                {selectedProducts.length > 0 && (
                  <span className="text-xs font-mono text-accent-500 font-bold bg-[var(--accent-soft)] px-2 py-0.5 rounded">
                    + R${getProductsTotal().toFixed(2)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2 max-h-[100px] overflow-y-auto custom-scrollbar">
                {settings.products.map((p) => {
                  const isSelected = selectedProducts.some((sp) => sp.id === p.id);

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProduct(p)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-all flex items-center gap-1.5 ${
                        isSelected
                          ? 'ui-owner-status-success'
                          : 'ui-button-secondary'
                      }`}
                    >
                      {p.name} <span className="opacity-70">R${p.price}</span>
                      {isSelected ? <Check size={10} /> : <Plus size={10} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section 4: Commission & Notes */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="ui-label mb-1 block text-xs uppercase">
                Observações
              </label>
              <div className="relative">
                <input
                  id="client-description"
                  name="description"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="ui-input w-full pl-8 text-xs"
                  placeholder="Detalhes..."
                />
                <FileText size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              </div>
            </div>

            <div className={serviceType === ServiceType.PRODUCT ? 'opacity-50 pointer-events-none grayscale' : ''}>
              <label className="block text-xs text-accent-500 mb-1 font-bold flex justify-between uppercase">
                Comissão ({settings.commissionRate}%)
                {!isCommissionEdited && serviceType !== ServiceType.PRODUCT && (
                  <span className="ui-owner-badge flex rounded px-1 text-[8px] tracking-wider">
                    AUTO
                  </span>
                )}
                {isCommissionEdited && (
                  <span className="text-[8px] bg-[var(--accent-soft)] px-1 rounded text-accent-500 flex items-center tracking-wider border border-accent-500/30">
                    EDITADO
                  </span>
                )}
              </label>

              <div className="relative">
                <input
                  id="client-commission-value"
                  name="commissionValue"
                  type="number"
                  min="0"
                  step="0.01"
                  value={commissionValue}
                  onChange={(e) => {
                    setCommissionValue(e.target.value);
                    setIsCommissionEdited(true);
                  }}
                  className={`ui-input w-full pl-8 pr-2 font-mono font-bold ${
                    isCommissionEdited ? 'text-foreground' : 'text-accent-600'
                  }`}
                />
                <Calculator size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-accent-600" />
              </div>
            </div>
          </div>
  </>
);
