import type { InterfacePrefs } from "./types";

/**
 * Aplica as preferências da aba Interface ao documento.
 * - tema: atributo data-theme ("dark" | "light") — os tokens de cor do index.css reagem a ele;
 * - escala: propriedade CSS `zoom` no elemento raiz (texto e interface crescem juntos);
 * - modo de acessibilidade: classe `hc` (alto contraste das cores de texto).
 * Também espelha as preferências no localStorage para aplicá-las antes do primeiro desenho
 * (ver script em index.html). A fonte da verdade continua sendo o settings.json local.
 */
export const DEFAULT_INTERFACE: InterfacePrefs = { theme: "dark", scale: 100, high_contrast: false };
const STORAGE_KEY = "unbris.interface";

/**
 * Larguras mínimas (em pixels CSS efetivos) com que cada layout funciona sem rolagem horizontal.
 * Como o `zoom` não altera as media queries, em telas estreitas a escala é limitada automaticamente
 * para que o layout ativo continue cabendo (mesmo cálculo do script em index.html).
 */
const MIN_DESKTOP_WIDTH = 660; // layout com barra lateral fixa (telas > 760px)
const MIN_MOBILE_WIDTH = 336; // layout móvel (telas ≤ 760px)

export function effectiveZoom(scale: number, viewportWidth = window.innerWidth) {
  const floor = viewportWidth > 760 ? MIN_DESKTOP_WIDTH : MIN_MOBILE_WIDTH;
  return Math.max(1, Math.min(scale / 100, viewportWidth / floor));
}

let lastPrefs: InterfacePrefs = DEFAULT_INTERFACE;
let resizeBound = false;

export function applyInterface(prefs: InterfacePrefs) {
  const root = document.documentElement;
  lastPrefs = prefs;
  root.dataset.theme = prefs.theme;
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
