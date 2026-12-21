import type {
  GraphData,
  HistoryData,
  ImportItemPayload,
  ImportBlock,
  ImportPreview,
  Neuron,
  NeuronSummary,
  NotificationList,
  Paged,
  ProtectedSummary,
  SearchResult,
  Settings,
  Stats,
  StructureEvent,
  SubData,
  VaultStatus,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function send(path: string, options: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("Não foi possível falar com o servidor local do UNBRIS.", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error || "Erro inesperado.", response.status, data);
  }
  return response;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await send(path, options);
  return (await response.json().catch(() => ({}))) as T;
}

const json = (body: unknown) => JSON.stringify(body);

export interface ExistingNeuron {
  id: number;
  title: string;
}

/** Extrai o Neurônio existente de um erro de título duplicado. */
export function existingFrom(error: unknown): ExistingNeuron | null {
  if (error instanceof ApiError && error.status === 409 && error.data.existing) return error.data.existing as ExistingNeuron;
  return null;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  settings: () => request<Settings>("/api/settings"),
  saveSettings: (changes: Partial<Pick<Settings, "user_name" | "interface">>) =>
    request<Settings>("/api/settings", { method: "PUT", body: json(changes) }),
  stats: () => request<Stats>("/api/stats"),
  neurons: (limit = 24, offset = 0) => request<Paged<NeuronSummary>>(`/api/neurons?limit=${limit}&offset=${offset}`),
  neuron: (id: number, signal?: AbortSignal) => request<Neuron>(`/api/neurons/${id}`, { signal }),
  lookupTitle: (title: string, signal?: AbortSignal) =>
    request<{ exists: boolean; id?: number; title?: string }>(`/api/neurons/lookup?title=${encodeURIComponent(title)}`, { signal }),
  createNeuron: (title: string, subdata: ImportBlock[] = [], isProtected = false) =>
    request<Neuron>("/api/neurons", { method: "POST", body: json({ title, subdata, protected: isProtected }) }),
  renameNeuron: (id: number, title: string) => request<Neuron>(`/api/neurons/${id}`, { method: "PUT", body: json({ title }) }),
  setColor: (id: number, color: string | null) => request<Neuron>(`/api/neurons/${id}`, { method: "PUT", body: json({ color }) }),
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
  history: (days: number, signal?: AbortSignal) =>
    request<HistoryData>(`/api/history?days=${days}&tz_offset=${new Date().getTimezoneOffset()}`, { signal }),
  events: (kind: "all" | "neurons" | "connections", limit = 30, offset = 0) =>
    request<Paged<StructureEvent>>(`/api/history/events?kind=${kind}&limit=${limit}&offset=${offset}`),
  notifications: () => request<NotificationList>("/api/notifications"),
  readNotifications: (id?: number) => request<NotificationList>("/api/notifications/read", { method: "POST", body: json(id ? { id } : {}) }),
  passwordProblems: (password: string) => request<{ problems: string[] }>("/api/security/password-policy", { method: "POST", body: json({ password }) }),
  setExportPassword: (newPassword: string, currentPassword?: string) =>
    request<Settings>("/api/security/export-password", { method: "PUT", body: json({ new_password: newPassword, current_password: currentPassword }) }),
  removeExportPassword: (currentPassword: string) =>
    request<Settings>("/api/security/export-password/remove", { method: "POST", body: json({ current_password: currentPassword }) }),
  // Neurônios Protegidos
  vault: () => request<VaultStatus>("/api/vault"),
  unlockVault: (password: string) => request<VaultStatus>("/api/vault/unlock", { method: "POST", body: json({ password }) }),
  lockVault: () => request<VaultStatus>("/api/vault/lock", { method: "POST", body: json({}) }),
  protectedNeurons: () => request<{ items: ProtectedSummary[] }>("/api/vault/neurons"),
  protectNeuron: (id: number) => request<Neuron>(`/api/neurons/${id}/protect`, { method: "POST", body: json({}) }),
  unprotectNeuron: (id: number) => request<Neuron>(`/api/neurons/${id}/unprotect`, { method: "POST", body: json({}) }),
  resetVault: (newPassword: string) =>
    request<{ removed: { neurons: number; subdata: number; connections: number }; settings: Settings; vault: VaultStatus }>(
      "/api/vault/reset",
      { method: "POST", body: json({ confirm: true, new_password: newPassword }) },
    ),
  exportUrl: (format: "json" | "md", neuronId?: number) =>
    `/api/export?format=${format}${neuronId ? `&neuron_id=${neuronId}` : ""}`,
  /** Exportação cifrada; o arquivo é baixado pelo navegador. */
  exportProtected: async (format: "json" | "md", password: string, neuronId?: number) => {
    const response = await send("/api/export", { method: "POST", body: json({ format, password, neuron_id: neuronId }) });
    const disposition = response.headers.get("Content-Disposition") || "";
    const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `unbris-export-${format}.unbris`;
    triggerDownload(await response.blob(), filename);
  },
  importPreview: (filename: string, content: string, password?: string) =>
    request<ImportPreview | { encrypted: true }>("/api/import/preview", { method: "POST", body: json({ filename, content, password }) }),
  importCommit: (items: ImportItemPayload[], connections: ImportPreview["connections"]) =>
    request<{ created: { id: number; title: string }[]; merged: { id: number; title: string; subdata_added: number }[]; connections: number }>(
      "/api/import/commit",
      { method: "POST", body: json({ items, connections }) },
    ),
};

export function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

/** O erro indica recurso protegido com a sessão bloqueada. */
export function isLockedError(error: unknown) {
  return error instanceof ApiError && error.status === 403 && error.data.locked === true;
}
