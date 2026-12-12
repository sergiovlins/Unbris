import type { Page } from "../types";
import { greeting } from "../format";
import Icon from "./Icon";

const pageMeta: Record<Page, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: "CENTRAL DE CONHECIMENTO", title: "", description: "Seu cérebro externo está ativo e totalmente local." },
  library: { eyebrow: "REPOSITÓRIO LOCAL", title: "Biblioteca", description: "Todos os seus Neurônios e Sub-dados em um só lugar." },
  graph: { eyebrow: "MAPA DE SINAPSES", title: "Interface cerebral", description: "Explore os Neurônios e as Sinapses entre suas ideias." },
  search: { eyebrow: "RECUPERAÇÃO DE INFORMAÇÃO", title: "Pesquisar", description: "Encontre Neurônios pelo título ou pelo conteúdo dos Sub-dados." },
  settings: { eyebrow: "SISTEMA", title: "Configurações", description: "Preferências locais, importação e exportação dos seus dados." },
  neuron: { eyebrow: "NEURÔNIO", title: "Detalhes do Neurônio", description: "Organize Sub-dados e Sinapses deste tema." },
};

interface Props {
  page: Page;
  onMenu: () => void;
  onCreate: () => void;
  userName: string;
}

export default function Header({ page, onMenu, onCreate, userName }: Props) {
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
        <button className="primary-button" onClick={onCreate}><Icon name="plus" size={18} /> Novo neurônio</button>
      </div>
    </header>
  );
}
