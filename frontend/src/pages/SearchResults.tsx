import { useEffect, useRef, useState } from "react";
import { api, isAbort } from "../api";
import NeuronCard from "../components/NeuronCard";
import type { SearchItem } from "../types";
import { useDebounced } from "../useDebounced";

const PAGE = 20;

/**
 * Busca com debounce, cancelamento da consulta anterior (AbortController)
 * e paginação sob demanda. Reutilizada na Biblioteca e na página Pesquisar.
 */
export function useSearch(query: string) {
  const term = useDebounced(query.trim(), 250);
  const [items, setItems] = useState<SearchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  const run = (offset: number) => {
    controller.current?.abort();
    if (!term) {
      setItems([]);
      setTotal(0);
      setLoading(false);
      setError("");
      return;
    }
    const ctrl = new AbortController();
    controller.current = ctrl;
    setLoading(true);
    api
      .search(term, PAGE, offset, ctrl.signal)
      .then((res) => {
        setItems((prev) => (offset === 0 ? res.items : [...prev, ...res.items]));
        setTotal(res.total);
        setError("");
      })
      .catch((err) => {
        if (!isAbort(err)) setError((err as Error).message);
      })
      .finally(() => {
        if (controller.current === ctrl) setLoading(false);
      });
  };

  useEffect(() => {
    run(0);
    return () => controller.current?.abort();
  }, [term]);

  return { term, items, total, loading, error, loadMore: () => run(items.length), hasMore: items.length < total };
}

export function SearchResultCards({ items, openNeuron, className = "search-results" }: { items: SearchItem[]; openNeuron: (id: number) => void; className?: string }) {
  return (
    <div className={className}>
      {items.map((item) => (
        <NeuronCard
          key={item.id}
          id={item.id}
          title={item.title}
          text={item.snippet}
          label={item.subdata_match ? `Sub-dado${item.subdata_match.heading ? `: ${item.subdata_match.heading}` : ""}` : "Título"}
          date={item.updated_at}
          color={item.color}
          onOpen={openNeuron}
        />
      ))}
    </div>
  );
}
