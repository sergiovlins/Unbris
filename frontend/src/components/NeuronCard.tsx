import { formatDate, neuronColor, plural } from "../format";
import Icon from "./Icon";

interface Props {
  id: number;
  title: string;
  text: string;
  label: string;
  date: string;
  links?: number;
  color?: string | null;
  onOpen: (id: number) => void;
}

export default function NeuronCard({ id, title, text, label, date, links, color: chosen, onOpen }: Props) {
  const color = neuronColor(id, chosen);
  return (
    <article className="note-card">
      <button className="card-hit" onClick={() => onOpen(id)} aria-label={`Abrir Neurônio ${title}`} />
      <div className="note-accent" style={{ background: color, color }} />
      <div className="card-top"><span className="tag"><i style={{ background: color }} />{label}</span></div>
      <h3>{title}</h3>
      <p>{text || <em className="muted-text">Sem Sub-dados ainda.</em>}</p>
      <div className="note-meta">
        <span><Icon name="clock" size={14} />{formatDate(date)}</span>
        {links !== undefined && <span title={plural(links, "Sinapse", "Sinapses")}><Icon name="link" size={14} />{links}</span>}
      </div>
    </article>
  );
}
