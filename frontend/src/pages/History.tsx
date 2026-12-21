import { useEffect, useState } from "react";
import { api, isAbort } from "../api";
import Icon from "../components/Icon";
import SynapseMotif from "../components/SynapseMotif";
import { formatDate, plural } from "../format";
import type { HistoryData, HistoryPoint, Paged, StructureEvent } from "../types";

const PERIODS = [7, 30, 90] as const;
const EVENT_LABELS: Record<StructureEvent["kind"], string> = {
  neuron_created: "Neurônio criado",
  neuron_deleted: "Neurônio excluído",
  connection_created: "Sinapse criada",
  connection_deleted: "Sinapse excluída",
};
const SOURCE_LABELS: Record<StructureEvent["source"], string> = {
  manual: "",
  import: "importação",
  backfill: "registro anterior",
};

/** Carrega o histórico do período escolhido (uma consulta por vez, cancelando a anterior). */
export function useHistory(days: number, version: number) {
  const [data, setData] = useState<HistoryData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    api
      .history(days, ctrl.signal)
      .then((res) => {
        setData(res);
        setError("");
      })
      .catch((err) => !isAbort(err) && setError((err as Error).message));
    return () => ctrl.abort();
  }, [days, version]);
  return { data, error };
}

const shortDate = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};

/** Barras diárias de criação de Neurônios e Sinapses (quantidades, sem métricas cognitivas). */
export function CreationBars({ series }: { series: HistoryPoint[] }) {
  const max = Math.max(1, ...series.map((p) => Math.max(p.neurons, p.connections)));
  const step = series.length > 31 ? Math.ceil(series.length / 10) : series.length > 14 ? 3 : 1;
  const ticks = [max, Math.round((max * 2) / 3), Math.round(max / 3), 0];
  return (
    <div className="chart history-chart">
      <div className="y-labels">{ticks.map((t, i) => <span key={i}>{t}</span>)}</div>
      <div className="bars">
        {series.map((p, i) => (
          <div className="bar-col" key={p.date} title={`${shortDate(p.date)}: ${plural(p.neurons, "Neurônio", "Neurônios")} e ${plural(p.connections, "Sinapse", "Sinapses")}`}>
            <div className="bar-pair">
              <i className="bar-neuron" style={{ height: `${(p.neurons / max) * 100}%` }} />
              <i className="bar-connection" style={{ height: `${(p.connections / max) * 100}%` }} />
            </div>
            <span>{i % step === 0 || i === series.length - 1 ? shortDate(p.date) : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Linhas da evolução acumulada do total criado. */
function CumulativeLines({ series }: { series: HistoryPoint[] }) {
  const max = Math.max(1, ...series.map((p) => Math.max(p.cumulative_neurons, p.cumulative_connections)));
  const x = (i: number) => (series.length === 1 ? 50 : (i / (series.length - 1)) * 100);
  const y = (v: number) => 96 - (v / max) * 90;
  const path = (key: "cumulative_neurons" | "cumulative_connections") => series.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p[key])}`).join(" ");
  return (
    <div className="line-chart">
      <div className="y-labels"><span>{max}</span><span>{Math.round(max / 2)}</span><span>0</span></div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Evolução acumulada de Neurônios e Sinapses criados">
        <path d={path("cumulative_neurons")} className="line-neuron" />
        <path d={path("cumulative_connections")} className="line-connection" />
      </svg>
      <div className="x-labels"><span>{shortDate(series[0].date)}</span><span>{shortDate(series[series.length - 1].date)}</span></div>
    </div>
  );
}

export function ChartLegend() {
  return (
    <div className="chart-legend">
      <span><i className="legend-neuron" />Neurônios</span>
      <span><i className="legend-connection" />Sinapses</span>
    </div>
  );
}

export default function History({ version }: { version: number }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const { data, error } = useHistory(days, version);
  const [kind, setKind] = useState<"all" | "neurons" | "connections">("all");
  const [events, setEvents] = useState<Paged<StructureEvent> | null>(null);
  const [loading, setLoading] = useState(false);

  const loadEvents = (offset: number) => {
    setLoading(true);
    api
      .events(kind, 30, offset)
      .then((page) => setEvents((prev) => (offset === 0 || !prev ? page : { ...page, items: [...prev.items, ...page.items] })))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    loadEvents(0);
    // recarrega ao trocar o filtro ou após alterações nos dados
  }, [kind, version]);

  if (error) return <section className="empty-state panel"><Icon name="activity" size={36} /><h2>{error}</h2></section>;
  if (!data) return <p className="loading-text">Carregando histórico…</p>;
  const t = data.totals;
  const periodNeurons = data.series.reduce((sum, p) => sum + p.neurons, 0);
  const periodConnections = data.series.reduce((sum, p) => sum + p.connections, 0);

  return (
    <section className="history-page">
      <div className="stat-grid">
        <div className="stat-card"><div className="stat-icon orange"><Icon name="files" /></div><div><span>NEURÔNIOS CRIADOS</span><strong>{t.neurons_created.toLocaleString("pt-BR")}</strong><small>{t.neurons_existing.toLocaleString("pt-BR")} existentes</small></div></div>
        <div className="stat-card"><div className="stat-icon red"><Icon name="link" /></div><div><span>SINAPSES CRIADAS</span><strong>{t.connections_created.toLocaleString("pt-BR")}</strong><small>{t.connections_existing.toLocaleString("pt-BR")} existentes</small></div></div>
        <div className="stat-card"><div className="stat-icon yellow"><Icon name="activity" /></div><div><span>NO PERÍODO</span><strong>{(periodNeurons + periodConnections).toLocaleString("pt-BR")}</strong><small>criações em {days} dias</small></div></div>
        <div className="stat-card"><div className="stat-icon coral"><Icon name="trash" /></div><div><span>EXCLUSÕES</span><strong>{(t.neurons_deleted + t.connections_deleted).toLocaleString("pt-BR")}</strong><small>{t.neurons_deleted} Neurônios · {t.connections_deleted} Sinapses</small></div></div>
      </div>

      <div className="history-charts">
        <div className="panel activity-panel">
          <div className="section-header">
            <div><span>EVOLUÇÃO DA ESTRUTURA</span><h2>Criações por dia</h2></div>
            <div className="period-switch" role="group" aria-label="Período">
              {PERIODS.map((p) => <button key={p} className={days === p ? "active" : ""} onClick={() => setDays(p)}>{p} dias</button>)}
            </div>
          </div>
          <CreationBars series={data.series} />
          <ChartLegend />
        </div>
        <div className="panel activity-panel">
          <div className="section-header"><div><span>TOTAL ACUMULADO</span><h2>Quantidade criada ao longo do tempo</h2></div></div>
          <CumulativeLines series={data.series} />
          <ChartLegend />
        </div>
      </div>

      <div className="panel history-events">
        <div className="section-header">
          <div><span>LINHA DO TEMPO</span><h2>Eventos estruturais</h2></div>
          <div className="period-switch" role="group" aria-label="Filtrar eventos">
            {([["all", "Todos"], ["neurons", "Neurônios"], ["connections", "Sinapses"]] as const).map(([value, label]) => (
              <button key={value} className={kind === value ? "active" : ""} onClick={() => setKind(value)}>{label}</button>
            ))}
          </div>
        </div>
        {events && events.items.length === 0 ? (
          <div className="empty-state"><SynapseMotif size={110} /><h2>Nenhum evento registrado</h2><p>Crie Neurônios e Sinapses para acompanhar a evolução da sua estrutura.</p></div>
        ) : (
          <ul className="event-list">
            {events?.items.map((e) => (
              <li key={e.id} className={e.kind.endsWith("deleted") ? "is-deleted" : ""}>
                <span className="event-icon"><Icon name={e.kind.startsWith("neuron") ? "files" : "link"} size={14} /></span>
                <div>
                  <strong>{EVENT_LABELS[e.kind]}</strong>
                  <p>{e.label}</p>
                </div>
                <small>{formatDate(e.occurred_at)}{SOURCE_LABELS[e.source] ? ` · ${SOURCE_LABELS[e.source]}` : ""}</small>
              </li>
            ))}
          </ul>
        )}
        {events && events.items.length < events.total && (
          <div className="load-more"><button className="secondary-button" onClick={() => loadEvents(events.items.length)} disabled={loading}>{loading ? "Carregando…" : "Carregar mais eventos"}</button></div>
        )}
        {t.first_event_at && <p className="history-note">Registros desde {formatDate(t.first_event_at)}. Eventos marcados como “registro anterior” foram reconstruídos a partir das datas de criação existentes.</p>}
      </div>
    </section>
  );
}
