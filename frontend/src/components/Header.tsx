import { useEffect, useRef, useState } from "react";
import type { NotificationList, Page } from "../types";
import { formatDate, greeting } from "../format";
import Icon from "./Icon";

const pageMeta: Record<Page, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: "CENTRAL DE CONHECIMENTO", title: "", description: "Seu cérebro externo está ativo e totalmente local." },
  library: { eyebrow: "REPOSITÓRIO LOCAL", title: "Biblioteca", description: "Todos os seus Neurônios e Sub-dados em um só lugar." },
  graph: { eyebrow: "MAPA DE SINAPSES", title: "Interface cerebral", description: "Explore os Neurônios e as Sinapses entre suas ideias." },
  search: { eyebrow: "RECUPERAÇÃO DE INFORMAÇÃO", title: "Pesquisar", description: "Encontre Neurônios pelo título ou pelo conteúdo dos Sub-dados." },
  history: { eyebrow: "EVENTOS ESTRUTURAIS", title: "Histórico", description: "Acompanhe a evolução da quantidade de Neurônios e Sinapses ao longo do tempo." },
  settings: { eyebrow: "SISTEMA", title: "Configurações", description: "Preferências locais, segurança, notificações, importação e exportação." },
  neuron: { eyebrow: "NEURÔNIO", title: "Detalhes do Neurônio", description: "Organize Sub-dados e Sinapses deste tema." },
};

interface Props {
  page: Page;
  onMenu: () => void;
  onCreate: () => void;
  userName: string;
  notifications: NotificationList | null;
  onReadNotifications: (id?: number) => void;
  onConfigureMilestones: () => void;
}

export default function Header({ page, onMenu, onCreate, userName, notifications, onReadNotifications, onConfigureMilestones }: Props) {
  const meta = pageMeta[page];
  const firstName = userName.trim().split(" ")[0];
  return (
    <header className="topbar">
      <button className="icon-button mobile-menu" onClick={onMenu} aria-label="Abrir menu"><Icon name="menu" /></button>
      <div className="page-heading">
        <span>{meta.eyebrow}</span>
        <h1>{page === "overview" ? `${greeting()}, ${firstName}.` : meta.title}</h1>
        <p>{meta.description}</p>
      </div>
      <div className="top-actions">
        <NotificationBell notifications={notifications} onRead={onReadNotifications} onConfigure={onConfigureMilestones} />
        <button className="primary-button" onClick={onCreate}><Icon name="plus" size={18} /> Novo neurônio</button>
      </div>
    </header>
  );
}

/** Aba de notificações com os alertas de marcos alcançados. */
function NotificationBell({ notifications, onRead, onConfigure }: { notifications: NotificationList | null; onRead: (id?: number) => void; onConfigure: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = notifications?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="notification-wrap" ref={ref}>
      <button className="icon-button notification" onClick={() => setOpen(!open)} aria-label={unread ? `Notificações: ${unread} não lidas` : "Notificações"} aria-expanded={open}>
        <Icon name="bell" size={19} />
        {unread > 0 && <i />}
      </button>
      {open && (
        <div className="notification-panel panel" role="dialog" aria-label="Notificações">
          <div className="notification-head">
            <div><span>NOTIFICAÇÕES</span><h2>Marcos alcançados</h2></div>
            {unread > 0 && <button onClick={() => onRead()}>Marcar todas como lidas</button>}
          </div>
          {!notifications || notifications.items.length === 0 ? (
            <div className="notification-empty">
              <Icon name="bell" size={26} />
              <p>Nenhuma notificação ainda.</p>
              <small>Defina marcos de Neurônios e Sinapses criados para ser avisado quando forem alcançados.</small>
            </div>
          ) : (
            <ul className="notification-list">
              {notifications.items.map((n) => (
                <li key={n.id} className={n.read ? "" : "unread"}>
                  <button onClick={() => !n.read && onRead(n.id)} title={n.read ? undefined : "Marcar como lida"}>
                    <span className="notification-icon"><Icon name={n.metric === "connections" ? "link" : "files"} size={15} /></span>
                    <span className="notification-text"><strong>{n.message}</strong><small>{formatDate(n.created_at)}</small></span>
                    {!n.read && <em aria-label="Não lida" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button className="notification-config" onClick={() => { setOpen(false); onConfigure(); }}>
            <Icon name="settings" size={14} /> Configurar marcos
          </button>
        </div>
      )}
    </div>
  );
}
