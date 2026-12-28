import React, { type Dispatch, type SetStateAction } from 'react';
import { AppSettings } from '../types';
import { Trash2, Plus, Package, DollarSign } from 'lucide-react';

interface SettingsCatalogSectionsProps {
  formData: AppSettings;
  manageCatalogRemotely: boolean;
  handleChange: (field: keyof AppSettings, value: string | number) => void;
  handleServiceChange: (
    id: string,
    field: 'price' | 'durationMinutes',
    value: string
  ) => void;
  newProductName: string;
  setNewProductName: Dispatch<SetStateAction<string>>;
  newProductPrice: string;
  setNewProductPrice: Dispatch<SetStateAction<string>>;
  handleAddProduct: () => void;
  handleRemoveProduct: (id: string) => void;
}

export const SettingsCatalogSections: React.FC<SettingsCatalogSectionsProps> = ({
  formData,
  manageCatalogRemotely,
  handleChange,
  handleServiceChange,
  newProductName,
  setNewProductName,
  newProductPrice,
  setNewProductPrice,
  handleAddProduct,
  handleRemoveProduct
}) => (
  <>
          {!manageCatalogRemotely && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-price-cut" className="ui-label mb-1 block text-xs">
                Corte (R$)
              </label>
              <input
                id="settings-price-cut"
                name="priceCut"
                type="number"
                min="0"
                step="0.01"
                value={formData.priceCut}
                onChange={(e) => handleChange('priceCut', e.target.value)}
                className="ui-input w-full text-sm"
              />
            </div>

            <div>
              <label htmlFor="settings-price-beard" className="ui-label mb-1 block text-xs">
                Barba (R$)
              </label>
              <input
                id="settings-price-beard"
                name="priceBeard"
                type="number"
                min="0"
                step="0.01"
                value={formData.priceBeard || 0}
                onChange={(e) => handleChange('priceBeard', e.target.value)}
                className="ui-input w-full text-sm"
              />
            </div>

            <div>
              <label htmlFor="settings-price-combo" className="ui-label mb-1 block text-xs">
                Combo (R$)
              </label>
              <input
                id="settings-price-combo"
                name="priceCombo"
                type="number"
                min="0"
                step="0.01"
                value={formData.priceCombo}
                onChange={(e) => handleChange('priceCombo', e.target.value)}
                className="ui-input w-full text-sm"
              />
            </div>

            <div>
              <label htmlFor="settings-price-product" className="ui-label mb-1 block text-xs">
                Produto (Valor Base)
              </label>
              <input
                id="settings-price-product"
                name="priceProduct"
                type="number"
                min="0"
                step="0.01"
                value={formData.priceProduct || 0}
                onChange={(e) => handleChange('priceProduct', e.target.value)}
                className="ui-input w-full text-sm"
              />
            </div>
          </div>
          )}

          {manageCatalogRemotely ? (
            <div className="rounded-md border border-border bg-surface p-4 text-sm text-foreground">
              O catalogo operacional da sua barbearia agora e gerenciado direto no painel principal.
            </div>
          ) : (
          <div className="p-4 rounded-md border border-border bg-surface space-y-3">
            <div className="flex items-center gap-2 text-accent-500 mb-2">
              <DollarSign size={18} />
              <h3 className="font-bold text-sm">Serviços da Agenda</h3>
            </div>

            <div className="space-y-2">
              {(formData.services || []).map((service) => (
                <div
                  key={service.id}
                  className="ui-owner-record-card grid grid-cols-[1fr_90px_80px] items-end gap-2"
                >
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{service.name}</span>
                    <span className="text-xs uppercase tracking-wider text-muted-foreground">Agenda</span>
                  </div>

                  <label className="text-xs text-muted-foreground">
                    Valor
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={service.price}
                      onChange={(e) => handleServiceChange(service.id, 'price', e.target.value)}
                      className="ui-input mt-1 w-full text-xs"
                    />
                  </label>

                  <label className="text-xs text-muted-foreground">
                    Min
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={service.durationMinutes}
                      onChange={(e) => handleServiceChange(service.id, 'durationMinutes', e.target.value)}
                      className="ui-input mt-1 w-full text-xs"
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Products List Section */}
          <div className="ui-owner-card space-y-3 rounded-md p-4">
            <div className="flex items-center gap-2 text-accent-500 mb-2">
              <Package size={18} />
              <h3 className="font-bold text-sm">Catálogo de Produtos</h3>
            </div>

            <div className="space-y-2 max-h-[150px] overflow-y-auto pr-1 custom-scrollbar">
              {(formData.products || []).map((product) => (
                <div key={product.id} className="ui-owner-record-card flex items-center justify-between rounded-md p-2">
                  <div className="flex-1 overflow-hidden">
                    <span className="block truncate text-sm text-foreground">{product.name}</span>
                  </div>

                  <span className="text-accent-500 text-xs font-bold mr-3">
                    R$ {product.price.toFixed(2)}
                  </span>

                  <button
                    type="button"
                    onClick={() => handleRemoveProduct(product.id)}
                    className="text-[#b3261e] hover:text-[#b3261e]"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}

              {(formData.products || []).length === 0 && (
                <p className="text-center text-xs italic text-muted-foreground">Nenhum produto cadastrado.</p>
              )}
            </div>

            <div className="flex gap-2 mt-2">
              <input
                id="settings-product-name"
                name="productName"
                type="text"
                value={newProductName}
                onChange={(e) => setNewProductName(e.target.value)}
                placeholder="Nome"
                className="ui-input w-full flex-[2] text-sm"
              />

              <div className="flex-1 flex gap-1">
                <input
                  id="settings-product-price"
                  name="productPrice"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={newProductPrice}
                  onChange={(e) => setNewProductPrice(e.target.value)}
                  placeholder="$$"
                  className="ui-input w-full text-sm"
                />
              </div>

              <button
                type="button"
                onClick={handleAddProduct}
                className="ui-button ui-button-primary shrink-0"
              >
                <Plus size={18} />
              </button>
            </div>
          </div>
  </>
);
