import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LogOut, Menu, Scissors, X } from 'lucide-react';
import { Avatar, Badge, Button } from './ui';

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
 * Casca do painel (redesign, etapa 5): sidebar de 240px colapsável no
 * desktop, barra inferior de 5 itens no celular e gaveta lateral para as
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
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const activeItem = items.find((item) => item.id === activeItemId) || items[0];

  useEffect(() => {
    if (!mobileOpen) return undefined;
    closeButtonRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileOpen]);

  const navigate = (itemId: string) => {
    onNavigate(itemId);
    setMobileOpen(false);
    menuButtonRef.current?.focus();
  };

  const closeMobileNavigation = () => {
    setMobileOpen(false);
    menuButtonRef.current?.focus();
  };

  return (
    <div className={`ui-dashboard-shell${collapsed ? ' ui-dashboard-shell-collapsed' : ''}`}>
      <aside className="ui-dashboard-sidebar" aria-label="Navegação principal do owner">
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
          <Button variant="ghost" type="button" onClick={onLogout} aria-label={collapsed ? 'Sair' : undefined} title={collapsed ? 'Sair' : undefined}>
            <LogOut size={17} aria-hidden="true" /> <span className="ui-dashboard-nav-label">Sair</span>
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
            <button type="button" className="ui-dashboard-header-logout" aria-label="Sair da conta" title="Sair" onClick={onLogout}>
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="ui-dashboard-main" id="owner-main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      {bottomItems && bottomItems.length > 0 && (
        <nav className="ui-dashboard-bottom-nav" aria-label="Navegação principal">
          {bottomItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="ui-dashboard-bottom-item"
              aria-current={activeBottomItemId === item.id ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="ui-dashboard-nav-icon" aria-hidden="true">{item.icon}</span>
              <span className="ui-dashboard-bottom-label">{item.label}</span>
            </button>
          ))}
        </nav>
      )}

      {mobileOpen && (
        <div className="ui-dashboard-mobile-layer">
          <button className="ui-dashboard-backdrop" type="button" aria-label="Fechar navegação" onClick={closeMobileNavigation} />
          <aside id="owner-mobile-navigation" className="ui-dashboard-mobile-panel" aria-label="Navegação mobile">
            <div className="ui-dashboard-mobile-heading">
              <strong title={barbershopName}>{barbershopName}</strong>
              <button ref={closeButtonRef} type="button" aria-label="Fechar navegação" onClick={closeMobileNavigation}>
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Seções do painel mobile">
              <NavigationItems activeItemId={activeItemId} items={items} onNavigate={navigate} />
            </nav>
            <Button variant="secondary" type="button" onClick={onLogout}>
              <LogOut size={17} aria-hidden="true" /> Sair
            </Button>
          </aside>
        </div>
      )}
    </div>
  );
};
