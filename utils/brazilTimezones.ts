export interface TimezoneOption {
  value: string;
  label: string;
}

/** Fusos IANA brasileiros oferecidos na Gestão, em nome amigável. */
export const BRAZIL_TIMEZONES: TimezoneOption[] = [
  { value: 'America/Noronha', label: 'Fernando de Noronha (America/Noronha)' },
  { value: 'America/Belem', label: 'Belém (America/Belem)' },
  { value: 'America/Fortaleza', label: 'Fortaleza (America/Fortaleza)' },
  { value: 'America/Recife', label: 'Recife (America/Recife)' },
  { value: 'America/Araguaina', label: 'Araguaína (America/Araguaina)' },
  { value: 'America/Maceio', label: 'Maceió (America/Maceio)' },
  { value: 'America/Bahia', label: 'Salvador (America/Bahia)' },
  { value: 'America/Sao_Paulo', label: 'São Paulo (America/Sao_Paulo)' },
  { value: 'America/Campo_Grande', label: 'Campo Grande (America/Campo_Grande)' },
  { value: 'America/Cuiaba', label: 'Cuiabá (America/Cuiaba)' },
  { value: 'America/Santarem', label: 'Santarém (America/Santarem)' },
  { value: 'America/Porto_Velho', label: 'Porto Velho (America/Porto_Velho)' },
  { value: 'America/Boa_Vista', label: 'Boa Vista (America/Boa_Vista)' },
  { value: 'America/Manaus', label: 'Manaus (America/Manaus)' },
  { value: 'America/Eirunepe', label: 'Eirunepé (America/Eirunepe)' },
  { value: 'America/Rio_Branco', label: 'Rio Branco (America/Rio_Branco)' },
];

/**
 * Opções do seletor preservando o valor atual: fuso salvo ou sugerido fora
 * da lista brasileira continua como opção selecionada, nunca some da tela
 * nem é trocado sem a pessoa escolher outro.
 */
export const timezoneOptions = (current?: string | null): TimezoneOption[] =>
  current && !BRAZIL_TIMEZONES.some(option => option.value === current)
    ? [{ value: current, label: `Atual: ${current}` }, ...BRAZIL_TIMEZONES]
    : BRAZIL_TIMEZONES;
