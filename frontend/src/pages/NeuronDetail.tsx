import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, isAbort, isLockedError } from "../api";
import Icon from "../components/Icon";
import ExportControls from "../components/ExportControls";
import { ConfirmDialog } from "../components/Modals";
import VaultUnlock from "../components/VaultUnlock";
import { formatDate, NEURON_PALETTE, neuronColor, plural } from "../format";
import type { Neuron, SearchItem, SubData, VaultStatus } from "../types";
import { useDebounced } from "../useDebounced";

interface Props {
  neuronId: number;
  onBack: () => void;
  openNeuron: (id: number) => void;
  onChanged: () => void;
  onDeleted: (title: string) => void;
  notify: (text: string, kind?: "ok" | "error") => void;
  passwordSet: boolean;
  onGoToSecurity: () => void;
  /** Neurônios Protegidos */
  vault: VaultStatus | null;
  onVault: (status: VaultStatus) => void;
}

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export default function NeuronDetail({ neuronId, onBack, openNeuron, onChanged, onDeleted, notify, passwordSet, onGoToSecurity, vault, onVault }: Props) {
  const [neuron, setNeuron] = useState<Neuron | null>(null);
  const [loadError, setLoadError] = useState("");
  const [locked, setLocked] = useState(false); // Neurônio protegido com a sessão bloqueada
  const [confirmDelete, setConfirmDelete] = useState(false);

  const reload = async () => {
    const fresh = await api.neuron(neuronId);
    setNeuron(fresh);
    return fresh;
  };

  useEffect(() => {
    const ctrl = new AbortController();
    setNeuron(null);
    setLoadError("");
    setLocked(false);
    api
      .neuron(neuronId, ctrl.signal)
      .then(setNeuron)
      .catch((err) => {
        if (isAbort(err)) return;
        if (isLockedError(err)) setLocked(true);
        else setLoadError(errorText(err, "Não foi possível carregar o Neurônio."));
      });
    return () => ctrl.abort();
  }, [neuronId, vault?.unlocked]);

  const mutate = async (action: () => Promise<unknown>, success?: string) => {
    try {
      await action();
      await reload();
      onChanged();
      if (success) notify(success);
      return true;
    } catch (err) {
      notify(errorText(err, "Não foi possível salvar a alteração."), "error");
      if (isLockedError(err)) api.vault().then(onVault).catch(() => undefined); // a sessão expirou
      return false;
    }
  };

  if (locked) {
    return (
      <section className="neuron-locked">
        <button className="back-link" onClick={onBack}><Icon name="back" size={14} /> Biblioteca</button>
        <div className="panel neuron-locked-card">
          <VaultUnlock vault={vault} onVault={onVault} onGoToSecurity={onGoToSecurity} />
        </div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="empty-state panel">
        <Icon name="x" size={36} /><h2>{loadError}</h2>
        <button className="secondary-button" onClick={onBack}><Icon name="back" size={14} /> Voltar à Biblioteca</button>
      </section>
    );
  }
  if (!neuron) return <p className="loading-text">Carregando Neurônio…</p>;

  return (
    <section className="neuron-layout">
      <div className="neuron-main">
        <button className="back-link" onClick={onBack}><Icon name="back" size={14} /> Biblioteca</button>
        {neuron.protected && <span className="protected-badge"><Icon name="lock" size={11} /> NEURÔNIO PROTEGIDO</span>}
        <TitleEditor neuron={neuron} onSave={(title) => mutate(() => api.renameNeuron(neuron.id, title), "Título atualizado.")} />
        <p className="neuron-dates">Criado em {formatDate(neuron.created_at)} · Atualizado em {formatDate(neuron.updated_at)}</p>

        <div className="section-header subdata-heading">
          <div><span>SUB-DADOS</span><h2>{plural(neuron.subdata.length, "bloco de informação", "blocos de informação")}</h2></div>
        </div>
        {neuron.subdata.length === 0 && <p className="muted-text subdata-empty">Este Neurônio ainda não possui Sub-dados. Adicione o primeiro abaixo.</p>}
        <div className="subdata-list">
          {neuron.subdata.map((sub) => (
            <SubDataCard
              key={sub.id}
              sub={sub}
              onSave={(heading, content) => mutate(() => api.updateSubData(sub.id, heading, content), "Sub-dado atualizado.")}
              onDelete={() => mutate(() => api.deleteSubData(sub.id), "Sub-dado removido.")}
            />
          ))}
        </div>
        <SubDataForm onSubmit={(heading, content) => mutate(() => api.addSubData(neuron.id, heading, content), "Sub-dado adicionado.")} />
      </div>

      <aside className="neuron-side">
        <div className="panel side-panel">
          <span>SINAPSES</span>
          <h2>{plural(neuron.connections.length, "conexão", "conexões")}</h2>
          <ul className="connection-list">
            {neuron.connections.map((c) => (
              <li key={c.id}>
                <button className="connection-open" onClick={() => openNeuron(c.neuron_id)}><Icon name="link" size={14} />{c.title}</button>
                <button className="connection-remove" onClick={() => mutate(() => api.disconnect(c.id), "Sinapse removida.")} aria-label={`Remover Sinapse com ${c.title}`}><Icon name="x" size={14} /></button>
              </li>
            ))}
          </ul>
          <ConnectionPicker neuron={neuron} onPick={(targetId) => mutate(() => api.connect(neuron.id, targetId), "Sinapse criada.")} />
        </div>
        <ColorPanel neuron={neuron} onChange={(color) => mutate(() => api.setColor(neuron.id, color), color ? "Cor atualizada." : "Cor padrão restaurada.")} />
        <ProtectionPanel neuron={neuron} vault={vault} onVault={onVault} onGoToSecurity={onGoToSecurity} mutate={mutate} />
        {!neuron.protected && <div className="panel side-panel">
          <span>EXPORTAR</span>
          <h2>Levar este Neurônio</h2>
          <ExportControls neuronId={neuron.id} passwordSet={passwordSet} onGoToSecurity={onGoToSecurity} notify={notify} />
        </div>}
        <div className="panel side-panel">
          <span>ZONA DE EXCLUSÃO</span>
          <h2>Excluir Neurônio</h2>
          <p>Remove o Neurônio, seus Sub-dados e Sinapses. Não pode ser desfeito.</p>
          <button className="danger-button" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={15} /> Excluir</button>
        </div>
      </aside>

      {confirmDelete && (
        <ConfirmDialog
          eyebrow="EXCLUIR NEURÔNIO"
          title={`Excluir “${neuron.title}”?`}
          message={
            <>
              <p>Esta ação também removerá, em cascata:</p>
              <ul>
                <li>{plural(neuron.subdata.length, "Sub-dado", "Sub-dados")}</li>
                <li>{plural(neuron.connections.length, "Sinapse", "Sinapses")}</li>
              </ul>
              <p>Esta operação não pode ser desfeita.</p>
            </>
          }
          confirmLabel="Excluir definitivamente"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await api.deleteNeuron(neuron.id);
            onDeleted(neuron.title);
          }}
        />
      )}
    </section>
  );
}

/** Cor individual do Neurônio — paleta da identidade visual ou cor livre. */
function ColorPanel({ neuron, onChange }: { neuron: Neuron; onChange: (color: string | null) => void }) {
  const current = neuronColor(neuron.id, neuron.color);
  const [draft, setDraft] = useState(neuron.color ?? current);
  useEffect(() => setDraft(neuron.color ?? current), [neuron.color, current]);
  const adjusted = neuron.color && neuron.color.toLowerCase() !== current;
  return (
    <div className="panel side-panel">
      <span>COR</span>
      <h2>Aparência do Neurônio</h2>
      <div className="color-preview">
        <i className="color-orb" style={{ ["--node-color" as string]: current }} />
        <div>
          <strong>{neuron.color ? "Cor personalizada" : "Cor padrão"}</strong>
          <small>{current.toUpperCase()}{adjusted ? " · clareada para manter a legibilidade" : ""}</small>
        </div>
      </div>
      <div className="swatches" role="group" aria-label="Paleta de cores">
        {NEURON_PALETTE.map((color) => (
          <button key={color} className={`swatch ${neuron.color === color ? "active" : ""}`} style={{ background: color }} onClick={() => onChange(color)} aria-label={`Usar a cor ${color}`} aria-pressed={neuron.color === color} />
        ))}
      </div>
      <div className="color-custom">
        <label>
          <input type="color" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Escolher cor livre" />
          <span>Cor livre</span>
        </label>
        <button className="secondary-button" onClick={() => onChange(draft)} disabled={draft.toLowerCase() === (neuron.color ?? "").toLowerCase()}>Aplicar</button>
        {neuron.color && <button className="link-button" onClick={() => onChange(null)}>Restaurar padrão</button>}
      </div>
    </div>
  );
}

/**
 * Proteger o Neurônio com a senha global (título e Sub-dados passam a ser cifrados no banco)
 * ou remover a proteção. Exige os Neurônios Protegidos desbloqueados.
 */
function ProtectionPanel({ neuron, vault, onVault, onGoToSecurity, mutate }: {
  neuron: Neuron;
  vault: VaultStatus | null;
  onVault: (status: VaultStatus) => void;
  onGoToSecurity: () => void;
  mutate: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
}) {
  const [asking, setAsking] = useState(false);
  const unlocked = !!vault?.unlocked;
  return (
    <div className="panel side-panel">
      <span>PROTEÇÃO</span>
      <h2>{neuron.protected ? "Neurônio protegido" : "Proteger com senha"}</h2>
      <p>
        {neuron.protected
          ? "Título e Sub-dados ficam criptografados. Ele só aparece na Interface cerebral (aba Neurônios Protegidos) com a senha global, e não entra na Biblioteca, na busca nem na exportação."
          : "Criptografa título e Sub-dados com a senha global e oculta este Neurônio e suas Sinapses até o desbloqueio."}
      </p>
      {neuron.protected ? (
        <button className="secondary-button" onClick={() => mutate(() => api.unprotectNeuron(neuron.id), "Proteção removida.")}>
          <Icon name="lock" size={14} /> Remover proteção
        </button>
      ) : unlocked ? (
        <button className="secondary-button" onClick={() => mutate(() => api.protectNeuron(neuron.id), "Neurônio protegido.")}>
          <Icon name="lock" size={14} /> Proteger com senha
        </button>
      ) : asking ? (
        <VaultUnlock
          vault={vault}
          compact
          onGoToSecurity={onGoToSecurity}
          onVault={async (status) => {
            onVault(status);
            setAsking(false);
            if (status.unlocked) await mutate(() => api.protectNeuron(neuron.id), "Neurônio protegido.");
          }}
        />
      ) : (
        <button className="secondary-button" onClick={() => (vault && !vault.password_set ? onGoToSecurity() : setAsking(true))}>
          <Icon name="lock" size={14} /> Proteger com senha
        </button>
      )}
    </div>
  );
}

function TitleEditor({ neuron, onSave }: { neuron: Neuron; onSave: (title: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(neuron.title);
  useEffect(() => setTitle(neuron.title), [neuron.title]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    if (title.trim() === neuron.title) return setEditing(false);
    if (await onSave(title)) setEditing(false);
  }

  if (!editing) {
    return (
      <div className="neuron-title">
        <h2>{neuron.title}</h2>
        <button className="icon-button" onClick={() => setEditing(true)} aria-label="Renomear Neurônio" title="Renomear"><Icon name="edit" size={16} /></button>
      </div>
    );
  }
  return (
    <form className="neuron-title editing" onSubmit={submit}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} aria-label="Título do Neurônio" />
      <button type="submit" className="primary-button" disabled={!title.trim()}><Icon name="check" size={15} /> Salvar</button>
      <button type="button" className="secondary-button" onClick={() => { setTitle(neuron.title); setEditing(false); }}>Cancelar</button>
    </form>
  );
}

function SubDataCard({ sub, onSave, onDelete }: { sub: SubData; onSave: (h: string, c: string) => Promise<boolean>; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (editing) {
    return (
      <SubDataForm
        initial={sub}
        onCancel={() => setEditing(false)}
        onSubmit={async (h, c) => {
          const ok = await onSave(h, c);
          if (ok) setEditing(false);
          return ok;
        }}
      />
    );
  }
  return (
    <article className="subdata-card">
      <div className="subdata-top">
        <h3>{sub.heading || <em className="muted-text">Sem tópico</em>}</h3>
        <div className="subdata-actions">
          {confirming ? (
            <>
              <span>Remover este Sub-dado?</span>
              <button className="danger-link" onClick={onDelete}>Remover</button>
              <button onClick={() => setConfirming(false)}>Cancelar</button>
            </>
          ) : (
            <>
              <button onClick={() => setEditing(true)} aria-label="Editar Sub-dado" title="Editar"><Icon name="edit" size={15} /></button>
              <button onClick={() => setConfirming(true)} aria-label="Remover Sub-dado" title="Remover"><Icon name="trash" size={15} /></button>
            </>
          )}
        </div>
      </div>
      {sub.content && <p className="subdata-content">{sub.content}</p>}
    </article>
  );
}

function SubDataForm({ initial, onSubmit, onCancel }: { initial?: SubData; onSubmit: (h: string, c: string) => Promise<boolean>; onCancel?: () => void }) {
  const [heading, setHeading] = useState(initial?.heading ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [busy, setBusy] = useState(false);
  const valid = !!heading.trim() || !!content.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    const ok = await onSubmit(heading, content);
    setBusy(false);
    if (ok && !initial) {
      setHeading("");
      setContent("");
    }
  }

  return (
    <form className={`subdata-form ${initial ? "is-editing" : ""}`} onSubmit={submit}>
      {!initial && <span className="form-eyebrow">NOVO SUB-DADO</span>}
      <input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="Tópico (opcional)" maxLength={200} aria-label="Tópico do Sub-dado" />
      <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Conteúdo do Sub-dado…" aria-label="Conteúdo do Sub-dado" />
      <div className="modal-actions">
        {onCancel && <button type="button" className="secondary-button" onClick={onCancel}>Cancelar</button>}
        <button type="submit" className="primary-button" disabled={!valid || busy}>{initial ? "Salvar Sub-dado" : <><Icon name="plus" size={15} /> Adicionar Sub-dado</>}</button>
      </div>
    </form>
  );
}

/** Seletor de Sinapse: busca outro Neurônio pelo título/conteúdo e cria o vínculo. */
function ConnectionPicker({ neuron, onPick }: { neuron: Neuron; onPick: (id: number) => Promise<boolean> }) {
  const [query, setQuery] = useState("");
  const term = useDebounced(query.trim(), 250);
  const [results, setResults] = useState<SearchItem[]>([]);
  const linked = new Set([neuron.id, ...neuron.connections.map((c) => c.neuron_id)]);

  useEffect(() => {
    if (!term) return setResults([]);
    const ctrl = new AbortController();
    api
      .search(term, 8, 0, ctrl.signal)
      .then((res) => setResults(res.items))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [term]);

  const options = results.filter((r) => !linked.has(r.id));
  return (
    <div className="connection-picker">
      <label className="inline-search">
        <Icon name="plus" size={15} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Conectar a outro Neurônio…" aria-label="Buscar Neurônio para conectar" maxLength={200} />
      </label>
      {term && (
        <ul className="picker-options">
          {options.map((r) => (
            <li key={r.id}>
              <button onClick={async () => { if (await onPick(r.id)) setQuery(""); }}><Icon name="link" size={14} />{r.title}</button>
            </li>
          ))}
          {options.length === 0 && <li className="muted-text picker-empty">Nenhum Neurônio disponível.</li>}
        </ul>
      )}
    </div>
  );
}
