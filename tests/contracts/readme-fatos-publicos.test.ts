import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

/**
 * Contrato dos fatos públicos do README.
 *
 * O README é a vitrine do produto e já acumulou dívida de documentação
 * quando entregas mudaram fato público sem atualizá-lo no mesmo PR.
 * Este contrato exige os fatos vigentes e barra frases desatualizadas.
 * Ao mudar um fato público (preço, piloto, cobrança, selos/Wallet,
 * migrações, identidade), atualize README e este contrato no mesmo PR.
 */
describe('README: fatos públicos vigentes', () => {
  const readme = read('README.md');

  it('usa o nome de exibição com &', () => {
    expect(readme).toContain('# Job & Comissões');
    expect(readme).not.toMatch(/Job e Comissões/);
  });

  it('publica os preços vigentes dos planos', () => {
    expect(readme).toContain('R$ 59,90/mês');
    expect(readme).toContain('R$ 89,90/mês');
    expect(readme).toContain('R$ 129,90/mês');
    expect(readme).toContain('R$ 599,00/ano');
    expect(readme).toContain('R$ 899,00/ano');
    expect(readme).toContain('R$ 1.299,00/ano');
    expect(readme).toContain('R$ 49,90/mês');
    expect(readme).toContain('R$ 79,90/mês');
  });

  it('não publica preço divergente dos planos nem da validação registrada', () => {
    const valores = [...readme.matchAll(/R\$ ?(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map(
      (match) => match[1],
    );
    // Planos vigentes e os valores históricos da validação de cobrança
    // em produção (bruto e líquido) registrados no estado atual.
    const permitidos = new Set([
      '59,90', '89,90', '129,90', '599,00', '899,00', '1.299,00',
      '49,90', '79,90', '499,00', '799,00', '5,00', '4,01'
    ]);
    expect(valores.filter((valor) => !permitidos.has(valor))).toEqual([]);
  });

  it('publica o período de teste vigente e as fundadoras sem cobrança', () => {
    const periodos = [...readme.matchAll(/(\d+) dias grátis/g)].map((match) => match[1]);
    expect(periodos).toEqual(['14']);
    expect(readme).toContain('fundadoras do piloto seguem sem cobrança');
    expect(readme).not.toMatch(/grátis para sempre/i);
  });

  it('publica selos de fidelidade com Google Wallet no Android', () => {
    expect(readme).toContain('Selos de fidelidade');
    expect(readme).toContain('Google Wallet no Android');
  });

  it('não promete carteira no iPhone', () => {
    expect(readme).not.toMatch(/Apple Wallet/i);
    expect(readme).not.toMatch(/carteira do iPhone/i);
  });

  it('publica piloto controlado e cobrança validada em produção', () => {
    expect(readme).toContain('piloto controlado');
    expect(readme).toContain(
      'cobrança por assinatura foi validada de ponta a ponta em produção em 31 de dezembro de 2026',
    );
  });

  it('não descreve a cobrança como em teste ou em ambiente de teste', () => {
    expect(readme).not.toMatch(/sandbox/i);
    expect(readme).not.toMatch(/cobrança (em|de) teste/i);
    expect(readme).not.toMatch(/em homologação/i);
  });

  it('não oferece o plano interno de validação como plano contratável', () => {
    expect(readme).not.toMatch(/validacao_cobranca/);
    expect(readme).not.toMatch(/R\$ 5,00\/mês/);
    expect(readme).not.toMatch(
      /plano (interno|de validação)[^.]{0,80}(R\$|\/mês|assine|contrate)/i,
    );
  });

  it('publica migrações vigentes e identidade visual atual', () => {
    expect(readme).toContain('migrações 001–081 aplicadas em produção');
    expect(readme).toContain('081 (validação completa do retrato do fechamento mensal');
    expect(readme).not.toContain('001–080 aplicadas');
    expect(readme).toContain('migração 082');
    expect(readme).toContain('preparada e ainda não aplicada em produção');
    expect(readme).not.toContain('001–079');
    expect(readme).not.toContain('001–076');
    expect(readme).toContain('identidade editorial clara com verde-garrafa');
  });

  it('não cita a identidade visual anterior', () => {
    expect(readme).not.toMatch(/grafite/i);
    expect(readme).not.toMatch(/dourad[oa]/i);
  });
});

describe('AGENTS.md: regra de atualização do README', () => {
  const agents = read('AGENTS.md');

  it('exige README atualizado no mesmo PR de entrega que muda fato público', () => {
    expect(agents).toContain('atualiza o README no mesmo PR');
    expect(agents).toContain('preços dos planos');
    expect(agents).toContain('estado do piloto');
    expect(agents).toContain('estado da cobrança');
    expect(agents).toContain('selos de');
    expect(agents).toContain('Google Wallet');
    expect(agents).toContain('migrações vigentes');
    expect(agents).toContain('identidade visual');
    expect(agents).toContain('tests/contracts/readme-fatos-publicos.test.ts');
  });
});
