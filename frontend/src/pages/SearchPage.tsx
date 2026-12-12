import Icon from "../components/Icon";
import { plural } from "../format";
import type { Stats } from "../types";
import { SearchResultCards, useSearch } from "./SearchResults";

interface Props {
  query: string;
  setQuery: (value: string) => void;
  openNeuron: (id: number) => void;
  stats: Stats | null;
}

export default function SearchPage({ query, setQuery, openNeuron, stats }: Props) {
  const { term, items, total, loading, error, loadMore, hasMore } = useSearch(query);
  return (
    <section className="search-page">
      <div className="hero-search">
        <Icon name="search" size={22} />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Pesquisar em títulos e Sub-dados..." aria-label="Pesquisar" maxLength={200} />
        <kbd>Ctrl K</kbd>
      </div>
      <div className="search-summary">
        <span>
          {error
            ? error
            : term
              ? loading && items.length === 0 ? "Pesquisando…" : `${plural(total, "resultado", "resultados")} para “${term}”`
              : stats ? `Digite para pesquisar em ${plural(stats.neurons, "Neurônio", "Neurônios")}` : "Digite para pesquisar"}
        </span>
      </div>
      {term ? (
        <>
          <SearchResultCards items={items} openNeuron={openNeuron} />
          {!loading && !error && items.length === 0 && (
            <div className="search-results"><div className="empty-state"><Icon name="search" size={36} /><h2>Nenhum resultado</h2><p>Tente outro termo. A busca considera títulos e o conteúdo dos Sub-dados.</p></div></div>
          )}
          {hasMore && <div className="load-more"><button className="secondary-button" onClick={loadMore} disabled={loading}>{loading ? "Carregando…" : "Carregar mais resultados"}</button></div>}
        </>
      ) : (
        <div className="search-suggestions">
          <span>COMO FUNCIONA</span>
          <h2>Busca local e instantânea</h2>
          <p className="hint-row"><Icon name="files" size={16} />Localiza Neurônios pelo título definido por você.</p>
          <p className="hint-row"><Icon name="layers" size={16} />Também encontra trechos dentro dos Sub-dados — por exemplo, o resumo de uma aula.</p>
          <p className="hint-row"><Icon name="database" size={16} />Tudo é consultado no seu dispositivo, sem internet.</p>
        </div>
      )}
    </section>
  );
}
