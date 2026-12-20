import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MonthlySummary } from '../../components/MonthlySummary';
import { BarberDashboard } from '../../components/BarberDashboard';
import { AppSettings, Client, ClientType, ServiceType, Vale } from '../../types';
import { buildCsvContent, formatCurrency, getFinancialBarberKey } from '../../utils';
import { inFinancialRange } from '../../utils/financialTimezone';

const { jsPdfMock, autoTableMock, docMock } = vi.hoisted(() => {
  const doc = {
    setFillColor: vi.fn(),
    rect: vi.fn(),
    setDrawColor: vi.fn(),
    setLineWidth: vi.fn(),
    line: vi.fn(),
    setTextColor: vi.fn(),
    setFontSize: vi.fn(),
    setFont: vi.fn(),
    text: vi.fn(),
    roundedRect: vi.fn(),
    save: vi.fn(),
    setPage: vi.fn(),
    internal: {
      pages: [null, {}],
      pageSize: {
        height: 297
      }
    },
    lastAutoTable: {
      finalY: 150
    }
  };

  return {
    docMock: doc,
    jsPdfMock: vi.fn(function () {
      return doc;
    }),
    autoTableMock: vi.fn(() => {
      doc.lastAutoTable = { finalY: 150 };
    })
  };
});

vi.mock('jspdf', () => ({
  jsPDF: jsPdfMock
}));

vi.mock('jspdf-autotable', () => ({
  default: autoTableMock
}));

const settings: AppSettings = {
  shopName: 'Barbearia Teste',
  logoUrl: '',
  priceCut: 50,
  priceBeard: 30,
  priceCombo: 70,
  priceProduct: 0,
  products: [],
  commissionRate: 50,
  barbers: [
    {
      id: 'barber-1',
      name: 'Leo',
      barbershopId: 'shop-1',
      active: true
    }
  ],
  services: [
    {
      id: 'service-1',
      name: 'Corte',
      price: 100,
      durationMinutes: 30,
      commissionRate: 50,
      active: true
    }
  ]
};

const clients: Client[] = [
  {
    id: 'client-1',
    name: 'Cliente Um',
    barberName: 'Leo',
    serviceType: ServiceType.CUT,
    clientType: ClientType.NEW,
    serviceValue: 100,
    extraValue: 0,
    totalValue: 100,
    commissionValue: 50,
    timestamp: new Date(2026, 0, 15, 10, 0).getTime(),
    products: []
  }
];

const vales: Vale[] = [
  {
    id: 'vale-1',
    barberName: 'Leo',
    value: 10,
    description: 'Vale teste',
    timestamp: new Date(2026, 0, 16, 10, 0).getTime()
  }
];

const getTeamRows = (records: Client[], advances: Vale[] = []) => {
  const html = renderToStaticMarkup(
    <MonthlySummary clients={records} vales={advances} settings={settings}
      selectedMonth="2026-01" onMonthChange={vi.fn()} onBack={vi.fn()} />
  );
  const teamBody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  return Array.from(teamBody.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g), row => (
    Array.from(row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g), cell => cell[1])
  ));
};

describe('financial reporting clarity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps monthly/day/team/chart/PDF/CSV selection aligned at a financial month boundary', async () => {
    const records = [
      { ...clients[0], name: 'Included', barberName: 'Inside', timestamp: Date.parse('2026-10-01T02:30Z') },
      { ...clients[0], id: 'excluded', name: 'Excluded', barberName: 'Outside', timestamp: Date.parse('2026-10-01T03:30Z') }
    ];
    const zone = 'America/Recife';
    const selected = records.filter(c => inFinancialRange(c.timestamp, '2026-09-01', '2026-09-30', zone));
    expect(selected.map(c => c.name)).toEqual(['Included']);
    const html = renderToStaticMarkup(<MonthlySummary clients={records} vales={[]} settings={settings}
      selectedMonth="2026-09" financialTimezone={zone} onBack={vi.fn()} onMonthChange={vi.fn()} />);
    expect(html).toContain('Inside');
    expect(html).not.toContain('Outside');
    expect(html).toContain('30/09/2026');
    expect(html).toContain(formatCurrency(100));
    const { generateReportPDF } = await import('../../services/pdfService');
    generateReportPDF('Shop', '2026-09-30', { totalClients: 1, totalSales: 100, totalVales: 0, netCommission: 50 }, selected, [], zone);
    const pdf = JSON.stringify(autoTableMock.mock.calls);
    expect(pdf).toContain('Included');
    expect(pdf).not.toContain('Excluded');
    expect(pdf).toContain('30/09/2026 23:30');
    const csv = buildCsvContent(selected, [], zone);
    expect(csv).toContain('Included');
    expect(csv).not.toContain('Excluded');
    expect(csv).toContain('30/09/2026;23:30');
  });

  it('keeps homonymous barbers separate and aggregates renamed snapshots only by the same ID', () => {
    const rows = getTeamRows([
      { ...clients[0], barberId: 'barber-1' },
      { ...clients[0], id: 'client-2', barberId: 'barber-2', serviceValue: 60, totalValue: 60, commissionValue: 24 },
      { ...clients[0], id: 'client-3', barberId: 'barber-1', barberName: 'Leo atualizado', serviceValue: 20, totalValue: 20, commissionValue: 8 }
    ]);

    expect(rows).toEqual([
      ['Leo', '2', formatCurrency(120), formatCurrency(58), '-', formatCurrency(58)],
      ['Leo', '1', formatCurrency(60), formatCurrency(24), '-', formatCurrency(24)]
    ]);
  });

  it('preserves name-based local totals and vales for records without barber IDs', () => {
    expect(getTeamRows([clients[0], { ...clients[0], id: 'client-2' }], vales)).toEqual([
      ['Leo', '2', formatCurrency(200), formatCurrency(100), `- ${formatCurrency(10)}`, formatCurrency(90)]
    ]);
  });

  it('uses stable financial filter keys without mixing homonyms or legacy names with IDs', () => {
    const first = { ...clients[0], barberId: 'barber-1' };
    const second = { ...clients[0], id: 'client-2', barberId: 'barber-2' };
    const renamed = { ...first, id: 'client-3', barberName: 'Leo atualizado' };
    const selectedKey = getFinancialBarberKey(first);

    expect([first, second, renamed, clients[0]].filter(client => getFinancialBarberKey(client) === selectedKey))
      .toEqual([first, renamed]);
    expect(getFinancialBarberKey(clients[0])).toBe(getFinancialBarberKey(vales[0]));
    expect(getFinancialBarberKey({ barberId: 'Leo', barberName: 'Leo' }))
      .not.toBe(getFinancialBarberKey(clients[0]));
  });

  it('labels owner monthly summary as gross revenue, calculated commission, and estimated balances', () => {
    const html = renderToStaticMarkup(
      <MonthlySummary
        clients={clients}
        vales={vales}
        settings={settings}
        selectedMonth="2026-01"
        onMonthChange={vi.fn()}
        onBack={vi.fn()}
      />
    );

    expect(html).toContain('Resumo financeiro mensal');
    expect(html).toContain('Período analisado:');
    expect(html).toContain('Faturamento bruto');
    expect(html).toContain('Comissão calculada');
    expect(html).toContain('Líquido estimado da barbearia');
    expect(html).toContain('Saldo estimado da equipe');
    expect(html).toContain('O pagamento efetivo é registrado na tela de Comissões');
    expect(html).not.toContain('Comissões a Pagar');
    expect(html).not.toContain('A Receber');
  });

  it('does not expose financial metrics in the barber dashboard', () => {
    const html = renderToStaticMarkup(
      <BarberDashboard
        authSession={{
          userId: 'barber-user',
          email: 'barber@example.com',
          role: 'barber',
          displayName: 'Leo',
          barbershopId: 'shop-1',
          barberId: 'barber-1'
        }}
        appointments={[]}
        settings={settings}
        onCreateAppointment={vi.fn()}
        addToast={vi.fn()}
        onSignOut={vi.fn()}
      />
    );

    expect(html).not.toContain('Comissão calculada do dia');
    expect(html).not.toContain('Comissão calculada do mês');
    expect(html).not.toContain('pagamento de repasse');
  });

  it('uses neutral commission labels in the PDF report', async () => {
    const { generateReportPDF } = await import('../../services/pdfService');

    generateReportPDF(
      'Barbearia Teste',
      '2026-01-15',
      {
        totalClients: 1,
        totalSales: 100,
        totalVales: 10,
        netCommission: 40
      },
      clients,
      vales
    );

    const textCalls = docMock.text.mock.calls.map((call) => String(call[0]));

    expect(textCalls).toContain('FATURAMENTO BRUTO');
    expect(textCalls).toContain('SALDO ESTIMADO');
    expect(textCalls).toContain('Comissões são valores calculados com base nos atendimentos registrados; pago e pendente constam no registro de pagamento de comissão.');
    expect(textCalls.join(' ')).not.toMatch(/L.quido \(Comiss.o\)/);
  });
});
