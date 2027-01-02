/**
 * Rótulo de data das telas de demonstração da página pública: sempre o
 * dia atual do relógio do navegador, em pt-BR e sem dia da semana
 * (ex.: "HOJE · 01/01"), para a demonstração nunca mostrar data passada.
 */
export function formatLandingDemoDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `HOJE · ${day}/${month}`;
}

export function landingDemoDateLabel(now: Date = new Date()): string {
  return formatLandingDemoDate(now);
}
