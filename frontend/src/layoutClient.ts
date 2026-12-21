import { computeLayout, type Frame, type LayoutInput, type Point } from "./layout";

/**
 * Cliente do Web Worker de layout. Mantém um único worker; cada pedido recebe um id
 * e só a resposta mais recente é usada. Sem suporte a Worker, calcula na thread principal.
 */
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (positions: Record<number, Point>) => void>();

function getWorker() {
  if (worker || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./workers/layout.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; positions: Record<number, Point> }>) => {
      const resolve = pending.get(event.data.id);
      pending.delete(event.data.id);
      resolve?.(event.data.positions);
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function requestLayout(data: LayoutInput, frame: Frame): Promise<Record<number, Point>> {
  const minimal: LayoutInput = { nodes: data.nodes.map((n) => ({ id: n.id })), edges: data.edges.map((e) => ({ source: e.source, target: e.target })) };
  const w = getWorker();
  if (!w) return Promise.resolve(computeLayout(minimal, frame));
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    w.postMessage({ id, data: minimal, frame });
  });
}
