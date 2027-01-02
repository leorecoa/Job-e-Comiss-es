import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Menu, Power, Scissors } from 'lucide-react';
import { Avatar, Badge, Button, ConfirmDialog, Drawer } from './ui';

export type DashboardNavigationItem = {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
};

type DashboardShellProps = {
  barbershopName: string;
  userName: string;
  roleLabel: string;
  activeItemId: string;
  items: DashboardNavigationItem[];
  /** Barra inferior do celular (5 itens). Sem ela, só a gaveta lateral. */
  bottomItems?: DashboardNavigationItem[];
  activeBottomItemId?: string;
  onNavigate: (itemId: string) => void;
  onLogout: () => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
};

const NavigationItems: React.FC<{
  activeItemId: string;
  items: DashboardNavigationItem[];
  collapsed?: boolean;
  onNavigate: (itemId: string) => void;
}> = ({ activeItemId, items, collapsed = false, onNavigate }) => (
  <div className="ui-dashboard-nav-list">
    {items.map((item) => (
      <button
        key={item.id}
        type="button"
        className="ui-dashboard-nav-item"
        aria-current={activeItemId === item.id ? 'page' : undefined}
        aria-label={collapsed ? item.label : undefined}
        title={collapsed ? item.label : undefined}
        onClick={() => onNavigate(item.id)}
      >
        <span className="ui-dashboard-nav-icon" aria-hidden="true">{item.icon}</span>
        <span className="ui-dashboard-nav-label">{item.label}</span>
      </button>
    ))}
  </div>
);

/**
 * Casca do painel: sidebar de 240px colapsável no desktop, barra
 * inferior flutuante de 5 itens no celular e gaveta lateral para as
 * seções restantes. Só apresentação: os ids continuam mapeando as views
 * existentes, sem rota nova.
 */
export const DashboardShell: React.FC<DashboardShellProps> = ({
  barbershopName,
  userName,
  roleLabel,
  activeItemId,
  items,
  bottomItems,
  activeBottomItemId,
  onNavigate,
  onLogout,
  headerAction,
  children
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [bottomNavCompact, setBottomNavCompact] = useState(false);

  // Barra flutuante encolhe ao rolar a página e volta ao topo.
  // Só apresentação: itens, ids e navegação não mudam.
  useEffect(() => {
    if (!bottomItems || bottomItems.length === 0) return;
    const onScroll = () => setBottomNavCompact(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [bottomItems]);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const activeItem = items.find((item) => item.id === activeItemId) || items[0];

  const navigate = (itemId: string) => {
    onNavigate(itemId);
    setMobileOpen(false);
    menuButtonRef.current?.focus();
  };

  const requestLogout = () => setConfirmingLogout(true);

  return (
    <div className={`ui-dashboard-shell${collapsed ? ' ui-dashboard-shell-collapsed' : ''}`}>
      <aside className="ui-dashboard-sidebar" aria-label="Navegação principal do dono">
        <div className="ui-dashboard-brand">
          <span className="ui-dashboard-brand-mark"><Scissors size={20} aria-hidden="true" /></span>
          <div className="ui-dashboard-name-group">
            <strong title={barbershopName}>{barbershopName}</strong>
            <Badge>{roleLabel}</Badge>
          </div>
        </div>
        <nav aria-label="Seções do painel">
          <NavigationItems activeItemId={activeItemId} items={items} collapsed={collapsed} onNavigate={navigate} />
        </nav>
        <div className="ui-dashboard-user">
          <div className="ui-dashboard-user-row">
            <Avatar name={userName} size="sm" />
            <div className="ui-dashboard-user-copy">
              <span>Conta ativa</span>
              <strong title={userName}>{userName}</strong>
            </div>
          </div>
          <Button variant="secondary" className="ui-logout-button" type="button" onClick={requestLogout} aria-label={collapsed ? 'Sair' : undefined} title={collapsed ? 'Sair' : undefined}>
            <Power size={18} strokeWidth={2} aria-hidden="true" /> <span className="ui-dashboard-nav-label">Sair</span>
          </Button>
          <button
            type="button"
            className="ui-dashboard-collapse"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expandir navegação' : 'Recolher navegação'}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <ChevronRight size={17} aria-hidden="true" /> : <ChevronLeft size={17} aria-hidden="true" />}
            <span className="ui-dashboard-nav-label">Recolher</span>
          </button>
        </div>
      </aside>

      <div className="ui-dashboard-workspace">
        <header className="ui-dashboard-header">
          <button
            ref={menuButtonRef}
            type="button"
            className="ui-dashboard-menu-button"
            aria-label="Abrir navegação"
            aria-expanded={mobileOpen}
            aria-controls="owner-mobile-navigation"
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={20} aria-hidden="true" />
          </button>
          <div className="ui-dashboard-section-heading">
            <span>{barbershopName}</span>
            <h1>{activeItem?.label}</h1>
            <p>{activeItem?.description}</p>
          </div>
          <div className="ui-dashboard-header-user">
            {headerAction}
            <Avatar name={userName} size="sm" />
            <span className="ui-dashboard-header-user-name" title={userName}>{userName}</span>
            <button type="button" className="ui-dashboard-header-logout ui-logout-button" aria-label="Sair da conta" title="Sair" onClick={requestLogout}>
              <Power size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="ui-dashboard-main" id="owner-main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      {bottomItems && bottomItems.length > 0 && (
        <nav
          className={`ui-dashboard-bottom-nav${bottomNavCompact ? ' ui-dashboard-bottom-nav-compact' : ''}`}
          aria-label="Navegação principal"
        >
          {bottomItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="ui-dashboard-bottom-item"
              aria-label={item.label}
              aria-current={activeBottomItemId === item.id ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="ui-dashboard-nav-icon" aria-hidden="true">{item.icon}</span>
              <span className="ui-dashboard-bottom-label">{item.label}</span>
            </button>
          ))}
        </nav>
      )}

      <Drawer
        open={mobileOpen}
        id="owner-mobile-navigation"
        title={barbershopName}
        label="Navegação mobile"
        closeLabel="Fechar navegação"
        onClose={() => setMobileOpen(false)}
        footer={(
          <Button variant="secondary" className="ui-logout-button" type="button" onClick={requestLogout}>
            <Power size={18} strokeWidth={2} aria-hidden="true" /> Sair
          </Button>
        )}
      >
        <nav aria-label="Seções do painel mobile">
          <NavigationItems activeItemId={activeItemId} items={items} onNavigate={navigate} />
        </nav>
      </Drawer>

      <ConfirmDialog
        open={confirmingLogout}
        title="Quer sair por agora?"
        description="Seus dados ficam salvos e você volta quando quiser."
        confirmLabel="Sair"
        cancelLabel="Continuar aqui"
        onCancel={() => setConfirmingLogout(false)}
        onConfirm={() => {
          setConfirmingLogout(false);
          onLogout();
        }}
      />
    </div>
  );
};
