import React, { useState } from 'react';
import { Clock, Trash2 } from 'lucide-react';
import type { Vale } from '../types';
import { formatCurrency } from '../utils';
import { formatFinancialTime } from '../utils/financialTimezone';
import { Button, ConfirmDialog, EmptyState, Table } from './ui';

interface OwnerValesListProps {
  vales: Vale[];
  selectedBarberFilter: string;
  selectedBarberLabel: string | undefined;
  onDeleteVale: (id: string) => Promise<void> | void;
  valesAvailable?: boolean;
  reverseMode?: boolean;
  financialTimezone?: string;
}

// Lista de vales do painel do dono (estado vazio, cards no mobile e tabela
// no desktop). No ambiente online, remover é estornar: o registro fica
// preservado no banco e sai do saldo.
export const OwnerValesList: React.FC<OwnerValesListProps> = ({
  vales: filteredVales,
  selectedBarberFilter,
  selectedBarberLabel,
  onDeleteVale: handleDeleteVale,
  valesAvailable = false,
  reverseMode = false,
  financialTimezone
}) => {
  const removeLabel = reverseMode ? 'Estornar vale' : 'Remover vale';
  const [pendingDelete, setPendingDelete] = useState<Vale | null>(null);
  const [reversing, setReversing] = useState(false);
  return (
    <>
       {filteredVales.length === 0 ? (
        <EmptyState
          title={selectedBarberFilter === 'TODOS' ? 'Nenhum vale registrado ainda.' : `Nenhum vale para ${selectedBarberLabel}.`}
          description={valesAvailable
            ? 'Registre um vale pelo botão Vale e ele passa a descontar do saldo do profissional.'
            : 'Vales ainda não foram ativados neste ambiente e os saldos não descontam adiantamentos.'}
        />
       ) : (
            <>
                {/* Mobile View: Cards for Vales */}
                <div className="md:hidden p-4 space-y-3">
                    {filteredVales.map(v => (
                        <div key={v.id} className="ui-owner-record-card relative border-l-4 border-l-[var(--danger)] transition-colors">
                            <div className="flex justify-between items-start mb-2">
                                 <div className="flex items-center gap-2">
                                    <span className="ui-owner-badge flex items-center gap-1 rounded px-2 py-1 font-mono text-xs">
                                        <Clock size={12}/> {formatFinancialTime(v.timestamp, financialTimezone)}
                                    </span>
                                    <span className="text-xs font-bold px-2 py-1 rounded-md bg-[#b3261e]/10 text-[#b3261e]">
                                        VALE
                                    </span>
                                </div>
                                <span className="text-[#b3261e] font-bold text-lg">
                                    -{formatCurrency(v.value)}
                                </span>
                            </div>

                            <div className="mb-4">
                                <h3 className="text-lg font-bold text-foreground">{v.barberName}</h3>
                                <p className="mt-1 text-sm italic text-muted-foreground">"{v.description}"</p>
                            </div>

                            <Button variant="danger" type="button" className="w-full" onClick={() => setPendingDelete(v)}>
                                <Trash2 size={16} aria-hidden="true" /> {removeLabel}
                            </Button>
                        </div>
                    ))}
                </div>

                {/* Desktop View: Table for Vales */}
                <div className="hidden md:block">
                    <Table label="Vales registrados">
                        <thead className="ui-owner-table-head text-xs uppercase">
                            <tr>
                                <th className="p-4">Hora</th>
                                <th className="p-4">Descrição</th>
                                <th className="p-4 text-right">Valor</th>
                                <th className="p-4 w-16"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredVales.map(v => (
                                <tr key={v.id} className="ui-owner-table-row">
                                    <td className="p-4 font-mono text-xs whitespace-nowrap text-muted-foreground">{formatFinancialTime(v.timestamp, financialTimezone)}</td>
                                    <td className="min-w-[120px] p-4 text-foreground">{v.description} <span className="text-xs text-muted-foreground">({v.barberName})</span></td>
                                    <td className="p-4 text-right font-bold text-[#b3261e] whitespace-nowrap">-{formatCurrency(v.value)}</td>
                                    <td className="p-4 text-right">
                                        <button onClick={() => setPendingDelete(v)} className="text-[#b3261e] hover:bg-[#b3261e]/10 p-2 rounded"><Trash2 size={16}/></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </Table>
                </div>
            </>
       )}
       <ConfirmDialog
         open={pendingDelete !== null}
         title={reverseMode ? 'Estornar este vale?' : 'Remover este vale?'}
         description={pendingDelete ? `${pendingDelete.description} · ${pendingDelete.barberName} · ${formatCurrency(pendingDelete.value)}.${reverseMode ? ' O registro fica preservado no histórico e sai do saldo.' : ''}` : undefined}
         confirmLabel={removeLabel}
         destructive
         busy={reversing}
         busyLabel={reverseMode ? 'Estornando…' : 'Removendo…'}
         onCancel={() => { if (!reversing) setPendingDelete(null); }}
         onConfirm={() => {
           if (!pendingDelete || reversing) return;
           // A confirmação só fecha depois que o estorno conclui; o
           // aviso de sucesso vem do resultado, não do clique.
           setReversing(true);
           void Promise.resolve(handleDeleteVale(pendingDelete.id))
             .finally(() => {
               setReversing(false);
               setPendingDelete(null);
             });
         }}
       />
    </>
  );
};
