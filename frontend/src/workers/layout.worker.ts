/**
 * Calcula o layout da Interface cerebral fora da thread principal,
 * para que a interface não trave em grafos grandes.
 */
import { computeLayout, type Frame, type LayoutInput } from "../layout";

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; data: LayoutInput; frame: Frame }>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event: MessageEvent<{ id: number; data: LayoutInput; frame: Frame }>) => {
  const { id, data, frame } = event.data;
  ctx.postMessage({ id, positions: computeLayout(data, frame) });
};
