import React from 'react';
import {
  BarChart3,
  Calendar,
  DollarSign,
  LifeBuoy,
  MinusCircle,
  Percent,
  Settings,
  ShieldCheck,
  Sun,
  Users
} from 'lucide-react';
import type { DashboardNavigationItem } from './DashboardShell';

// Itens de navegação do painel do dono. Hoje e Agenda são subvisões da seção
// de agendamentos; Vendas e Comissões são subvisões de Relatórios. Vales,
// Relatórios e Gestão seguem na barra lateral, sem sumir.
export function buildOwnerNavigationItems({
  isSuperAdmin,
  isSupportStaff
}: {
  isSuperAdmin: boolean;
  isSupportStaff: boolean;
}): DashboardNavigationItem[] {
  return [
    { id: 'today', label: 'Hoje', description: 'Resumo do dia e próximos horários.', icon: <Sun size={18} /> },
    { id: 'appointments', label: 'Agenda', description: 'Acompanhe horários e operação do dia.', icon: <Calendar size={18} /> },
    { id: 'clients', label: 'Clientes', description: 'Consulte os atendimentos registrados.', icon: <Users size={18} /> },
    { id: 'commissions', label: 'Comissões', description: 'Comissão calculada por profissional no período.', icon: <Percent size={18} /> },
    { id: 'vales', label: 'Vales', description: 'Acompanhe os descontos registrados.', icon: <MinusCircle size={18} /> },
    { id: 'reports', label: 'Relatórios', description: 'Analise resultados e períodos anteriores.', icon: <BarChart3 size={18} /> },
    { id: 'management', label: 'Gestão', description: 'Configure presença pública, equipe e catálogo.', icon: <Settings size={18} /> },
    ...(isSuperAdmin ? [{ id: 'platform-admin', label: 'Administração', description: 'Visão global do sistema: barbearias, assinaturas e MRR.', icon: <ShieldCheck size={18} /> }] : []),
    ...(isSupportStaff ? [{ id: 'platform-support', label: 'Suporte', description: 'Atendimento: barbearias, diagnóstico de acesso e convites.', icon: <LifeBuoy size={18} /> }] : [])
  ];
}

export function buildOwnerBottomNavigationItems(): DashboardNavigationItem[] {
  return [
    { id: 'today', label: 'Hoje', description: 'Resumo do dia e próximos horários.', icon: <Sun size={20} /> },
    { id: 'appointments', label: 'Agenda', description: 'Acompanhe horários e operação do dia.', icon: <Calendar size={20} /> },
    { id: 'clients', label: 'Clientes', description: 'Consulte os atendimentos registrados.', icon: <Users size={20} /> },
    { id: 'sales', label: 'Vendas', description: 'Faturamento e resultados do período.', icon: <DollarSign size={20} /> },
    { id: 'commissions', label: 'Comissões', description: 'Comissão calculada por profissional no período.', icon: <Percent size={20} /> }
  ];
}
