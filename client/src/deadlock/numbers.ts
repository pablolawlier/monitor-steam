// Números no formato brasileiro.

export const count = (value: number): string => Math.round(value).toLocaleString("pt-BR");
export const decimal = (value: number): string => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const pct = (value: number): string => `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
