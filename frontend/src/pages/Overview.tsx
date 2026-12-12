import { useEffect, useState } from "react";
import { api } from "../api";
import Icon from "../components/Icon";
import NeuronCard from "../components/NeuronCard";
import { formatBytes, plural } from "../format";
import type { NeuronSummary, Page, Stats } from "../types";

interface Props {
  stats: Stats | null;
  version: number;
  setPage: (page: Page) => void;
  openNeuron: (id: number) => void;
  onCreate: () => void;
}

export default function Overview({ stats, version, setPage, openNeuron, onCreate }: Props) {
  const [recent, setRecent] = useState<NeuronSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.neurons(3, 0).then((page) => alive && setRecent(page.items)).catch(() => alive && setRecent([]));
    return () => {
      alive = false;
    };
  }, [version]);

  return (
    <>
      <section className="stat-grid">
        <div className="stat-card"><div className="stat-icon orange"><Icon name="files" /></div><div><span>NEURÔNIOS</span><strong>{stats?.neurons.toLocaleString("pt-BR") ?? "—"}</strong><small>títulos manuais</small></div></div>
        <div className="stat-card"><div className="stat-icon red"><Icon name="link" /></div><div><span>SINAPSES</span><strong>{stats?.connections.toLocaleString("pt-BR") ?? "—"}</strong><small>conexões mapeadas</small></div></div>
        <div className="stat-card"><div className="stat-icon yellow"><Icon name="layers" /></div><div><span>SUB-DADOS</span><strong>{stats?.subdata.toLocaleString("pt-BR") ?? "—"}</strong><small>blocos de informação</small></div></div>
        <div className="stat-card"><div className="stat-icon coral"><Icon name="database" /></div><div><span>DADOS LOCAIS</span><strong>{stats ? formatBytes(stats.db_size_bytes) : "—"}</strong><small>100% offline</small></div></div>
      </section>
      <section className="panel quick-panel quick-row">
        <div className="section-header"><div><span>ACESSO RÁPIDO</span><h2>Continuar explorando</h2></div></div>
        <div className="quick-grid">
          <button onClick={() => setPage("graph")}><span className="quick-icon"><Icon name="network" /></span><div><strong>Explorar Interface cerebral</strong><small>{stats ? plural(stats.connections, "Sinapse mapeada", "Sinapses mapeadas") : "—"}</small></div><Icon name="chevron" size={17} /></button>
          <button onClick={() => setPage("search")}><span className="quick-icon red-bg"><Icon name="search" /></span><div><strong>Pesquisar conhecimento</strong><small>Títulos e Sub-dados</small></div><Icon name="chevron" size={17} /></button>
          <button onClick={() => setPage("library")}><span className="quick-icon yellow-bg"><Icon name="files" /></span><div><strong>Abrir Biblioteca</strong><small>{stats ? plural(stats.neurons, "Neurônio", "Neurônios") : "—"}</small></div><Icon name="chevron" size={17} /></button>
        </div>
      </section>
      <section>
        <div className="section-header notes-heading"><div><span>ATUALIZADO RECENTEMENTE</span><h2>Neurônios recentes</h2></div>{!!recent?.length && <button onClick={() => setPage("library")}>Ver todos <Icon name="chevron" size={15} /></button>}</div>
        {recent && recent.length === 0 ? (
          <div className="empty-state panel"><Icon name="network" size={36} /><h2>Nenhum Neurônio ainda</h2><p>Crie o primeiro Neurônio para começar o seu repositório.</p><button className="primary-button" onClick={onCreate}><Icon name="plus" size={16} /> Novo neurônio</button></div>
        ) : (
          <div className="notes-grid">
            {recent?.map((n) => <NeuronCard key={n.id} id={n.id} title={n.title} text={n.excerpt} label={plural(n.subdata_count, "Sub-dado", "Sub-dados")} date={n.updated_at} links={n.connection_count} onOpen={openNeuron} />)}
          </div>
        )}
      </section>
    </>
  );
}
