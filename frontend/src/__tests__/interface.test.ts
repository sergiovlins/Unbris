import { describe, expect, it } from "vitest";
import { autoScalePercent, effectiveZoom, normalizePrefs, requestedPercent } from "../interface";

describe("escala da interface", () => {
  it("automático: 135% em Full HD, 100% até 1366px, proporcional entre eles", () => {
    expect(autoScalePercent(1920)).toBe(135);
    expect(autoScalePercent(2560)).toBe(135);
    expect(autoScalePercent(1366)).toBe(100);
    expect(autoScalePercent(1024)).toBe(100);
    expect(autoScalePercent(1643)).toBeCloseTo(117.5, 1);
  });

  it("manual substitui o automático", () => {
    expect(requestedPercent(150, 1920)).toBe(150);
    expect(requestedPercent(100, 1920)).toBe(100);
    expect(requestedPercent("auto", 1920)).toBe(135);
  });

  it("telas estreitas limitam a escala para o layout caber", () => {
    expect(effectiveZoom("auto", 1920)).toBeCloseTo(1.35);
    expect(effectiveZoom(150, 1920)).toBeCloseTo(1.5);
    expect(effectiveZoom(150, 800)).toBeCloseTo(800 / 660, 3); // layout com barra lateral
    expect(effectiveZoom(150, 390)).toBeCloseTo(390 / 336, 3); // layout móvel
    expect(effectiveZoom(130, 320)).toBe(1);
  });

  it("preferências antigas ganham os campos novos com valores padrão", () => {
    const prefs = normalizePrefs({ theme: "light", scale: 115, high_contrast: true } as never);
    expect(prefs.effects).toEqual({ dark: "normal", light: "normal" });
    expect(prefs.scale).toBe(115);
  });
});
