import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent } from "react";
import { api, isAbort } from "../api";
import Icon from "../components/Icon";
import ProtectedPanel from "../components/ProtectedPanel";
import { neuronColor, plural } from "../format";
import { type Point } from "../layout";
import { requestLayout } from "../layoutClient";
import type { GraphData, Neuron, SearchItem, VaultStatus } from "../types";
import { useDebounced } from "../useDebounced";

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

const sizeClass = (degree: number) => (degree >= 5 ? "large" : degree >= 2 ? "medium" : "small");

interface BrainViewProps {
  version: number;
  openNeuron: (id: number) => void;
  appearance?: string;
  onChanged?: () => void;
  notify?: (text: string, kind?: "ok" | "error") => void;
  /** Estado dos Neurônios Protegidos e ações relacionadas */
  vault?: VaultStatus | null;
  onVault?: (status: VaultStatus) => void;
  onGoToSecurity?: () => void;
}

/** Vínculo proposto ao soltar um Neurônio sobre outro. */
interface LinkPrompt {
  source: number;
  target: number;
  origin: Point;
  exists: boolean;
  busy: boolean;
  /** posição do cartão em pixels locais do quadro do grafo */
  left: number;
  top: number;
}

export default function BrainView({ version, openNeuron, appearance = "", onChanged, notify, vault = null, onVault, onGoToSecurity }: BrainViewProps) {
  const [panelTab, setPanelTab] = useState<"selection" | "protected">("selection");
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
  const [layouting, setLayouting] = useState(false);
  const layoutSeq = useRef(0);
  const [linkTarget, setLinkTarget] = useState<number | null>(null);
  const linkTargetRef = useRef<number | null>(null);
  const [linkPrompt, setLinkPrompt] = useState<LinkPrompt | null>(null);

  /** Calcula o layout no Web Worker, com o tamanho real do quadro. */
  function relayout(data: GraphData) {
    const canvas = canvasRef.current;
    const frame = { width: canvas?.offsetWidth || 1000, height: canvas?.offsetHeight || 700 };
    const seq = ++layoutSeq.current;
    setLayouting(true);
    requestLayout(data, frame).then((next) => {
      if (seq !== layoutSeq.current) return; // resposta antiga: ignorada
      setPositions(next);
      setLayouting(false);
    });
  }

  // Busca dentro da Interface Cerebral
  const [query, setQuery] = useState("");
  const term = useDebounced(query.trim(), 250);
  const [matches, setMatches] = useState<SearchItem[] | null>(null);

  useEffect(() => {
    let alive = true;
    api.graph().then((data) => {
      if (!alive) return;
      setGraph(data);
      // Recarga com o mesmo conjunto de Neurônios (ex.: nova Sinapse): mantém as posições atuais.
      const current = positionsRef.current;
      const sameNodes = data.nodes.length > 0 && data.nodes.length === Object.keys(current).length && data.nodes.every((n) => current[n.id]);
      if (!sameNodes) requestAnimationFrame(() => alive && relayout(data));
    }).catch((err) => alive && setError((err as Error).message));
    return () => {
      alive = false;
    };
  }, [version, vault?.unlocked]);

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
      // Neurônio sob o ponteiro (em pixels de tela; vale com zoom e escala da interface)
      let target: number | null = null;
      let best = Infinity;
      for (const [otherId, el] of nodeRefs.current) {
        if (otherId === id) continue;
        const r = el.getBoundingClientRect();
        const dist = Math.hypot(event.clientX - (r.left + r.width / 2), event.clientY - (r.top + r.height / 2));
        if (dist < Math.max(18, r.width / 2 + 8) && dist < best) {
          best = dist;
          target = otherId;
        }
      }
      if (target !== linkTargetRef.current) {
        linkTargetRef.current = target;
        setLinkTarget(target);
      }
    }
  }

  function closeLinkPrompt(prompt: LinkPrompt | null) {
    if (prompt) setPositions((prev) => ({ ...prev, [prompt.source]: prompt.origin }));
    setLinkPrompt(null);
  }

  async function confirmLink() {
    const prompt = linkPrompt;
    if (!prompt || prompt.exists || prompt.busy) return;
    setLinkPrompt({ ...prompt, busy: true });
    try {
      await api.connect(prompt.source, prompt.target);
      notify?.("Sinapse criada.");
      closeLinkPrompt(prompt);
      onChanged?.();
    } catch (err) {
      notify?.((err as Error).message || "Não foi possível criar a Sinapse.", "error");
      closeLinkPrompt(prompt);
    }
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    const target = linkTargetRef.current;
    linkTargetRef.current = null;
    setLinkTarget(null);
    if (d && d.moved && d.kind === "node" && d.id !== undefined && target !== null && graph) {
      // Soltou um Neurônio sobre outro → oferecer o vínculo (ou avisar se já existe)
      const a = Math.min(d.id, target);
      const b = Math.max(d.id, target);
      const exists = graph.edges.some((e) => Math.min(e.source, e.target) === a && Math.max(e.source, e.target) === b);
      const canvas = canvasRef.current!;
      const canvasRect = canvas.getBoundingClientRect();
      const targetRect = nodeRefs.current.get(target)!.getBoundingClientRect();
      const ratio = screenRatio();
      const cardW = 260, cardH = 132;
      const left = Math.max(8, Math.min(canvas.offsetWidth - cardW - 8, (targetRect.left + targetRect.width / 2 - canvasRect.left) / ratio - cardW / 2));
      const below = (targetRect.bottom - canvasRect.top) / ratio + 26;
      const top = below + cardH > canvas.offsetHeight - 8 ? Math.max(8, (targetRect.top - canvasRect.top) / ratio - cardH - 12) : below;
      setLinkPrompt({ source: d.id, target, origin: d.origin, exists, busy: false, left, top });
      return;
    }
    if (!d || d.moved) return;
    if (d.kind === "node" && d.id !== undefined) setSelectedId(d.id === selectedId ? null : d.id);
    if (d.kind === "pan") setSelectedId(null);
  }

  const protectedPanel = (
    <ProtectedPanel
      vault={vault}
      version={version}
      onVault={(status) => onVault?.(status)}
      onGoToSecurity={() => onGoToSecurity?.()}
      onChanged={() => onChanged?.()}
      notify={(text, kind) => notify?.(text, kind)}
      onFocus={(id) => {
        setPanelTab("selection");
        focusNode(id);
      }}
      openNeuron={openNeuron}
    />
  );

  if (error) return <section className="empty-state panel"><Icon name="network" size={36} /><h2>{error}</h2></section>;
  if (!graph) return <p className="loading-text">Montando a Interface cerebral…</p>;
  if (graph.nodes.length === 0) {
    const hasHidden = !!vault && !vault.unlocked && vault.protected_count > 0;
    return (
      <section className="graph-layout graph-empty-layout">
        <div className="empty-state panel">
          <Icon name="network" size={36} />
          <h2>Nenhum Neurônio para exibir</h2>
          <p>{hasHidden ? "Há Neurônios protegidos ocultos. Desbloqueie-os ao lado para vê-los no grafo." : "Crie Neurônios e conecte-os por Sinapses para visualizar sua rede de ideias."}</p>
        </div>
        <aside className="graph-info panel">{protectedPanel}</aside>
      </section>
    );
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
                aria-label={`${node.protected ? "Neurônio protegido" : "Neurônio"} ${node.title}`}
                aria-pressed={isSelected}
                className={`graph-node ${size} ${isSelected ? "selected" : ""} ${isMatch ? "match" : ""} ${faded ? "faded" : ""} ${linkTarget === node.id ? "link-target" : ""} ${linkPrompt && (linkPrompt.source === node.id || linkPrompt.target === node.id) ? "link-pair" : ""} ${node.protected ? "protected" : ""}`}
                style={{ left: `${p.x}%`, top: `${p.y}%`, ["--node-color" as string]: neuronColor(node.id, node.color) }}
                onPointerDown={(e) => onPointerDown(e, node.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSelectedId(node.id)}
                onDoubleClick={() => openNeuron(node.id)}
              >
                {node.protected && <i className="node-lock" aria-hidden="true"><Icon name="lock" size={9} /></i>}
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

        {layouting && (
          <div className="graph-layouting" role="status">
            <span className="spinner" aria-hidden="true" />Organizando a Interface cerebral…
          </div>
        )}

        {linkPrompt && (() => {
          const source = graph.nodes.find((n) => n.id === linkPrompt.source);
          const target = graph.nodes.find((n) => n.id === linkPrompt.target);
          return (
            <div
              className="link-prompt panel"
              role="dialog"
              aria-label="Vincular Sinapse"
              style={{ left: linkPrompt.left, top: linkPrompt.top }}
              onPointerDown={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.key === "Escape" && closeLinkPrompt(linkPrompt)}
            >
              <span>NOVA SINAPSE</span>
              <p><strong>{source?.title}</strong><Icon name="link" size={13} /><strong>{target?.title}</strong></p>
              {linkPrompt.exists ? (
                <>
                  <small>Esses Neurônios já estão conectados.</small>
                  <div className="link-prompt-actions">
                    <button type="button" className="secondary-button" autoFocus onClick={() => closeLinkPrompt(linkPrompt)}>Fechar</button>
                  </div>
                </>
              ) : (
                <div className="link-prompt-actions">
                  <button type="button" className="secondary-button" onClick={() => closeLinkPrompt(linkPrompt)} disabled={linkPrompt.busy}>Cancelar</button>
                  <button type="button" className="primary-button" autoFocus onClick={confirmLink} disabled={linkPrompt.busy}>
                    <Icon name="link" size={14} /> Vincular Sinapse
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        <div className="graph-controls" onPointerDown={(e) => e.stopPropagation()}>
          <button onClick={() => setView((v) => ({ ...v, k: Math.min(4, v.k * 1.2) }))} aria-label="Aproximar">+</button>
          <button onClick={() => setView((v) => ({ ...v, k: Math.max(0.4, v.k / 1.2) }))} aria-label="Afastar">−</button>
          <button onClick={() => { setView({ k: 1, x: 0, y: 0 }); relayout(graph); }} aria-label="Reorganizar e centralizar">⟳</button>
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
        <div className="graph-tabs" role="tablist" aria-label="Painel da Interface cerebral">
          <button type="button" role="tab" aria-selected={panelTab === "selection"} className={panelTab === "selection" ? "active" : ""} onClick={() => setPanelTab("selection")}>
            Seleção
          </button>
          <button type="button" role="tab" aria-selected={panelTab === "protected"} className={panelTab === "protected" ? "active" : ""} onClick={() => setPanelTab("protected")}>
            <Icon name="lock" size={12} /> Neurônios Protegidos
            {vault && vault.protected_count > 0 && <em>{vault.protected_count}</em>}
          </button>
        </div>
        {panelTab === "protected" ? protectedPanel : selected ? (
          <>
            <span>SELEÇÃO ATUAL{selected.protected ? " · PROTEGIDO" : ""}</span>
            <h2 className="selected-title"><i style={{ background: neuronColor(selected.id, selected.color) }} />{selected.title}{selected.protected && <Icon name="lock" size={14} />}</h2>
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
