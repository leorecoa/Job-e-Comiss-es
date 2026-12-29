import React from 'react';
import { Label, Select } from './ui';
import { timezoneOptions } from '../utils/brazilTimezones';

/** Seletor de fuso horário da Gestão: lista brasileira em nome amigável,
 * preservando valor salvo/sugerido fora da lista como opção atual. */
export const TimezoneSelect = ({ id, label, value, disabled, onChange }: {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) => <>
  <Label htmlFor={id}>{label}</Label>
  <Select id={id} value={value} disabled={disabled} required className="min-h-11 w-full"
    onChange={event => onChange(event.target.value)}>
    {timezoneOptions(value).map(option =>
      <option key={option.value} value={option.value}>{option.label}</option>)}
  </Select>
</>;
