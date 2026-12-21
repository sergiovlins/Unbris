import type { InterfacePrefs } from "./types";

/**
 * Aplica as preferências da aba Interface ao documento.
 * - tema: atributo data-theme ("dark" | "light") — os tokens de cor do index.css reagem a ele;
 * - escala: propriedade CSS `zoom` no elemento raiz (texto e interface crescem juntos);
 * - modo de acessibilidade: classe `hc` (alto contraste das cores de texto);
 * - efeitos visuais: atributo data-effects ("soft" | "normal" | "strong"), conforme o tema ativo.
 * Também espelha as preferências no localStorage para aplicá-las antes do primeiro desenho
 * (ver script em index.html, que repete os mesmos cálculos). A fonte da verdade é o settings.json local.
 */
export const DEFAULT_INTERFACE: InterfacePrefs = {
  theme: "dark",
  scale: "auto",
  high_contrast: false,
  effects: { dark: "normal", light: "normal" },
};
const STORAGE_KEY = "unbris.interface";

/** Modo automático (desktop-down): 135% a partir de 1920px de largura, reduzindo linearmente até 100% em 1366px. */
export const AUTO_SCALE = { maxPercent: 135, maxWidth: 1920, minPercent: 100, minWidth: 1366 };
export const MANUAL_SCALE = { min: 100, max: 150, step: 5 };

export function autoScalePercent(viewportWidth = window.innerWidth) {
  const { maxPercent, maxWidth, minPercent, minWidth } = AUTO_SCALE;
  const t = Math.max(0, Math.min(1, (viewportWidth - minWidth) / (maxWidth - minWidth)));
  return minPercent + (maxPercent - minPercent) * t;
}

/**
 * Larguras mínimas (em pixels CSS efetivos) com que cada layout funciona sem rolagem horizontal.
 * Como o `zoom` não altera as media queries, em telas estreitas a escala é limitada automaticamente
 * para que o layout ativo continue cabendo.
 */
const MIN_DESKTOP_WIDTH = 660; // layout com barra lateral fixa (telas > 760px)
const MIN_MOBILE_WIDTH = 336; // layout móvel (telas ≤ 760px)

/** Percentual pedido (automático ou manual), antes do limite de telas estreitas. */
export function requestedPercent(scale: InterfacePrefs["scale"], viewportWidth = window.innerWidth) {
  return scale === "auto" ? autoScalePercent(viewportWidth) : scale;
}

/** Fator de zoom efetivamente aplicado. */
export function effectiveZoom(scale: InterfacePrefs["scale"], viewportWidth = window.innerWidth) {
  const floor = viewportWidth > 760 ? MIN_DESKTOP_WIDTH : MIN_MOBILE_WIDTH;
  return Math.max(1, Math.min(requestedPercent(scale, viewportWidth) / 100, viewportWidth / floor));
}

let lastPrefs: InterfacePrefs = DEFAULT_INTERFACE;
let resizeBound = false;

export function normalizePrefs(prefs: Partial<InterfacePrefs> | null | undefined): InterfacePrefs {
  return {
    ...DEFAULT_INTERFACE,
    ...(prefs ?? {}),
    effects: { ...DEFAULT_INTERFACE.effects, ...(prefs?.effects ?? {}) },
  };
}

export function applyInterface(input: InterfacePrefs) {
  const prefs = normalizePrefs(input);
  const root = document.documentElement;
  lastPrefs = prefs;
  root.dataset.theme = prefs.theme;
  root.dataset.effects = prefs.effects[prefs.theme];
  root.classList.toggle("hc", prefs.high_contrast);
  root.style.setProperty("--ui-zoom", effectiveZoom(prefs.scale).toFixed(3));
  if (!resizeBound) {
    resizeBound = true;
    window.addEventListener("resize", () => root.style.setProperty("--ui-zoom", effectiveZoom(lastPrefs.scale).toFixed(3)));
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* armazenamento indisponível: as preferências continuam no settings.json */
  }
}

/** Fator de escala efetivo (zoom) do documento. */
export function uiZoom() {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-zoom"));
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function currentTheme(): { light: boolean; highContrast: boolean } {
  const root = document.documentElement;
  return { light: root.dataset.theme === "light", highContrast: root.classList.contains("hc") };
}
