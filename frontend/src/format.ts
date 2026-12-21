import { currentTheme } from "./interface";

const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function formatDate(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return `Hoje, ${time}`;
  if (diffDays === 1) return `Ontem, ${time}`;
  const year = date.getFullYear() !== now.getFullYear() ? ` ${date.getFullYear()}` : "";
  return `${date.getDate()} ${months[date.getMonth()]}${year}, ${time}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${units[unit]}`;
}

export function plural(count: number, singular: string, pluralForm: string) {
  return `${count.toLocaleString("pt-BR")} ${count === 1 ? singular : pluralForm}`;
}

// Paleta oficial do UNBRIS (ver IMG/): amarelo → laranja → vermelho.
const accents = ["#ffb000", "#ff6b1a", "#ff3347", "#f9c80e", "#ff7034", "#f32945"];
export const accentFor = (id: number) => accents[id % accents.length];

// Tons sugeridos para a cor dos Neurônios, derivados da identidade visual (o seletor livre aceita qualquer cor).
export const NEURON_PALETTE = ["#ffe14d", "#ffc515", "#ffb000", "#ff8a12", "#ff6b1a", "#ff4c38", "#f42b3f", "#e8336d"];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

function luminance([r, g, b]: [number, number, number]) {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Mistura a cor com branco (amount > 0) ou preto (amount < 0). */
export function shade(hex: string, amount: number) {
  const rgb = hexToRgb(hex);
  const target = amount >= 0 ? 255 : 0;
  const t = Math.abs(amount);
  return toHex(rgb.map((v) => v + (target - v) * t));
}

/**
 * Cor de exibição de um Neurônio: a cor escolhida pelo usuário ou a cor padrão da identidade.
 * Ajustada ao tema ativo para manter nós e Sinapses legíveis:
 * - tema escuro: cores escuras demais são clareadas até contraste ≥ 4,5:1 (comportamento original);
 * - tema claro: cores claras demais são escurecidas (rumo a um marrom quente, preservando o tom âmbar)
 *   até ≥ 2:1 — o nó também tem borda mais escura que o delimita; no modo de acessibilidade, ≥ 3:1
 *   (contraste mínimo de elementos gráficos).
 */
export function neuronColor(id: number, color: string | null | undefined) {
  let hex = color && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : accentFor(id);
  const { light, highContrast } = currentTheme();
  const background = luminance(hexToRgb(light ? "#fbfaf8" : "#0b0d10"));
  const target = light ? (highContrast ? 3 : 2) : 4.5;
  const ratio = (h: string) => {
    const l = luminance(hexToRgb(h));
    return (Math.max(l, background) + 0.05) / (Math.min(l, background) + 0.05);
  };
  const warmDark = hexToRgb("#7a2e00");
  for (let i = 0; i < 16 && ratio(hex) < target; i++) {
    hex = light ? toHex(hexToRgb(hex).map((v, k) => v + (warmDark[k] - v) * 0.12)) : shade(hex, 0.18);
  }
  return hex;
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}
