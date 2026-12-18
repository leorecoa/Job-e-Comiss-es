import React, { useRef } from 'react';
import { cx } from './cx';

export interface TabItem {
  id: string;
  label: string;
}

export interface TabsProps {
  label: string;
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}

/**
 * Abas do redesign (etapa 6): `tablist` com setas do teclado movendo o
 * foco e a seleção, como manda o padrão de abas acessível. Quem chama
 * renderiza o painel da aba ativa.
 */
export const Tabs: React.FC<TabsProps> = ({ label, items, activeId, onChange, className }) => {
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = items.findIndex((item) => item.id === activeId);
    const next = event.key === 'ArrowRight'
      ? items[(index + 1) % items.length]
      : items[(index - 1 + items.length) % items.length];
    onChange(next.id);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-tab-id="${next.id}"]`)
      ?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={cx('ui-tabs', className)}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          data-tab-id={item.id}
          aria-selected={activeId === item.id}
          tabIndex={activeId === item.id ? 0 : -1}
          className="ui-tab"
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
};
