import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  Avatar,
  ConfirmDialog,
  Drawer,
  Modal,
  Select,
  Table,
  Tabs,
  getAvatarInitials
} from '../../components/ui';
import { ToastContainer } from '../../components/ui/Toast';

describe('componentes padronizados do redesign (etapa 6)', () => {
  it('avatar usa iniciais sem foto e imagem com foto', () => {
    expect(getAvatarInitials('Leo Silva')).toBe('LS');
    expect(getAvatarInitials('Gabriel')).toBe('G');
    expect(renderToStaticMarkup(<Avatar name="Leo Silva" />)).toContain('LS');
    expect(renderToStaticMarkup(<Avatar name="Leo Silva" src="/foto.jpg" />)).toContain('/foto.jpg');
  });

  it('modal expõe diálogo modal rotulado e fecha pelo botão', () => {
    const html = renderToStaticMarkup(
      <Modal open title="Editar horário" description="Confira os dados." onClose={vi.fn()}>
        <p>Conteúdo</p>
      </Modal>
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Editar horário');
    expect(html).toContain('aria-label="Fechar"');
    expect(renderToStaticMarkup(
      <Modal open={false} title="Oculto" onClose={vi.fn()}><p>x</p></Modal>
    )).toBe('');
  });

  it('confirm dialog mantém voltar e confirmar separados', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog
        open
        title="Excluir atendimento?"
        description="Esta ação remove o registro."
        confirmLabel="Excluir"
        destructive
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(html).toContain('Excluir atendimento?');
    expect(html).toContain('Voltar');
    expect(html).toContain('Excluir');
    expect(html).toContain('ui-button-danger');
  });

  it('toast anuncia por aria-live e erro é assertivo', () => {
    const html = renderToStaticMarkup(
      <ToastContainer
        toasts={[
          { id: '1', message: 'Salvo!', type: 'success' },
          { id: '2', message: 'Falhou.', type: 'error' }
        ]}
        removeToast={vi.fn()}
      />
    );
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-label="Fechar notificação"');
  });

  it('abas, tabela responsiva, gaveta e select têm papéis acessíveis', () => {
    const html = renderToStaticMarkup(
      <div>
        <Tabs
          label="Visão de relatórios"
          items={[{ id: 'sales', label: 'Vendas' }, { id: 'commissions', label: 'Comissões' }]}
          activeId="commissions"
          onChange={vi.fn()}
        />
        <Table label="Comissões de dezembro">
          <thead><tr><th scope="col">Profissional</th></tr></thead>
          <tbody><tr><td>Leo</td></tr></tbody>
        </Table>
        <Select label="Profissional" defaultValue="TODOS">
          <option value="TODOS">Todos</option>
        </Select>
        <Drawer open title="Barbearia" label="Navegação mobile" onClose={vi.fn()}>
          <p>Menu</p>
        </Drawer>
      </div>
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Comissões de dezembro"');
    expect(html).toContain('ui-table');
    expect(html).toContain('Profissional');
    expect(html).toContain('aria-label="Navegação mobile"');
  });

  it('estilos das primitivas usam tokens e números tabulares', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
    for (const selector of ['.ui-dialog', '.ui-toast-region', '.ui-tabs', '.ui-table', '.ui-drawer', '.ui-avatar']) {
      expect(css).toContain(selector);
    }
    expect(css).toContain('font-variant-numeric: tabular-nums');
  });
});
