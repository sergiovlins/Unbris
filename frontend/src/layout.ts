/**
 * Layout da Interface cerebral (puro, sem DOM): usado pelo Web Worker e pelos testes.
 *
 * 1. Simulação por forças (Fruchterman–Reingold simplificado), determinística.
 * 2. Enquadramento adaptativo: a área ocupada cresce com a quantidade de Neurônios.
 *    Com poucos nós, o grupo fica compacto e centralizado, com escala uniforme (sem distorção);
 *    a partir de ~30 nós, ocupa todo o quadro, como antes.
 * Devolve posições em % do quadro (x: 8–92, y: 10–88).
 */
export type Point = { x: number; y: number };
export interface LayoutInput {
  nodes: { id: number }[];
  edges: { source: number; target: number }[];
}
/** Distância mínima desejada entre centros de nós, em pixels do quadro (nó grande = 65px + folga para o rótulo). */
export const MIN_GAP_PX = 96;

export interface Frame {
  width: number;
  height: number;
}

/** Fração da área útil ocupada pelo grafo conforme a quantidade de Neurônios. */
export function spreadFor(n: number) {
  return n <= 1 ? 0 : Math.min(1, 0.32 + 0.12 * Math.sqrt(n - 1));
}

/** 0 = escala uniforme (poucos nós) … 1 = preenche o quadro em cada eixo (muitos nós). */
export function fillFor(n: number) {
  return Math.max(0, Math.min(1, (n - 12) / 18));
}

export function computeLayout(data: LayoutInput, frame: Frame = { width: 1000, height: 700 }): Record<number, Point> {
  const n = data.nodes.length;
  if (n === 0) return {};
  const index = new Map(data.nodes.map((node, i) => [node.id, i]));
  const pos = data.nodes.map((_, i) => {
    const angle = i * 2.399963; // ângulo áureo: posição inicial determinística
    const radius = Math.sqrt(i + 0.5);
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const edges = data.edges.map((e) => [index.get(e.source)!, index.get(e.target)!] as const);
  // Nós sem Sinapses, se houver nós conectados, ficam fora da simulação: sofreriam só repulsão,
  // iriam para longe do grupo e "esticariam" o enquadramento. São postos depois, ao redor do grupo.
  const degree = new Array<number>(n).fill(0);
  for (const [a, b] of edges) { degree[a]++; degree[b]++; }
  const loose = edges.length > 0 ? degree.map((d) => d === 0) : degree.map(() => false);
  const active = pos.map((_, i) => i).filter((i) => !loose[i]);
  const k = 1.2;
  const iterations = n <= 200 ? 300 : n <= 600 ? 150 : 60;
  let temperature = Math.sqrt(n);
  for (let it = 0; it < iterations; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let ai = 0; ai < active.length; ai++) {
      const i = active[ai];
      for (let aj = ai + 1; aj < active.length; aj++) {
        const j = active[aj];
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let dist2 = dx * dx + dy * dy;
        if (dist2 < 1e-4) {
          dx = 0.01 * (i - j);
          dy = 0.01;
          dist2 = dx * dx + dy * dy;
        }
        const force = (k * k) / dist2;
        disp[i].x += dx * force; disp[i].y += dy * force;
        disp[j].x -= dx * force; disp[j].y -= dy * force;
      }
    }
    for (const [a, b] of edges) {
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const force = dist / k;
      disp[a].x -= dx * force; disp[a].y -= dy * force;
      disp[b].x += dx * force; disp[b].y += dy * force;
    }
    for (const i of active) {
      disp[i].x -= pos[i].x * 0.08; // gravidade: mantém componentes desconexos próximos
      disp[i].y -= pos[i].y * 0.08;
      const len = Math.sqrt(disp[i].x ** 2 + disp[i].y ** 2) || 1;
      const step = Math.min(len, temperature);
      pos[i].x += (disp[i].x / len) * step;
      pos[i].y += (disp[i].y / len) * step;
    }
    temperature = Math.max(0.01, temperature * 0.97);
  }
  placeLoose(pos, active, loose, k);
  const width = Math.max(1, frame.width);
  const height = Math.max(1, frame.height);
  const result: Record<number, Point> = {};
  if (n === 1) {
    result[data.nodes[0].id] = { x: 50, y: 49 };
    return result;
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pos) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const boxW = 0.84 * width; // mesma área útil de antes (margens para bordas e rótulos)
  const boxH = 0.78 * height;
  const f = spreadFor(n);
  const t = fillFor(n);
  // Escala máxima uniforme que ainda cabe no quadro; a compactação nunca passa dela.
  const fitUniform = Math.min(boxW / spanX, boxH / spanY);
  let uniform = Math.min((f * boxW) / spanX, (f * boxH) / spanY);
  // Sem sobreposição: amplia até que os dois nós mais próximos fiquem a pelo menos MIN_GAP_PX
  // (necessário quando um nó isolado se afasta do grupo e "espreme" os demais).
  if (n <= 600) {
    let minDist = Infinity;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = Math.hypot(pos[i].x - pos[j].x, pos[i].y - pos[j].y);
        if (d > 0 && d < minDist) minDist = d;
      }
    }
    if (Number.isFinite(minDist)) uniform = Math.min(fitUniform, Math.max(uniform, MIN_GAP_PX / minDist));
  }
  const scaleX = uniform + ((f * boxW) / spanX - uniform) * t;
  const scaleY = uniform + ((f * boxH) / spanY - uniform) * t;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const px = pos.map((p) => ({ x: width / 2 + (p.x - midX) * scaleX, y: height * 0.49 + (p.y - midY) * scaleY }));
  // Ajuste final em pixels: afasta pares ainda próximos demais (quando o quadro limitou a escala).
  if (n <= 600) separate(px, { minX: 0.08 * width, maxX: 0.92 * width, minY: 0.1 * height, maxY: 0.88 * height });
  data.nodes.forEach((node, i) => {
    result[node.id] = { x: (px[i].x / width) * 100, y: (px[i].y / height) * 100 };
  });
  return result;
}

function separate(px: Point[], box: { minX: number; maxX: number; minY: number; maxY: number }) {
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < px.length; i++) {
      for (let j = i + 1; j < px.length; j++) {
        let dx = px[j].x - px[i].x;
        let dy = px[j].y - px[i].y;
        let d = Math.hypot(dx, dy);
        if (d >= MIN_GAP_PX) continue;
        if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
        const push = (MIN_GAP_PX - d) / 2 + 0.01;
        px[i].x -= (dx / d) * push; px[i].y -= (dy / d) * push;
        px[j].x += (dx / d) * push; px[j].y += (dy / d) * push;
        moved = true;
      }
    }
    for (const p of px) {
      p.x = Math.min(box.maxX, Math.max(box.minX, p.x));
      p.y = Math.min(box.maxY, Math.max(box.minY, p.y));
    }
    if (!moved) break;
  }
}

/** Põe os nós sem Sinapses logo além do grupo conectado, em direções espaçadas pelo ângulo áureo. */
function placeLoose(pos: Point[], active: number[], loose: boolean[], k: number) {
  const ids = loose.map((l, i) => (l ? i : -1)).filter((i) => i >= 0);
  if (!ids.length) return;
  let cx = 0, cy = 0;
  for (const i of active) { cx += pos[i].x; cy += pos[i].y; }
  cx /= active.length; cy /= active.length;
  ids.forEach((i, m) => {
    const angle = -Math.PI / 2 + m * 2.399963;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    // Extensão do grupo nessa direção (acompanha o formato do grupo, sem deixar vazios).
    let reach = 0;
    for (const a of active) reach = Math.max(reach, (pos[a].x - cx) * dx + (pos[a].y - cy) * dy);
    const ring = reach + k * (1 + Math.floor(m / 12)); // até 12 nós por anel
    pos[i] = { x: cx + dx * ring, y: cy + dy * ring };
  });
}
