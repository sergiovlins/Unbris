export type Page = "overview" | "library" | "graph" | "search" | "settings" | "neuron";

export interface Settings {
  user_name: string;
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
}

export interface Neuron {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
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
}

export interface SearchResult extends Paged<SearchItem> {
  query: string;
}

export interface GraphNode {
  id: number;
  title: string;
  subdata_count: number;
  degree: number;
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
  items: { source_title: string; subdata: ImportBlock[] }[];
  connections: { source: number; target: number }[];
}
