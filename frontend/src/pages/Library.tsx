import { useEffect, useState } from "react";
import { api } from "../api";
import Icon from "../components/Icon";
import NeuronCard from "../components/NeuronCard";
import { plural } from "../format";
import type { NeuronSummary } from "../types";
import { SearchResultCards, useSearch } from "./SearchResults";

const PAGE = 24;

export default function Library({ version, openNeuron, onCreate }: { version: number; openNeuron: (id: number) => void; onCreate: () => void }) {
  const [items, setItems] = useState<NeuronSummary[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const search = useSearch(filter);

  const load = (offset: number) => {
    setLoading(true);
    api
      .neurons(PAGE, offset)
      .then((page) => {
        setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
        setTotal(page.total);
        setError("");
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(0);
  }, [version]);

  const searching = !!search.term;
  return (
    <section>
      <div className="toolbar">
        <label className="inline-search">
          <Icon name="search" size={16} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar por título ou conteúdo…" aria-label="Pesquisar na Biblioteca" maxLength={200} />
          {filter && <button onClick={() => setFilter("")} aria-label="Limpar busca"><Icon name="x" size={14} /></button>}
        </label>
        <span>
          {searching
            ? search.loading && search.items.length === 0 ? "Pesquisando…" : `${plural(search.total, "resultado", "resultados")} para “${search.term}”`
            : total !== null ? `${plural(total, "Neurônio", "Neurônios")} · ordenados por atualização` : ""}
        </span>
      </div>
      {(error || search.error) && <p className="form-error" role="alert">{error || search.error}</p>}
      {searching ? (
        <>
          <SearchResultCards items={search.items} openNeuron={openNeuron} className="notes-grid library-grid" />
          {!search.loading && search.items.length === 0 && <div className="empty-state"><Icon name="search" size={36} /><h2>Nenhum resultado</h2><p>Nenhum Neurônio corresponde a esta busca.</p></div>}
          {search.hasMore && <div className="load-more"><button className="secondary-button" onClick={search.loadMore} disabled={search.loading}>Carregar mais</button></div>}
        </>
      ) : (
        <>
          {total === 0 && (
            <div className="empty-state panel"><Icon name="files" size={36} /><h2>Biblioteca vazia</h2><p>Crie um Neurônio ou importe conteúdos em Configurações › Importar e exportar.</p><button className="primary-button" onClick={onCreate}><Icon name="plus" size={16} /> Novo neurônio</button></div>
          )}
          <div className="notes-grid library-grid">
            {items.map((n) => <NeuronCard key={n.id} id={n.id} title={n.title} text={n.excerpt} label={plural(n.subdata_count, "Sub-dado", "Sub-dados")} date={n.updated_at} links={n.connection_count} color={n.color} onOpen={openNeuron} />)}
          </div>
          {total !== null && items.length < total && <div className="load-more"><button className="secondary-button" onClick={() => load(items.length)} disabled={loading}>{loading ? "Carregando…" : "Carregar mais"}</button></div>}
        </>
      )}
    </section>
  );
}
