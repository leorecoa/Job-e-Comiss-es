import { describe, expect, it } from 'vitest';
import { ClientType, ServiceType, type Appointment, type Client } from '../../types';
import {
  buildMessageQueue,
  DEFAULT_MESSAGE_TEMPLATES,
  normalizeMessagePhone,
  renderMessageTemplate,
  resolveMessageTemplates
} from '../../utils/messageQueue';

const now = new Date('2026-12-18T15:00:00.000Z'); // 12h em America/Sao_Paulo
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();
const daysAgo = (days: number) => now.getTime() - days * 24 * 60 * 60 * 1000;

const appointment = (overrides: Partial<Appointment>): Appointment => ({
  id: 'a1',
  barbershopId: 'shop-1',
  clientName: 'Carlos Silva',
  clientPhone: '(81) 99999-1234',
  barberName: 'Léo',
  serviceType: 'Corte',
  serviceValue: 50,
  startAt: hoursFromNow(5),
  endAt: hoursFromNow(6),
  status: 'scheduled',
  createdAt: hoursFromNow(-24),
  updatedAt: hoursFromNow(-24),
  ...overrides
});

const client = (overrides: Partial<Client>): Client => ({
  id: 'c1',
  name: 'Marcos Souza',
  phone: '81988887777',
  barberName: 'Gabriel',
  serviceType: ServiceType.CUT,
  clientType: ClientType.RETURNING,
  serviceValue: 50,
  extraValue: 0,
  totalValue: 50,
  commissionValue: 25,
  timestamp: daysAgo(45),
  products: [],
  ...overrides
});

const baseInput = {
  appointments: [] as Appointment[],
  clients: [] as Client[],
  barbershopId: 'shop-1',
  barbershopName: 'GAP Barber',
  bookingUrl: 'https://exemplo.test/book/gap',
  now,
  timezone: 'America/Sao_Paulo'
};

describe('fila de mensagens assistidas (fase 6)', () => {
  it('gera lembrete dentro de 48h com dados certos e link wa.me pré-preenchido', () => {
    const queue = buildMessageQueue({ ...baseInput, appointments: [appointment({})] });
    expect(queue).toHaveLength(1);
    expect(queue[0].kind).toBe('reminder');
    expect(queue[0].dispatchKey).toBe('reminder:a1');
    expect(queue[0].clientPhone).toBe('81999991234');
    expect(queue[0].message).toContain('Carlos');
    expect(queue[0].message).toContain('Corte');
    expect(queue[0].message).toContain('Léo');
    expect(queue[0].message).toContain('18/12/2026');
    expect(queue[0].message).toContain('17:00');
    expect(queue[0].whatsappUrl.startsWith('https://wa.me/5581999991234?text=')).toBe(true);
    expect(decodeURIComponent(queue[0].whatsappUrl.split('text=')[1])).toBe(queue[0].message);
  });

  it('pede confirmação fora da janela do lembrete e não duplica os dois avisos', () => {
    const queue = buildMessageQueue({
      ...baseInput,
      appointments: [appointment({ id: 'a2', startAt: hoursFromNow(24 * 4), endAt: hoursFromNow(24 * 4 + 1) })]
    });
    expect(queue.map((item) => item.kind)).toEqual(['confirmation']);
    expect(queue[0].message).toContain('Pode confirmar');
  });

  it('avisa cancelamento recente e ignora cancelamento antigo', () => {
    const queue = buildMessageQueue({
      ...baseInput,
      appointments: [
        appointment({ id: 'a3', status: 'cancelled', updatedAt: hoursFromNow(-2) }),
        appointment({ id: 'a4', status: 'cancelled', updatedAt: hoursFromNow(-24 * 10) })
      ]
    });
    expect(queue.map((item) => item.dispatchKey)).toEqual(['cancellation:a3']);
    expect(queue[0].message).toContain('foi cancelado');
    expect(queue[0].message).toContain('https://exemplo.test/book/gap');
  });

  it('recupera inativo sem horário futuro e ignora quem já voltou ou tem horário', () => {
    const queue = buildMessageQueue({
      ...baseInput,
      clients: [
        client({}),
        client({ id: 'c2', name: 'Recente', phone: '81977776666', timestamp: daysAgo(5) }),
        client({ id: 'c3', name: 'Com Horário', phone: '81966665555' })
      ],
      appointments: [appointment({ id: 'a5', clientPhone: '(81) 96666-5555', startAt: hoursFromNow(30), endAt: hoursFromNow(31) })]
    });
    const inactive = queue.filter((item) => item.kind === 'inactive');
    expect(inactive).toHaveLength(1);
    expect(inactive[0].clientName).toBe('Marcos Souza');
    expect(inactive[0].detail).toContain('45 dias');
  });

  it('não repete enviado, respeita opt-out e isola outro tenant', () => {
    const appointments = [
      appointment({ id: 'a6' }),
      appointment({ id: 'a7', clientPhone: '81911112222' }),
      appointment({ id: 'a8', barbershopId: 'outra-barbearia', clientPhone: '81933334444' })
    ];
    const queue = buildMessageQueue({
      ...baseInput,
      appointments,
      sentKeys: new Set(['reminder:a6']),
      optOutPhones: new Set(['+55 (81) 91111-2222'])
    });
    expect(queue).toHaveLength(0);

    const withSent = buildMessageQueue({
      ...baseInput,
      appointments,
      sentKeys: new Set(['reminder:a6']),
      includeSent: true
    });
    expect(withSent.find((item) => item.dispatchKey === 'reminder:a6')?.sent).toBe(true);
    expect(withSent.some((item) => item.appointmentId === 'a8')).toBe(false);
  });

  it('ignora telefone inválido e usa modelo editável da barbearia', () => {
    const queue = buildMessageQueue({
      ...baseInput,
      appointments: [
        appointment({ id: 'a9', clientPhone: '123' }),
        appointment({ id: 'a10' })
      ],
      templates: { reminder: 'Oi {nome}, {servico} amanhã na {barbearia}!' }
    });
    expect(queue).toHaveLength(1);
    expect(queue[0].message).toBe('Oi Carlos, Corte amanhã na GAP Barber!');
  });

  it('ignora agendamento sem barbearia e não trata como da barbearia atual', () => {
    const queue = buildMessageQueue({
      ...baseInput,
      appointments: [
        appointment({ id: 'sem-tenant', barbershopId: undefined }),
        appointment({ id: 'tenant-vazio', barbershopId: '' }),
        appointment({ id: 'da-barbearia' })
      ]
    });
    expect(queue.map((item) => item.appointmentId)).toEqual(['da-barbearia']);

    const semBarbeariaAtual = buildMessageQueue({
      ...baseInput,
      barbershopId: undefined,
      appointments: [appointment({})],
      clients: [client({})]
    });
    expect(semBarbeariaAtual).toEqual([]);
  });

  it('modelo vazio restaura o texto padrão em vez de gerar mensagem vazia', () => {
    expect(resolveMessageTemplates({ reminder: '' }).reminder)
      .toBe(DEFAULT_MESSAGE_TEMPLATES.reminder);
    expect(resolveMessageTemplates({ reminder: '   ' }).reminder)
      .toBe(DEFAULT_MESSAGE_TEMPLATES.reminder);
    expect(resolveMessageTemplates({ reminder: 'Oi {nome}' }).reminder).toBe('Oi {nome}');
    const queue = buildMessageQueue({
      ...baseInput,
      appointments: [appointment({})],
      templates: { reminder: '' }
    });
    expect(queue).toHaveLength(1);
    expect(queue[0].message).toContain('Carlos');
    expect(queue[0].message.length).toBeGreaterThan(20);
  });

  it('normaliza telefone e renderiza marcadores desconhecidos sem quebrar', () => {
    expect(normalizeMessagePhone('+55 81 99999-1234')).toBe('81999991234');
    expect(normalizeMessagePhone('99999-1234')).toBeNull();
    expect(renderMessageTemplate('Olá {nome} {extra}', { nome: 'Ana' })).toBe('Olá Ana {extra}');
  });
});
