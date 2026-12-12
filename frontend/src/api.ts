import type {
  GraphData,
  ImportBlock,
  ImportPreview,
  Neuron,
  NeuronSummary,
  Paged,
  SearchResult,
  Settings,
  Stats,
  SubData,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("Não foi possível falar com o servidor local do UNBRIS.", 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || "Erro inesperado.", response.status);
  return data as T;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  settings: () => request<Settings>("/api/settings"),
  saveSettings: (changes: Partial<Settings>) => request<Settings>("/api/settings", { method: "PUT", body: json(changes) }),
  stats: () => request<Stats>("/api/stats"),
  neurons: (limit = 24, offset = 0) => request<Paged<NeuronSummary>>(`/api/neurons?limit=${limit}&offset=${offset}`),
  neuron: (id: number, signal?: AbortSignal) => request<Neuron>(`/api/neurons/${id}`, { signal }),
  createNeuron: (title: string, subdata: ImportBlock[] = []) =>
    request<Neuron>("/api/neurons", { method: "POST", body: json({ title, subdata }) }),
  renameNeuron: (id: number, title: string) => request<Neuron>(`/api/neurons/${id}`, { method: "PUT", body: json({ title }) }),
  deleteNeuron: (id: number) =>
    request<{ subdata_removed: number; connections_removed: number }>(`/api/neurons/${id}`, { method: "DELETE" }),
  addSubData: (neuronId: number, heading: string, content: string) =>
    request<SubData>(`/api/neurons/${neuronId}/subdata`, { method: "POST", body: json({ heading, content }) }),
  updateSubData: (id: number, heading: string, content: string) =>
    request<SubData>(`/api/subdata/${id}`, { method: "PUT", body: json({ heading, content }) }),
  deleteSubData: (id: number) => request<{ deleted: boolean }>(`/api/subdata/${id}`, { method: "DELETE" }),
  connect: (sourceId: number, targetId: number) =>
    request<{ id: number }>("/api/connections", { method: "POST", body: json({ source_id: sourceId, target_id: targetId }) }),
  disconnect: (id: number) => request<{ deleted: boolean }>(`/api/connections/${id}`, { method: "DELETE" }),
  graph: () => request<GraphData>("/api/graph"),
  search: (q: string, limit = 20, offset = 0, signal?: AbortSignal) =>
    request<SearchResult>(`/api/search?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`, { signal }),
  exportUrl: (format: "json" | "md", neuronId?: number) =>
    `/api/export?format=${format}${neuronId ? `&neuron_id=${neuronId}` : ""}`,
  importPreview: (filename: string, content: string) =>
    request<ImportPreview>("/api/import/preview", { method: "POST", body: json({ filename, content }) }),
  importCommit: (items: { title: string; subdata: ImportBlock[] }[], connections: ImportPreview["connections"]) =>
    request<{ created: { id: number; title: string }[]; connections: number }>("/api/import/commit", {
      method: "POST",
      body: json({ items, connections }),
    }),
};

export function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}
