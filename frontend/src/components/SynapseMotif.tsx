/**
 * Motivo animado de Sinapses usado em partes do design (boas-vindas e estados vazios).
 * Neurônios que "respiram" e sinais luminosos que percorrem as conexões entre eles.
 * Respeita a preferência do sistema por menos movimento (ver index.css).
 */
const NODES: [number, number, number][] = [
  [20, 62, 5],
  [48, 22, 6.5],
  [80, 48, 5.5],
  [58, 80, 4.5],
  [100, 18, 4],
  [116, 70, 5],
];
const LINKS: [number, number][] = [
  [0, 1],
  [1, 2],
  [0, 3],
  [3, 2],
  [2, 4],
  [2, 5],
  [1, 4],
];

export default function SynapseMotif({ size = 120, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={`synapse-motif ${className}`} width={size} height={size * 0.75} viewBox="0 0 136 100" aria-hidden="true">
      <defs>
        <linearGradient id="synapse-line" x1="0" x2="1">
          <stop offset="0" stopColor="#ffc515" stopOpacity=".55" />
          <stop offset="1" stopColor="#f42b3f" stopOpacity=".35" />
        </linearGradient>
      </defs>
      {LINKS.map(([a, b], i) => {
        const [x1, y1] = NODES[a];
        const [x2, y2] = NODES[b];
        const path = `M${x1} ${y1} L${x2} ${y2}`;
        return (
          <g key={i}>
            <path d={path} stroke="url(#synapse-line)" strokeWidth="1.2" fill="none" />
            <circle r="2" className="synapse-signal motion-keep" style={{ offsetPath: `path("${path}")`, animationDelay: `${(i * 0.53) % 2.6}s`, animationDuration: `${2.2 + (i % 3) * 0.5}s` }} />
          </g>
        );
      })}
      {NODES.map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} className="synapse-node" style={{ animationDelay: `${i * 0.4}s`, transformOrigin: `${x}px ${y}px` }} />
      ))}
    </svg>
  );
}
