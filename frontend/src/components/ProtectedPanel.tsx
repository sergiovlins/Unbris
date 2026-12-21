import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, isLockedError } from "../api";
import { neuronColor, plural } from "../format";
import type { ProtectedSummary, VaultStatus } from "../types";
import Icon from "./Icon";
import VaultUnlock from "./VaultUnlock";

interface Props {
  vault: VaultStatus | null;
  version: number;
  onVault: (status: VaultStatus) => void;
  onGoToSecurity: () => void;
  onChanged: () => void;
  notify: (text: string, kind?: "ok" | "error") => void;
  onFocus: (id: number) => void;
  openNeuron: (id: number) => void;
}

/**
 * Subseção lateral "Neurônios Protegidos" dentro da Interface Cerebral (aba do painel direito).
 * Bloqueada: formulário de senha. Desbloqueada:
 * lista dos protegidos, criação de um novo já protegido e bloqueio manual.
 */
export default function ProtectedPanel({ vault, version, onVault, onGoToSecurity, onChanged, notify, onFocus, openNeuron }: Props) {
  const [items, setItems] = useState<ProtectedSummary[] | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const unlocked = !!vault?.unlocked;

  useEffect(() => {
    if (!unlocked) return setItems(null);
    let alive = true;
    api
      .protectedNeurons()
      .then((res) => alive && setItems(res.items))
      .catch((err) => {
        if (isLockedError(err)) api.vault().then(onVault).catch(() => undefined);
      });
    return () => {
      alive = false;
    };
  }, [unlocked, version]);

  if (!unlocked) {
    return (
      <div className="protected-panel">
        <span>NEURÔNIOS PROTEGIDOS</span>
        <h2>{vault?.protected_count ? plural(vault.protected_count, "Neurônio protegido", "Neurônios protegidos") : "Área protegida"}</h2>
        <VaultUnlock vault={vault} onVault={onVault} onGoToSecurity={onGoToSecurity} compact />
      </div>
    );
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const neuron = await api.createNeuron(title, [], true);
      setTitle("");
      notify(`Neurônio protegido “${neuron.title}” criado.`);
      onChanged();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível criar o Neurônio.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function lock() {
    onVault(await api.lockVault());
    notify("Neurônios Protegidos bloqueados.");
  }

  return (
    <div className="protected-panel">
      <div className="protected-head">
        <div>
          <span>NEURÔNIOS PROTEGIDOS</span>
          <h2>{items ? plural(items.length, "Neurônio protegido", "Neurônios protegidos") : "Carregando…"}</h2>
        </div>
        <button type="button" className="icon-button" onClick={lock} aria-label="Bloquear Neurônios Protegidos" title="Bloquear agora">
          <Icon name="lock" size={15} />
        </button>
      </div>
      <p className="protected-note">
        <Icon name="check" size={12} /> Desbloqueados. Bloqueiam sozinhos após {Math.round((vault?.idle_seconds ?? 900) / 60)} minutos sem uso.
      </p>
      {items && items.length === 0 && <p className="muted-text protected-empty">Nenhum Neurônio protegido ainda. Proteja um Neurônio na página dele ou crie um novo abaixo.</p>}
      <ul className="protected-list">
        {items?.map((item) => (
          <li key={item.id}>
            <button type="button" className="protected-item" onClick={() => onFocus(item.id)} onDoubleClick={() => openNeuron(item.id)} title="Clique para localizar no grafo; duplo clique para abrir">
              <i style={{ background: neuronColor(item.id, item.color) }} />
              <span>
                <strong>{item.title}</strong>
                <small>{plural(item.subdata_count, "Sub-dado", "Sub-dados")} · {plural(item.connection_count, "Sinapse", "Sinapses")}</small>
              </span>
            </button>
            <button type="button" className="protected-open" onClick={() => openNeuron(item.id)} aria-label={`Abrir ${item.title}`}>
              <Icon name="chevron" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <form className="protected-new" onSubmit={create}>
        <input className="text-field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Novo Neurônio protegido" maxLength={200} aria-label="Título do novo Neurônio protegido" />
        <button type="submit" className="secondary-button" disabled={!title.trim() || busy}>
          <Icon name="plus" size={13} /> Criar
        </button>
      </form>
    </div>
  );
}
