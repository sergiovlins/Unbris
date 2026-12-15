export type Page = "overview" | "library" | "graph" | "search" | "history" | "settings" | "neuron";

export interface Milestones {
  neurons: number[];
  connections: number[];
}

export interface InterfacePrefs {
  theme: "dark" | "light";
  scale: 100 | 115 | 130;
  high_contrast: boolean;
}

export interface Settings {
  user_name: string;
  milestones: Milestones;
  interface: InterfacePrefs;
  export_password_set: boolean;
}

export interface Stats {
  neurons: number;
  subdata: number;
  connections: number;
  db_size_bytes: number;
  db_path: string;
}

export interface NeuronSummary {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  subdata_count: number;
  connection_count: number;
  excerpt: string;
  color: string | null;
}

export interface SubData {
  id: number;
  heading: string;
  content: string;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ConnectionRef {
  id: number;
  neuron_id: number;
  title: string;
  color: string | null;
}

export interface Neuron {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  color: string | null;
  subdata: SubData[];
  connections: ConnectionRef[];
}

export interface Paged<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface SearchItem {
  id: number;
  title: string;
  updated_at: string;
  title_match: boolean;
  subdata_match: { id: number; heading: string } | null;
  snippet: string;
  color: string | null;
}

export interface SearchResult extends Paged<SearchItem> {
  query: string;
}

export interface GraphNode {
  id: number;
  title: string;
  subdata_count: number;
  degree: number;
  color: string | null;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: { id: number; source: number; target: number }[];
}

export interface ImportBlock {
  heading: string;
  content: string;
}

export interface ImportPreview {
  format: "json" | "md" | "txt";
  items: { source_title: string; subdata: ImportBlock[]; color?: string }[];
  connections: { source: number; target: number }[];
}

export interface HistoryPoint {
  date: string;
  neurons: number;
  connections: number;
  cumulative_neurons: number;
  cumulative_connections: number;
}

export interface HistoryData {
  totals: {
    neurons_created: number;
    connections_created: number;
    neurons_deleted: number;
    connections_deleted: number;
    neurons_existing: number;
    connections_existing: number;
    first_event_at: string | null;
  };
  days: number;
  series: HistoryPoint[];
}

export interface StructureEvent {
  id: number;
  kind: "neuron_created" | "neuron_deleted" | "connection_created" | "connection_deleted";
  entity_id: number | null;
  label: string;
  source: "manual" | "import" | "backfill";
  occurred_at: string;
}

export interface NotificationItem {
  id: number;
  kind: string;
  metric: "neurons" | "connections";
  threshold: number;
  message: string;
  created_at: string;
  read: boolean;
}

export interface NotificationList {
  unread: number;
  items: NotificationItem[];
}

export interface ImportItemPayload {
  title?: string;
  target_id?: number;
  color?: string;
  subdata: ImportBlock[];
}
