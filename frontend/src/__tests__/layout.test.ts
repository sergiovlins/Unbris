import { describe, expect, it } from "vitest";
import { computeLayout, fillFor, MIN_GAP_PX, spreadFor } from "../layout";

const frame = { width: 1000, height: 700 };
const chain = (n: number) => ({
  nodes: Array.from({ length: n }, (_, i) => ({ id: i + 1 })),
  edges: Array.from({ length: Math.max(0, n - 1) }, (_, i) => ({ source: i + 1, target: i + 2 })),
});
const bbox = (pos: Record<number, { x: number; y: number }>) => {
  const xs = Object.values(pos).map((p) => p.x);
  const ys = Object.values(pos).map((p) => p.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2 };
};

describe("layout da Interface cerebral", () => {
  it("um Neurônio fica no centro", () => {
    expect(computeLayout({ nodes: [{ id: 7 }], edges: [] }, frame)).toEqual({ 7: { x: 50, y: 49 } });
  });

  it("poucos Neurônios: grupo compacto e centralizado; muitos: ocupa o quadro", () => {
    const small = bbox(computeLayout(chain(5), frame));
    const large = bbox(computeLayout(chain(40), frame));
    expect(small.w).toBeLessThan(70);
    expect(Math.abs(small.cx - 50)).toBeLessThan(1);
    expect(Math.abs(small.cy - 49)).toBeLessThan(1);
    expect(large.w).toBeGreaterThan(80);
    expect(large.h).toBeGreaterThan(74);
  });

  it("curva de densidade cresce com a quantidade de nós", () => {
    expect(spreadFor(1)).toBe(0);
    expect(spreadFor(2)).toBeLessThan(spreadFor(10));
    expect(spreadFor(100)).toBe(1);
    expect(fillFor(5)).toBe(0);
    expect(fillFor(30)).toBe(1);
  });

  it("nenhum par de nós fica sobreposto, mesmo com um nó isolado", () => {
    const data = chain(8);
    data.nodes.push({ id: 99 }); // nó sem Sinapses, que a simulação empurra para longe
    const pos = computeLayout(data, frame);
    const pts = Object.values(pos).map((p) => [(p.x / 100) * frame.width, (p.y / 100) * frame.height]);
    let min = Infinity;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) min = Math.min(min, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
    expect(min).toBeGreaterThanOrEqual(MIN_GAP_PX - 0.5);
  });

  it("posições ficam dentro do quadro e são determinísticas", () => {
    const a = computeLayout(chain(25), frame);
    expect(computeLayout(chain(25), frame)).toEqual(a);
    for (const p of Object.values(a)) {
      expect(p.x).toBeGreaterThanOrEqual(7.9);
      expect(p.x).toBeLessThanOrEqual(92.1);
      expect(p.y).toBeGreaterThanOrEqual(9.9);
      expect(p.y).toBeLessThanOrEqual(88.1);
    }
  });
  it("nó sem Sinapses fica junto ao grupo, sem esticar o enquadramento", () => {
    const data = chain(7);
    data.nodes.push({ id: 99 });
    const pos = computeLayout(data, frame);
    const px = (id: number) => [(pos[id].x / 100) * frame.width, (pos[id].y / 100) * frame.height];
    const [ix, iy] = px(99);
    const nearest = Math.min(...data.nodes.filter((n) => n.id !== 99).map((n) => { const [x, y] = px(n.id); return Math.hypot(x - ix, y - iy); }));
    expect(nearest).toBeLessThan(MIN_GAP_PX * 2.5);
  });

  it("sem nenhuma Sinapse, todos os nós continuam distribuídos (sem sobreposição)", () => {
    const pos = computeLayout({ nodes: Array.from({ length: 6 }, (_, i) => ({ id: i + 1 })), edges: [] }, frame);
    const pts = Object.values(pos).map((p) => [(p.x / 100) * frame.width, (p.y / 100) * frame.height]);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])).toBeGreaterThanOrEqual(MIN_GAP_PX - 0.5);
  });
});
