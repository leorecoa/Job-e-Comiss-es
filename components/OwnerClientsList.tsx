import React, { useMemo, useState } from 'react';
import { Clock, Pencil, Scissors, Search, Trash2, User } from 'lucide-react';
import { ClientType, type Appointment, type Client } from '../types';
import { formatCurrency } from '../utils';
import { formatFinancialDate, formatFinancialTime } from '../utils/financialTimezone';
import { buildClientHistory, clientHistoryKey, matchesClientSearch } from '../utils/clientHistory';
import { canDeleteClientHistory, getClientHistoryEditLabel } from '../utils/clientEditing';
import { Avatar, Button, ConfirmDialog, EmptyState, Input } from './ui';

interface OwnerClientsListProps {
  clients: Client[];
  /** Todos os registros já carregados, para última visita/total/etiqueta. */
  allClients?: Client[];
  appointments: Appointment[];
  selectedBarberFilter: string;
  selectedBarberLabel: string | undefined;
  financialTimezone: string | undefined;
  useLocalFallback: boolean;
  loading?: boolean;
  error?: string | null;
  onEditClient: (client: Client) => void;
  onDeleteClient: (id: string) => void;
}

// Lista de clientes do painel do dono (estado vazio, cards no mobile e tabela
// no desktop), extraída do App.tsx na etapa 15 da organização, sem mudar
// textos, classes nem handlers.
export const OwnerClientsList: React.FC<OwnerClientsListProps> = ({
  clients: filteredClients,
  allClients,
  appointments,
  selectedBarberFilter,
  selectedBarberLabel,
  financialTimezone,
  useLocalFallback: shouldUseLocalFallback,
  loading = false,
  error = null,
  onEditClient: handleEditClient,
  onDeleteClient: handleDeleteClient
}) => {
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);
  const [pendingDelete, setPendingDelete] = useState<Client | null>(null);
  const history = useMemo(
    () => buildClientHistory(allClients || filteredClients),
    [allClients, filteredClients]
  );
  // Busca vale para todos os registros carregados, não só o dia
  // financeiro selecionado; sem busca, a lista continua sendo a do dia.
  const searching = search.trim().length > 0;
  const searchPool = searching ? (allClients || filteredClients) : filteredClients;
  const matchedClients = [...searchPool]
    .sort((a, b) => b.timestamp - a.timestamp)
    .filter((client) => matchesClientSearch(client, search));
  const visibleClients = matchedClients.slice(0, visibleCount);
  const tagFor = (client: Client) => history.get(clientHistoryKey(client))?.tag || client.clientType;
  const historyLine = (client: Client) => {
    const summary = history.get(clientHistoryKey(client));
    if (!summary) return null;
    return `Última visita ${formatFinancialDate(summary.lastVisit, financialTimezone)} · ${summary.visits} visita${summary.visits === 1 ? '' : 's'} · total ${formatCurrency(summary.totalSpent)}`;
  };
  return (
                        <>
                           <div className="ui-clients-search">
                             <Search size={17} aria-hidden="true" />
                             <Input
                               label="Buscar cliente"
                               type="search"
                               value={search}
                               onChange={(event) => { setSearch(event.target.value); setVisibleCount(50); }}
                               placeholder="Nome, telefone, serviço ou barbeiro"
                             />
                           </div>
                           {loading ? (
                            <EmptyState
                              title="Carregando clientes…"
                              description="Buscando o histórico de atendimentos da barbearia."
                            />
                           ) : error ? (
                            <EmptyState
                              title="Não foi possível carregar os clientes."
                              description={error}
                              action={<Button variant="secondary" type="button" className="mt-5" onClick={() => window.location.reload()}>Tentar novamente</Button>}
                            />
                           ) : !searching && filteredClients.length === 0 ? (
                            <EmptyState
                              title={selectedBarberFilter === 'TODOS' ? 'Nenhum atendimento registrado ainda.' : `Nenhum atendimento para ${selectedBarberLabel}.`}
                              description="Quando um atendimento for concluído na Agenda, o histórico do cliente aparecerá aqui. A busca acima encontra clientes de qualquer data."
                            />
                           ) : matchedClients.length === 0 ? (
                            <EmptyState
                              title="Nenhum cliente encontrado nesta busca."
                              description="A busca cobre todos os registros. Confira o nome, telefone, serviço ou barbeiro digitado."
                              action={<Button variant="secondary" type="button" className="mt-5" onClick={() => setSearch('')}>Limpar busca</Button>}
                            />
                           ) : (
                                <>
                                    {/* Mobile View: Cards */}
                                    <div className="md:hidden p-4 space-y-3">
                                        {visibleClients.map(c => (
                                            <div key={c.id} className={`ui-owner-record-card relative transition-colors ${tagFor(c) === ClientType.NEW ? 'border-l-4 border-l-accent-500' : 'border-l-4 border-l-accent-600'}`}>
                                                
                                                <div className="flex justify-between items-start mb-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className="ui-owner-badge flex items-center gap-1 rounded px-2 py-1 font-mono text-xs">
                                                            <Clock size={12}/> {formatFinancialTime(c.timestamp, financialTimezone)}
                                                        </span>
                                                        <span className={`text-xs font-bold px-2 py-1 rounded ${tagFor(c) === ClientType.NEW ? 'bg-[var(--accent-soft)] text-accent-500' : 'bg-surface text-foreground border border-border'}`}>
                                                            {tagFor(c) === ClientType.NEW ? 'NOVO' : 'CASA'}
                                                        </span>
                                                    </div>
                                                    <span className="text-lg font-bold text-foreground">
                                                        {formatCurrency(c.totalValue)}
                                                    </span>
                                                </div>

                                                <div className="mb-4">
                                                    <h3 className="flex items-center gap-2 text-lg font-bold text-foreground">
                                                        <Avatar name={c.name} size="sm" />
                                                        {c.name}
                                                    </h3>
                                                    {historyLine(c) && (
                                                      <p className="mt-1 text-xs text-muted-foreground">{historyLine(c)}</p>
                                                    )}
                                                    <p className="mt-1 flex items-center gap-1 text-sm text-foreground">
                                                        <Scissors size={14} className="text-muted-foreground"/>
                                                        {c.serviceType}
                                                        {c.extraValue > 0 && <span className="ml-1 text-xs text-muted-foreground">(+Adic)</span>}
                                                    </p>
                                                    {c.products && c.products.length > 0 && (
                                                        <div className="flex flex-wrap gap-1 mt-2">
                                                            {c.products.map(p => (
                                                                <span key={p.id} className="ui-owner-badge rounded px-2 py-0.5 text-xs">
                                                                    + {p.name}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                    <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                                                        <User size={12}/> Barbeiro: {c.barberName}
                                                    </p>
                                                </div>

                                                <div className="flex gap-3 border-t border-border pt-3">
                                                    <button 
                                                        onClick={() => handleEditClient(c)} 
                                                        aria-label={`${getClientHistoryEditLabel(c, appointments)} atendimento de ${c.name}`}
                                                        className="flex-1 flex items-center justify-center gap-2 bg-[#1f4a38]/10 text-[#1f4a38] py-2.5 rounded-md text-sm font-bold active:bg-[#1f4a38]/20 transition-colors"
                                                    >
                                                        <Pencil size={16}/> {getClientHistoryEditLabel(c, appointments)}
                                                    </button>
                                                    {canDeleteClientHistory(c, shouldUseLocalFallback) && <button
                                                        onClick={() => setPendingDelete(c)} 
                                                        className="flex-1 flex items-center justify-center gap-2 bg-[#b3261e]/10 text-[#b3261e] py-2.5 rounded-md text-sm font-bold active:bg-[#b3261e]/20 transition-colors"
                                                    >
                                                        <Trash2 size={16}/> Excluir
                                                    </button>}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Desktop View: Table */}
                                    <div className="hidden md:block overflow-x-auto">
                                        <table className="w-full text-left">
                                            <thead className="ui-owner-table-head text-xs uppercase">
                                                <tr>
                                                    <th className="p-4">Hora</th>
                                                    <th className="p-4">Cliente</th>
                                                    <th className="p-4">Serviço</th>
                                                    <th className="p-4 text-right">Valor</th>
                                                    <th className="p-4 w-20"></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {visibleClients.map(c => (
                                                    <tr key={c.id} className="ui-owner-table-row group">
                                                        <td className="p-4 font-mono text-xs whitespace-nowrap text-muted-foreground">{formatFinancialTime(c.timestamp, financialTimezone)}</td>
                                                        <td className="min-w-[100px] p-4 font-medium text-foreground">
                                                            <span className="ui-clients-name">
                                                              <Avatar name={c.name} size="sm" />
                                                              <span>
                                                                {c.name}
                                                                <span className={`block text-xs ${tagFor(c) === ClientType.NEW ? 'text-accent-500 font-bold' : 'text-muted-foreground'}`}>{tagFor(c)}</span>
                                                                {historyLine(c) && <span className="block text-xs font-normal text-muted-foreground">{historyLine(c)}</span>}
                                                              </span>
                                                            </span>
                                                        </td>
                                                        <td className="p-4 text-sm whitespace-nowrap text-foreground">
                                                            {c.serviceType}
                                                            {c.products && c.products.length > 0 && (
                                                                <span className="text-accent-500 text-xs block">
                                                                    + {c.products.length} Prod.
                                                                </span>
                                                            )}
                                                            {c.extraValue > 0 && <span className="ml-1 text-xs text-muted-foreground">+{c.extraValue}</span>}
                                                        </td>
                                                        <td className="p-4 text-right font-bold text-foreground whitespace-nowrap">{formatCurrency(c.totalValue)}</td>
                                                        <td className="p-4 flex justify-end gap-2">
                                                            <button onClick={() => handleEditClient(c)} aria-label={`${getClientHistoryEditLabel(c, appointments)} atendimento de ${c.name}`} className="text-[#1f4a38] hover:bg-[#1f4a38]/10 p-2 rounded"><Pencil size={16}/></button>
                                                            {canDeleteClientHistory(c, shouldUseLocalFallback) && <button onClick={() => setPendingDelete(c)} aria-label={`Excluir atendimento de ${c.name}`} className="text-[#b3261e] hover:bg-[#b3261e]/10 p-2 rounded"><Trash2 size={16}/></button>}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </>
                           )}
                           {matchedClients.length > visibleClients.length && (
                             <div className="p-4 text-center">
                               <p className="mb-2 text-sm text-muted-foreground">
                                 Mostrando {visibleClients.length} de {matchedClients.length} registros{searching ? ' encontrados em todo o histórico' : ''}.
                               </p>
                               <Button variant="secondary" type="button" onClick={() => setVisibleCount((count) => count + 50)}>
                                 Mostrar mais
                               </Button>
                             </div>
                           )}
                           <ConfirmDialog
                             open={pendingDelete !== null}
                             title="Excluir este atendimento?"
                             description={pendingDelete ? `O registro de ${pendingDelete.name} será removido do histórico.` : undefined}
                             confirmLabel="Excluir"
                             destructive
                             onCancel={() => setPendingDelete(null)}
                             onConfirm={() => {
                               if (pendingDelete) handleDeleteClient(pendingDelete.id);
                               setPendingDelete(null);
                             }}
                           />
                        </>
  );
};
