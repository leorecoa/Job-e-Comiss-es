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

describe('tela Mensagens do dono (fase 6)', () => {
  it('mostra a fila com texto pronto, envio wa.me e ações de controle', () => {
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
    expect(html).toContain('Lembrete');
    expect(html).toContain('Carlos Silva');
    expect(html).toContain('Enviar no WhatsApp');
    expect(html).toContain('https://wa.me/5581999991234?text=');
    expect(html).toContain('Já enviei');
    expect(html).toContain('Não quer receber');
    expect(html).toContain('Editar modelos de texto');
    expect(html).toContain('sem envio automático');
  });

  it('mostra estado vazio orientando quando não há nada para enviar', () => {
    const html = renderToStaticMarkup(
      <OwnerMessageQueue
        barbershopId="shop-1"
        barbershopName="GAP Barber"
        appointments={[]}
        clients={[]}
      />
    );
    expect(html).toContain('Nenhuma mensagem aguardando.');
  });
});
