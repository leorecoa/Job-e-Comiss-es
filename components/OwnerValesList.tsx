import React, { useState } from 'react';
import { Clock, Trash2 } from 'lucide-react';
import type { Vale } from '../types';
import { formatCurrency, formatTime } from '../utils';
import { Button, ConfirmDialog, EmptyState, Table } from './ui';

interface OwnerValesListProps {
  vales: Vale[];
  selectedBarberFilter: string;
  selectedBarberLabel: string | undefined;
  onDeleteVale: (id: string) => void;
}

// Lista de vales do painel do dono (estado vazio, cards no mobile e tabela
// no desktop), extraída do App.tsx na etapa 14 da organização, sem mudar
// textos, classes nem handlers.
export const OwnerValesList: React.FC<OwnerValesListProps> = ({
  vales: filteredVales,
  selectedBarberFilter,
  selectedBarberLabel,
  onDeleteVale: handleDeleteVale
}) => {
  const [pendingDelete, setPendingDelete] = useState<Vale | null>(null);
  return (
    <>
       {filteredVales.length === 0 ? (
        <EmptyState
          title={selectedBarberFilter === 'TODOS' ? 'Nenhum vale registrado ainda.' : `Nenhum vale para ${selectedBarberLabel}.`}
          description="Vales lançados para barbeiros aparecem aqui e entram no resumo financeiro do período. Use o botão Vale quando precisar registrar o primeiro desconto."
        />
       ) : (
            <>
                {/* Mobile View: Cards for Vales */}
                <div className="md:hidden p-4 space-y-3">
                    {filteredVales.map(v => (
                        <div key={v.id} className="ui-owner-record-card relative border-l-4 border-l-red-600 transition-colors">
                            <div className="flex justify-between items-start mb-2">
                                 <div className="flex items-center gap-2">
                                    <span className="ui-owner-badge flex items-center gap-1 rounded px-2 py-1 font-mono text-xs">
                                        <Clock size={12}/> {formatTime(v.timestamp)}
                                    </span>
                                    <span className="text-[10px] font-bold px-2 py-1 rounded bg-red-900/30 text-red-400">
                                        VALE
                                    </span>
                                </div>
                                <span className="text-red-400 font-bold text-lg">
                                    -{formatCurrency(v.value)}
                                </span>
                            </div>

                            <div className="mb-4">
                                <h3 className="text-lg font-bold text-foreground">{v.barberName}</h3>
                                <p className="mt-1 text-sm italic text-muted-foreground">"{v.description}"</p>
                            </div>

                            <Button variant="danger" type="button" className="w-full" onClick={() => setPendingDelete(v)}>
                                <Trash2 size={16} aria-hidden="true" /> Remover vale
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
                                    <td className="p-4 font-mono text-xs whitespace-nowrap text-muted-foreground">{formatTime(v.timestamp)}</td>
                                    <td className="min-w-[120px] p-4 text-foreground">{v.description} <span className="text-xs text-muted-foreground">({v.barberName})</span></td>
                                    <td className="p-4 text-right font-bold text-red-400 whitespace-nowrap">-{formatCurrency(v.value)}</td>
                                    <td className="p-4 text-right">
                                        <button onClick={() => setPendingDelete(v)} className="text-red-400 hover:bg-red-500/10 p-2 rounded"><Trash2 size={16}/></button>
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
         title="Remover este vale?"
         description={pendingDelete ? `${pendingDelete.description} · ${pendingDelete.barberName} · ${formatCurrency(pendingDelete.value)}.` : undefined}
         confirmLabel="Remover vale"
         destructive
         onCancel={() => setPendingDelete(null)}
         onConfirm={() => {
           if (pendingDelete) handleDeleteVale(pendingDelete.id);
           setPendingDelete(null);
         }}
       />
    </>
  );
};
