import { afterEach, describe, expect, it } from "vitest";
import { neuronColor, shade } from "../format";

function setTheme(theme: "dark" | "light", hc = false) {
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: { dataset: { theme }, classList: { contains: (c: string) => hc && c === "hc" } },
  };
}

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe("cor dos Neurônios por tema", () => {
  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it("tema escuro: cores escuras são clareadas até 4,5:1 (comportamento original)", () => {
    setTheme("dark");
    expect(ratio(neuronColor(1, "#101010"), "#0b0d10")).toBeGreaterThanOrEqual(4.5);
    expect(neuronColor(1, "#ff8a12")).toBe("#ff8a12"); // cor já legível não muda
  });

  it("tema claro: amarelos ficam legíveis sem virar cinza/oliva", () => {
    setTheme("light");
    const c = neuronColor(1, "#ffe14d");
    expect(ratio(c, "#fbfaf8")).toBeGreaterThanOrEqual(2);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(b + 80); // continua um tom quente
    expect(r).toBeGreaterThanOrEqual(g);
  });

  it("modo de acessibilidade no claro: mínimo de 3:1", () => {
    setTheme("light", true);
    expect(ratio(neuronColor(1, "#ffe14d"), "#fbfaf8")).toBeGreaterThanOrEqual(3);
  });

  it("shade mistura com branco ou preto", () => {
    expect(shade("#000000", 1)).toBe("#ffffff");
    expect(shade("#ffffff", -1)).toBe("#000000");
  });
});
