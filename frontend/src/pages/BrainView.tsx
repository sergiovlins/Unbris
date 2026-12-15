import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent } from "react";
import { api, isAbort } from "../api";
import Icon from "../components/Icon";
import { neuronColor, plural } from "../format";
import type { GraphData, Neuron, SearchItem } from "../types";
import { useDebounced } from "../useDebounced";

type Point = { x: number; y: number };
const LABEL_LIMIT = 150; // acima disso, rótulos só para nós relevantes (desempenho)
// Animação viva. Acima de ANIMATION_LIMIT nós, a animação (flutuação e sinais) é suspensa
// e o grafo fica estático, para não travar a aplicação.
const ANIMATION_LIMIT = 400;
const FLOAT_AMPLITUDE = 5; // px
const PULSE_COUNT = 18;
// Animação adaptativa: se o dispositivo não sustentar a animação, ela é reduzida em etapas
// (1: só sinais; 2: grafo estático) em vez de travar a interface.
const SLOW_FRAME_MS = 70;
const SAMPLE_FRAMES = 40;

type Pulse = { edge: number; start: number; duration: number; reverse: boolean };

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Deslocamento suave e determinístico de cada Neurônio ("respiração" da rede). */
function floatOffset(id: number, t: number): Point {
  const phase = id * 1.7;
  const period = 7 + (id % 5);
  return {
    x: FLOAT_AMPLITUDE * Math.sin((t * 2 * Math.PI) / period + phase),
    y: FLOAT_AMPLITUDE * Math.cos((t * 2 * Math.PI) / (period * 1.3) + phase),
  };
}

/** Layout por forças (Fruchterman–Reingold simplificado). Devolve posições em % (6–94). */
function computeLayout(data: GraphData): Record<number, Point> {
  const n = data.nodes.length;
  if (n === 0) return {};
  const index = new Map(data.nodes.map((node, i) => [node.id, i]));
  const pos = data.nodes.map((_, i) => {
    const angle = i * 2.399963; // ângulo áureo: posição inicial determinística
    const radius = Math.sqrt(i + 0.5);
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const edges = data.edges.map((e) => [index.get(e.source)!, index.get(e.target)!] as const);
  const k = 1.2;
  const iterations = n <= 200 ? 300 : n <= 600 ? 150 : 60;
  let temperature = Math.sqrt(n);
  for (let it = 0; it < iterations; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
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
    for (let i = 0; i < n; i++) {
      disp[i].x -= pos[i].x * 0.08; // gravidade: mantém componentes desconexos próximos
      disp[i].y -= pos[i].y * 0.08;
      const len = Math.sqrt(disp[i].x ** 2 + disp[i].y ** 2) || 1;
      const step = Math.min(len, temperature);
      pos[i].x += (disp[i].x / len) * step;
      pos[i].y += (disp[i].y / len) * step;
    }
    temperature = Math.max(0.01, temperature * 0.97);
  }
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const result: Record<number, Point> = {};
  data.nodes.forEach((node, i) => {
    result[node.id] = {
      x: n === 1 ? 50 : 8 + ((pos[i].x - minX) / spanX) * 84,
      y: n === 1 ? 50 : 10 + ((pos[i].y - minY) / spanY) * 78,
    };
  });
  return result;
}

const sizeClass = (degree: number) => (degree >= 5 ? "large" : degree >= 2 ? "medium" : "small");

export default function BrainView({ version, openNeuron, appearance = "" }: { version: number; openNeuron: (id: number) => void; appearance?: string }) {
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [error, setError] = useState("");
  const [positions, setPositions] = useState<Record<number, Point>>({});
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [motionReduced, setMotionReduced] = useState(0); // 0 completa · 1 só sinais · 2 estática
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef(new Map<number, HTMLDivElement>());
  const edgeRefs = useRef(new Map<number, SVGLineElement>());
  const pulseRefs = useRef<(SVGCircleElement | null)[]>([]);
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const drag = useRef<{ kind: "node" | "pan"; id?: number; startX: number; startY: number; origin: Point; moved: boolean } | null>(null);

  // Busca dentro da Interface Cerebral
  const [query, setQuery] = useState("");
  const term = useDebounced(query.trim(), 250);
  const [matches, setMatches] = useState<SearchItem[] | null>(null);

  useEffect(() => {
    let alive = true;
    api.graph().then((data) => {
      if (!alive) return;
      setGraph(data);
      setPositions(computeLayout(data));
    }).catch((err) => alive && setError((err as Error).message));
    return () => {
      alive = false;
    };
  }, [version]);

  useEffect(() => {
    if (!term) return setMatches(null);
    const ctrl = new AbortController();
    api.search(term, 50, 0, ctrl.signal).then((res) => setMatches(res.items)).catch((err) => !isAbort(err) && setMatches([]));
    return () => ctrl.abort();
  }, [term]);

  // Sub-dados do Neurônio selecionado: carregados somente sob demanda
  const [detail, setDetail] = useState<Neuron | null>(null);
  useEffect(() => {
    setDetail(null);
    if (selectedId === null) return;
    const ctrl = new AbortController();
    api.neuron(selectedId, ctrl.signal).then(setDetail).catch(() => undefined);
    return () => ctrl.abort();
  }, [selectedId, version]);

  const neighbors = useMemo(() => {
    const set = new Set<number>();
    if (selectedId === null || !graph) return set;
    for (const e of graph.edges) {
      if (e.source === selectedId) set.add(e.target);
      if (e.target === selectedId) set.add(e.source);
    }
    return set;
  }, [graph, selectedId]);

  // "Reduzir movimento" do sistema (ex.: Windows › Efeitos de animação desativado) não remove
  // mais a animação; mantém os sinais nas Sinapses (movimento discreto) e suspende só a flutuação.
  const [systemReduced, setSystemReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const onChange = () => setSystemReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  // Laço de animação — flutuação dos Neurônios + sinais percorrendo as Sinapses.
  // Atualiza o DOM diretamente (sem re-renderizar o React a cada quadro).
  useEffect(() => {
    if (!graph || graph.nodes.length === 0 || graph.nodes.length > ANIMATION_LIMIT) return;
    const colors = new Map(graph.nodes.map((n) => [n.id, neuronColor(n.id, n.color)]));
    const edges = graph.edges;
    const pulses: Pulse[] = [];
    const spawn = (now: number, i: number): Pulse => {
      const sel = selectedRef.current;
      let pool = edges;
      if (sel !== null && Math.random() < 0.7) {
        const own = edges.filter((e) => e.source === sel || e.target === sel);
        if (own.length) pool = own;
      }
      const edge = edges.indexOf(pool[Math.floor(Math.random() * pool.length)]);
      return { edge, start: now + (i === -1 ? Math.random() * 400 : Math.random() * 2500), duration: 1400 + Math.random() * 1400, reverse: Math.random() < 0.5 };
    };
    const count = Math.min(PULSE_COUNT, edges.length);
    for (let i = 0; i < count; i++) pulses.push(spawn(performance.now(), i));
    let frame = 0;
    let lastPaint = 0;
    let level = systemReduced ? 1 : 0; // 1 = só sinais
    let samples = 0;
    let slowTotal = 0;
    const resetGeometry = () => {
      for (const node of graph.nodes) {
        const el = nodeRefs.current.get(node.id);
        if (el) el.style.translate = "";
      }
      const pos = positionsRef.current;
      for (const e of edges) {
        const line = edgeRefs.current.get(e.id);
        const a = pos[e.source];
        const b = pos[e.target];
        if (!line || !a || !b) continue;
        line.setAttribute("x1", String(a.x));
        line.setAttribute("y1", String(a.y));
        line.setAttribute("x2", String(b.x));
        line.setAttribute("y2", String(b.y));
      }
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - lastPaint < 33) return; // ~30 quadros/s bastam para um movimento suave e poupam CPU
      const interval = lastPaint ? now - lastPaint : 0;
      lastPaint = now;
      if (interval && !document.hidden) {
        samples += 1;
        slowTotal += interval;
        if (samples >= SAMPLE_FRAMES) {
          if (slowTotal / samples > SLOW_FRAME_MS) {
            level += 1;
            setMotionReduced(level);
            if (level === 1) resetGeometry();
            if (level >= 2) {
              pulseRefs.current.forEach((c) => c?.setAttribute("opacity", "0"));
              cancelAnimationFrame(frame);
              return;
            }
          }
          samples = 0;
          slowTotal = 0;
        }
      }
      const t = now / 1000;
      const canvas = canvasRef.current;
      const width = canvas?.clientWidth ?? 1;
      const height = canvas?.clientHeight ?? 1;
      const pos = positionsRef.current;
      const offset = (id: number): Point => (level === 0 ? floatOffset(id, t) : { x: 0, y: 0 });
      if (level === 0) for (const node of graph.nodes) {
        const el = nodeRefs.current.get(node.id);
        if (!el) continue;
        const o = offset(node.id);
        // propriedade `translate` (independente de `transform`): o hover e a centralização continuam no CSS
        el.style.translate = `${o.x.toFixed(1)}px ${o.y.toFixed(1)}px`;
      }
      if (level === 0) for (const e of edges) {
        const line = edgeRefs.current.get(e.id);
        const a = pos[e.source];
        const b = pos[e.target];
        if (!line || !a || !b) continue;
        const oa = offset(e.source);
        const ob = offset(e.target);
        line.setAttribute("x1", String(a.x + (oa.x / width) * 100));
        line.setAttribute("y1", String(a.y + (oa.y / height) * 100));
        line.setAttribute("x2", String(b.x + (ob.x / width) * 100));
        line.setAttribute("y2", String(b.y + (ob.y / height) * 100));
      }
      pulses.forEach((pulse, i) => {
        const circle = pulseRefs.current[i];
        if (!circle) return;
        let progress = (now - pulse.start) / pulse.duration;
        if (progress >= 1) {
          pulses[i] = pulse = spawn(now, -1);
          progress = (now - pulse.start) / pulse.duration;
        }
        const e = edges[pulse.edge];
        const from = e && pos[pulse.reverse ? e.target : e.source];
        const to = e && pos[pulse.reverse ? e.source : e.target];
        if (!e || !from || !to || progress < 0) {
          circle.setAttribute("opacity", "0");
          return;
        }
        const of = offset(pulse.reverse ? e.target : e.source);
        const ot = offset(pulse.reverse ? e.source : e.target);
        const x = (from.x / 100) * width + of.x + ((to.x / 100) * width + ot.x - (from.x / 100) * width - of.x) * progress;
        const y = (from.y / 100) * height + of.y + ((to.y / 100) * height + ot.y - (from.y / 100) * height - of.y) * progress;
        circle.setAttribute("cx", x.toFixed(1));
        circle.setAttribute("cy", y.toFixed(1));
        circle.setAttribute("opacity", Math.sin(progress * Math.PI).toFixed(2));
        circle.setAttribute("fill", colors.get(pulse.reverse ? e.target : e.source) ?? "#ff8a12");
      });
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resetGeometry();
    };
  }, [graph, systemReduced, appearance]);

  useEffect(() => setMotionReduced(0), [graph]);

  const matchIds = useMemo(() => (matches ? new Set(matches.map((m) => m.id)) : null), [matches]);

  /**
   * Com a interface ampliada (CSS zoom), coordenadas do ponteiro estão em pixels de tela,
   * enquanto o deslocamento do palco é aplicado em pixels CSS locais. Esta razão converte entre eles.
   */
  function screenRatio() {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.offsetWidth) return 1;
    const ratio = canvas.getBoundingClientRect().width / canvas.offsetWidth;
    return ratio > 0 ? ratio : 1;
  }

  function focusNode(id: number) {
    setSelectedId(id);
    const p = positions[id];
    const canvas = canvasRef.current;
    if (!p || !canvas) return;
    const width = canvas.offsetWidth;
    const height = canvas.offsetHeight;
    setView((v) => ({ k: v.k, x: width / 2 - (p.x / 100) * width * v.k, y: height / 2 - (p.y / 100) * height * v.k }));
  }

  function onWheel(event: WheelEvent<HTMLDivElement>) {
    const rect = canvasRef.current!.getBoundingClientRect();
    const ratio = screenRatio();
    const cx = (event.clientX - rect.left) / ratio;
    const cy = (event.clientY - rect.top) / ratio;
    setView((v) => {
      const k = Math.min(4, Math.max(0.4, v.k * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    });
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>, id?: number) {
    if (event.button !== 0) return;
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = id !== undefined
      ? { kind: "node", id, startX: event.clientX, startY: event.clientY, origin: positions[id], moved: false }
      : { kind: "pan", startX: event.clientX, startY: event.clientY, origin: { x: view.x, y: view.y }, moved: false };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (!d.moved) return;
    if (d.kind === "pan") {
      const ratio = screenRatio();
      setView((v) => ({ ...v, x: d.origin.x + dx / ratio, y: d.origin.y + dy / ratio }));
    } else if (d.id !== undefined) {
      const rect = canvasRef.current!.getBoundingClientRect();
      const id = d.id;
      setPositions((prev) => ({
        ...prev,
        [id]: {
          x: Math.min(100, Math.max(0, d.origin.x + (dx / (rect.width * view.k)) * 100)),
          y: Math.min(100, Math.max(0, d.origin.y + (dy / (rect.height * view.k)) * 100)),
        },
      }));
    }
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    if (d.kind === "node" && d.id !== undefined) setSelectedId(d.id === selectedId ? null : d.id);
    if (d.kind === "pan") setSelectedId(null);
  }

  if (error) return <section className="empty-state panel"><Icon name="network" size={36} /><h2>{error}</h2></section>;
  if (!graph) return <p className="loading-text">Montando a Interface cerebral…</p>;
  if (graph.nodes.length === 0) {
    return <section className="empty-state panel"><Icon name="network" size={36} /><h2>Nenhum Neurônio para exibir</h2><p>Crie Neurônios e conecte-os por Sinapses para visualizar sua rede de ideias.</p></section>;
  }

  const manyNodes = graph.nodes.length > LABEL_LIMIT;
  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null;

  return (
    <section className="graph-layout">
      <div
        ref={canvasRef}
        className={`graph-canvas ${graph.nodes.length <= ANIMATION_LIMIT ? "is-floating" : ""}`}
        onWheel={onWheel}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <div className="graph-stage" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="graph-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
            {graph.edges.map((e) => {
              const a = positions[e.source];
              const b = positions[e.target];
              if (!a || !b) return null;
              const active = selectedId !== null && (e.source === selectedId || e.target === selectedId);
              const faded = (selectedId !== null && !active) || (matchIds !== null && !(matchIds.has(e.source) && matchIds.has(e.target)));
              return (
                <line
                  key={e.id}
                  ref={(el) => {
                    if (el) edgeRefs.current.set(e.id, el);
                    else edgeRefs.current.delete(e.id);
                  }}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  className={active ? "active" : faded ? "faded" : ""}
                />
              );
            })}
          </svg>
          <svg className="graph-pulses" aria-hidden="true">
            {Array.from({ length: graph.nodes.length <= ANIMATION_LIMIT ? Math.min(PULSE_COUNT, graph.edges.length) : 0 }, (_, i) => (
              <circle key={i} r="2.6" opacity="0" ref={(el) => { pulseRefs.current[i] = el; }} />
            ))}
          </svg>
          {graph.nodes.map((node) => {
            const p = positions[node.id];
            if (!p) return null;
            const isSelected = node.id === selectedId;
            const isMatch = matchIds?.has(node.id) ?? false;
            const faded = (matchIds !== null && !isMatch) || (selectedId !== null && !isSelected && !neighbors.has(node.id) && !isMatch);
            const size = sizeClass(node.degree);
            const showLabel = !manyNodes || size === "large" || isSelected || isMatch || neighbors.has(node.id);
            return (
              <div
                key={node.id}
                ref={(el) => {
                  if (el) nodeRefs.current.set(node.id, el);
                  else nodeRefs.current.delete(node.id);
                }}
                role="button"
                tabIndex={0}
                aria-label={`Neurônio ${node.title}`}
                aria-pressed={isSelected}
                className={`graph-node ${size} ${isSelected ? "selected" : ""} ${isMatch ? "match" : ""} ${faded ? "faded" : ""}`}
                style={{ left: `${p.x}%`, top: `${p.y}%`, ["--node-color" as string]: neuronColor(node.id, node.color) }}
                onPointerDown={(e) => onPointerDown(e, node.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSelectedId(node.id)}
                onDoubleClick={() => openNeuron(node.id)}
              >
                {showLabel && <span>{node.title}</span>}
              </div>
            );
          })}
        </div>

        <div className="graph-search" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
          <label className="inline-search">
            <Icon name="search" size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar na Interface cerebral…" aria-label="Buscar Neurônio no grafo" maxLength={200} />
            {query && <button onClick={() => setQuery("")} aria-label="Limpar busca"><Icon name="x" size={14} /></button>}
          </label>
          {matches && (
            <ul className="picker-options">
              {matches.slice(0, 8).map((m) => (
                <li key={m.id}><button onClick={() => focusNode(m.id)}><Icon name="network" size={14} />{m.title}</button></li>
              ))}
              {matches.length === 0 && <li className="muted-text picker-empty">Nenhum Neurônio encontrado.</li>}
            </ul>
          )}
        </div>

        <div className="graph-controls" onPointerDown={(e) => e.stopPropagation()}>
          <button onClick={() => setView((v) => ({ ...v, k: Math.min(4, v.k * 1.2) }))} aria-label="Aproximar">+</button>
          <button onClick={() => setView((v) => ({ ...v, k: Math.max(0.4, v.k / 1.2) }))} aria-label="Afastar">−</button>
          <button onClick={() => { setView({ k: 1, x: 0, y: 0 }); setPositions(computeLayout(graph)); }} aria-label="Reorganizar e centralizar">⟳</button>
        </div>

        <div className="graph-legend">
          <span><i className="node-dot" />Neurônio</span>
          <span><i className="selected-dot" />Selecionado</span>
          <span><i className="match-dot" />Resultado da busca</span>
          {(motionReduced > 0 || systemReduced || graph.nodes.length > ANIMATION_LIMIT) && (
            <span className="motion-note" title="A animação é ajustada automaticamente para não travar a aplicação e para respeitar a preferência de movimento do sistema.">
              {graph.nodes.length > ANIMATION_LIMIT
                ? "Animação pausada (muitos Neurônios)"
                : motionReduced >= 2
                  ? "Animação pausada (desempenho)"
                  : motionReduced === 1 || !systemReduced
                    ? "Animação reduzida"
                    : "Movimento reduzido (preferência do sistema)"}
            </span>
          )}
        </div>
      </div>

      <aside className="graph-info panel">
        {selected ? (
          <>
            <span>SELEÇÃO ATUAL</span>
            <h2 className="selected-title"><i style={{ background: neuronColor(selected.id, selected.color) }} />{selected.title}</h2>
            <div><strong>{selected.degree}</strong><small>{selected.degree === 1 ? "Sinapse direta" : "Sinapses diretas"}</small></div>
            <div><strong>{selected.subdata_count}</strong><small>{selected.subdata_count === 1 ? "Sub-dado" : "Sub-dados"}</small></div>
            <div className="graph-subdata">
              {!detail && selected.subdata_count > 0 && <p className="muted-text">Carregando Sub-dados…</p>}
              {detail?.subdata.map((s) => (
                <article key={s.id}>
                  <strong>{s.heading || "Sem tópico"}</strong>
                  {s.content && <p>{s.content.length > 220 ? `${s.content.slice(0, 219)}…` : s.content}</p>}
                </article>
              ))}
            </div>
            <button className="secondary-button" onClick={() => openNeuron(selected.id)}>Abrir neurônio</button>
          </>
        ) : (
          <>
            <span>INTERFACE CEREBRAL</span>
            <h2>{plural(graph.nodes.length, "Neurônio", "Neurônios")}</h2>
            <p>Selecione um Neurônio para inspecionar seus Sub-dados. Arraste os nós para reorganizar, use a roda do mouse para zoom e dê duplo clique para abrir.</p>
            <div><strong>{graph.edges.length}</strong><small>{graph.edges.length === 1 ? "Sinapse" : "Sinapses"}</small></div>
          </>
        )}
      </aside>
    </section>
  );
}
