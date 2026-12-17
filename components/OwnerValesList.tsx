import React from 'react';
import { Clock, Trash2 } from 'lucide-react';
import type { Vale } from '../types';
import { formatCurrency, formatTime } from '../utils';

interface OwnerValesListProps {
  vales: Vale[];
  selectedBarberFilter: string;
  selectedBarberLabel: string | undefined;
  onDeleteVale: (id: string) => void;
}

// Lista de vales do painel do dono (estado vazio, cards no mobile e tabela
// no desktop), extraida do App.tsx na etapa 14 da organizacao, sem mudar
// textos, classes nem handlers.
export const OwnerValesList: React.FC<OwnerValesListProps> = ({
  vales: filteredVales,
  selectedBarberFilter,
  selectedBarberLabel,
  onDeleteVale: handleDeleteVale
}) => {
  return (
    <>
       {filteredVales.length === 0 ? (
        <div className="ui-owner-empty m-4 text-center">
          <p className="font-bold text-foreground">
            {selectedBarberFilter === 'TODOS' ? 'Nenhum vale registrado ainda.' : `Nenhum vale para ${selectedBarberLabel}.`}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm">
            Vales lancados para barbeiros aparecem aqui e entram no resumo financeiro do periodo.
          </p>
          <p className="mt-3 text-xs font-bold uppercase tracking-widest text-gold-300">Use o botao Vale quando precisar registrar o primeiro desconto.</p>
        </div>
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

                            <button 
                                onClick={() => handleDeleteVale(v.id)} 
                                className="w-full flex items-center justify-center gap-2 bg-red-500/10 text-red-400 py-2.5 rounded-lg text-sm font-bold active:bg-red-500/20 transition-colors border border-red-500/20"
                            >
                                <Trash2 size={16}/> Remover Vale
                            </button>
                        </div>
                    ))}
                </div>

                {/* Desktop View: Table for Vales */}
                <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="ui-owner-table-head text-xs uppercase">
                            <tr>
                                <th className="p-4">Hora</th>
                                <th className="p-4">Descricao</th>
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
                                        <button onClick={() => handleDeleteVale(v.id)} className="text-red-400 hover:bg-red-500/10 p-2 rounded"><Trash2 size={16}/></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </>
       )}
    </>
  );
};
