import type { Page, Stats } from "../types";
import { formatBytes } from "../format";
import Icon, { type IconName } from "./Icon";

const workspace: { id: Page; label: string; icon: IconName }[] = [
  { id: "overview", label: "Visão geral", icon: "home" },
  { id: "library", label: "Biblioteca", icon: "files" },
  { id: "graph", label: "Interface cerebral", icon: "network" },
  { id: "search", label: "Pesquisar", icon: "search" },
  { id: "history", label: "Histórico", icon: "activity" },
];

interface Props {
  page: Page;
  setPage: (page: Page) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  userName: string;
  stats: Stats | null;
}

export default function Sidebar({ page, setPage, open, setOpen, userName, stats }: Props) {
  const initials = userName.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const go = (id: Page) => {
    setPage(id);
    setOpen(false);
  };
  const activeId = page === "neuron" ? "library" : page;
  return (
    <>
      {open && <button className="sidebar-scrim" onClick={() => setOpen(false)} aria-label="Fechar menu" />}
      <aside className={`sidebar ${open ? "is-open" : ""}`}>
        <div className="brand">
          <img src="/assets/unbris-symbol.png" alt="Símbolo U.N.B.R.I.S." />
          <div><strong>UNBRIS</strong><small>KNOWLEDGE SYSTEM</small></div>
          <button className="close-menu" onClick={() => setOpen(false)} aria-label="Fechar menu"><Icon name="x" /></button>
        </div>
        <nav aria-label="Navegação principal">
          <p className="nav-label">ESPAÇO DE TRABALHO</p>
          {workspace.map((item) => (
            <button key={item.id} className={activeId === item.id ? "active" : ""} aria-current={activeId === item.id ? "page" : undefined} onClick={() => go(item.id)}>
              <Icon name={item.icon} /><span>{item.label}</span>
              {item.id === "library" && stats && <em>{stats.neurons.toLocaleString("pt-BR")}</em>}
            </button>
          ))}
          <p className="nav-label secondary-label">SISTEMA</p>
          <button className={activeId === "settings" ? "active" : ""} aria-current={activeId === "settings" ? "page" : undefined} onClick={() => go("settings")}>
            <Icon name="settings" /><span>Configurações</span>
          </button>
        </nav>
        <div className="storage-card">
          <div className="storage-title"><span><Icon name="database" size={16} /> Armazenamento local</span><strong>{stats ? formatBytes(stats.db_size_bytes) : "—"}</strong></div>
          <p>Banco DuckDB neste dispositivo</p>
          <button onClick={() => go("settings")}>Ver local dos dados <Icon name="chevron" size={14} /></button>
        </div>
        <div className="profile">
          <div className="avatar">{initials}</div>
          <div><strong>{userName}</strong><small>100% offline</small></div>
          <span className="status-dot" />
        </div>
      </aside>
    </>
  );
}
