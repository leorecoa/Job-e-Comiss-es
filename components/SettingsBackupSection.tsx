import React from 'react';
import { Download, Upload, ShieldCheck } from 'lucide-react';

interface SettingsBackupSectionProps {
  allowLocalBackupRestore: boolean;
  handleBackup: () => void;
  handleRestore: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

export const SettingsBackupSection: React.FC<SettingsBackupSectionProps> = ({
  allowLocalBackupRestore,
  handleBackup,
  handleRestore
}) => (
  <>
          {/* Backup & Security Section */}
          <div className="mt-6 border-t border-border pt-6">
            <div className="mb-3 flex items-center gap-2 text-foreground">
              <ShieldCheck size={18} className="text-accent-500" />
              <h3 className="font-bold text-sm">Segurança de Dados</h3>
            </div>

            {allowLocalBackupRestore ? (
              <>
                <p className="mb-4 text-xs text-muted-foreground">
                  Faça backups regulares para garantir que nunca perca seus dados, mesmo trocando de dispositivo.
                </p>

                <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleBackup}
                className="ui-button ui-button-secondary flex flex-col gap-2 p-3"
              >
                <Download size={20} className="text-[#1f4a38]" />
                <span className="text-xs font-bold text-foreground">Baixar Backup</span>
              </button>

              <label className="ui-button ui-button-secondary flex cursor-pointer flex-col gap-2 p-3">
                <Upload size={20} className="text-accent-500" />
                <span className="text-xs font-bold text-foreground">Restaurar Dados</span>
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={handleRestore}
                />
              </label>
                </div>
              </>
            ) : (
              <p className="ui-inline-notice ui-inline-notice-info text-sm" role="status">
                Backup e restauração locais estão disponíveis apenas no modo local de demonstração.
              </p>
            )}
          </div>
  </>
);
