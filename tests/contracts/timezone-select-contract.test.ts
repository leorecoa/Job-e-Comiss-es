import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BRAZIL_TIMEZONES, timezoneOptions } from '../../utils/brazilTimezones';

/**
 * Regressão do fuso horário como texto livre na Gestão: o dono tinha de
 * digitar "America/Recife" na mão, sem lista para escolher. Os dois blocos
 * (financeiro e operacional) usam o seletor brasileiro compartilhado, e
 * valor salvo fora da lista continua como opção atual selecionada.
 */
const financial = readFileSync('components/FinancialTimezoneSettings.tsx', 'utf8');
const operational = readFileSync('components/OperationalTimezoneSettings.tsx', 'utf8');

describe('fuso horário na Gestão: seletor, nunca texto livre', () => {
  it.each([['financeiro', financial], ['operacional', operational]])(
    'bloco %s usa o seletor compartilhado, sem campo de texto de fuso', (_name, source) => {
      expect(source).toContain('<TimezoneSelect');
      expect(source).not.toMatch(/<Input[^>]*timezone/);
      expect(source).not.toContain('(ex.: America/Sao_Paulo)</Label>');
    });

  it('lista cobre os fusos IANA brasileiros com nome amigável', () => {
    const values = BRAZIL_TIMEZONES.map(option => option.value);
    expect(values).toEqual([
      'America/Noronha', 'America/Belem', 'America/Fortaleza', 'America/Recife',
      'America/Araguaina', 'America/Maceio', 'America/Bahia', 'America/Sao_Paulo',
      'America/Campo_Grande', 'America/Cuiaba', 'America/Santarem',
      'America/Porto_Velho', 'America/Boa_Vista', 'America/Manaus',
      'America/Eirunepe', 'America/Rio_Branco',
    ]);
    for (const option of BRAZIL_TIMEZONES) {
      expect(option.label).toContain(`(${option.value})`);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: option.value })).not.toThrow();
    }
    expect(BRAZIL_TIMEZONES.find(o => o.value === 'America/Recife')?.label).toContain('Recife');
    expect(BRAZIL_TIMEZONES.find(o => o.value === 'America/Bahia')?.label).toContain('Salvador');
  });

  it('valor salvo fora da lista continua como opção atual, sem apagar', () => {
    const options = timezoneOptions('America/New_York');
    expect(options[0]).toEqual({ value: 'America/New_York', label: 'Atual: America/New_York' });
    expect(options).toHaveLength(BRAZIL_TIMEZONES.length + 1);
    expect(timezoneOptions('America/Recife')).toEqual(BRAZIL_TIMEZONES);
    expect(timezoneOptions(null)).toEqual(BRAZIL_TIMEZONES);
    expect(timezoneOptions('')).toEqual(BRAZIL_TIMEZONES);
  });
});
