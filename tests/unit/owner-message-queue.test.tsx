import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OwnerMessageQueue } from '../../components/OwnerMessageQueue';
import type { Appointment } from '../../types';

const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const appointment: Appointment = {
  id: 'a1',
  barbershopId: 'shop-1',
  clientName: 'Carlos Silva',
  clientPhone: '(81) 99999-1234',
  barberName: 'Léo',
  serviceType: 'Corte',
  serviceValue: 50,
  startAt: tomorrow,
  endAt: tomorrow,
  status: 'confirmed',
  createdAt: tomorrow,
  updatedAt: tomorrow
};

describe('tela Mensagens do dono', () => {
  it('não mostra a fila antes de carregar enviados e opt-outs', () => {
    const html = renderToStaticMarkup(
      <OwnerMessageQueue
        barbershopId="shop-1"
        barbershopName="GAP Barber"
        bookingUrl="https://exemplo.test/book/gap"
        appointments={[appointment]}
        clients={[]}
        timezone="America/Sao_Paulo"
      />
    );
    expect(html).toContain('Mensagens para clientes');
    expect(html).toContain('Carregando mensagens');
    expect(html).toContain('sem envio automático');
    // Nada da fila pode aparecer antes das marcações carregarem: mostrar
    // antes arriscaria repetir envio ou chamar quem pediu para não receber.
    expect(html).not.toContain('Carlos Silva');
    expect(html).not.toContain('Enviar no WhatsApp');
    expect(html).not.toContain('Não quer receber');
    expect(html).not.toContain('Nenhuma mensagem aguardando.');
    expect(html).not.toContain('migração');
  });

  it('mantém o estado de carregamento também sem agendamentos', () => {
    const html = renderToStaticMarkup(
      <OwnerMessageQueue
        barbershopId="shop-1"
        barbershopName="GAP Barber"
        appointments={[]}
        clients={[]}
      />
    );
    expect(html).toContain('Carregando mensagens');
    expect(html).not.toContain('Nenhuma mensagem aguardando.');
  });
});
