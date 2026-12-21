import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, existingFrom, type ExistingNeuron } from "../api";
import { useDebounced } from "../useDebounced";
import type { Neuron } from "../types";
import Icon from "./Icon";

export function Modal({ eyebrow, title, onClose, children }: { eyebrow: string; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><span>{eyebrow}</span><h2>{title}</h2></div>
          <button onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Criação de Neurônio com título manual obrigatório; o texto opcional vira o primeiro Sub-dado.
 * Avisa assim que o título digitado já existe e impede o duplicado. Como alternativa
 * aprovada, permite acrescentar o texto como Sub-dado do Neurônio existente.
 */
export function CreateNeuronModal({ onClose, onCreated, onMerged }: {
  onClose: () => void;
  onCreated: (neuron: Neuron) => void;
  onMerged: (neuronId: number, title: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<ExistingNeuron | null>(null);
  const term = useDebounced(title.trim(), 300);

  useEffect(() => {
    if (!term) return setExisting(null);
    const ctrl = new AbortController();
    api
      .lookupTitle(term, ctrl.signal)
      .then((res) => setExisting(res.exists && res.id ? { id: res.id, title: res.title ?? term } : null))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [term]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy || existing) return;
    setBusy(true);
    setError("");
    try {
      const neuron = await api.createNeuron(title, content.trim() ? [{ heading: "", content }] : []);
      onCreated(neuron);
    } catch (err) {
      const found = existingFrom(err);
      if (found) setExisting(found);
      else setError(err instanceof ApiError ? err.message : "Não foi possível criar o Neurônio.");
      setBusy(false);
    }
  }

  async function merge() {
    if (!existing || !content.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.addSubData(existing.id, "", content);
      onMerged(existing.id, existing.title);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível adicionar o Sub-dado.");
      setBusy(false);
    }
  }

  return (
    <Modal eyebrow="NOVO NEURÔNIO" title="Capture uma ideia" onClose={onClose}>
      <form onSubmit={submit} className="modal-form">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título do Neurônio (obrigatório)" maxLength={200} autoFocus aria-label="Título do Neurônio" aria-invalid={!!existing} className={existing ? "has-conflict" : ""} />
        {existing && (
          <div className="duplicate-notice" role="alert">
            <p><strong>Já existe um Neurônio chamado “{existing.title}”.</strong> Não é possível criar outro com o mesmo título.</p>
            <p className="duplicate-hint">Você pode escolher outro título ou adicionar o texto abaixo como um novo Sub-dado do Neurônio existente.</p>
            <button type="button" className="secondary-button" onClick={merge} disabled={!content.trim() || busy}>
              <Icon name="plus" size={14} /> Adicionar como Sub-dado de “{existing.title}”
            </button>
            {!content.trim() && <small>Escreva um conteúdo para poder adicioná-lo como Sub-dado.</small>}
          </div>
        )}
        <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Comece a escrever. Este texto será o primeiro Sub-dado (opcional)." aria-label="Primeiro Sub-dado" />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={!title.trim() || busy || !!existing}>Criar neurônio</button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({ eyebrow, title, message, confirmLabel, onCancel, onConfirm }: {
  eyebrow: string;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível concluir a operação.");
      setBusy(false);
    }
  }
  return (
    <Modal eyebrow={eyebrow} title={title} onClose={onCancel}>
      <div className="confirm-body">{message}</div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="secondary-button" onClick={onCancel} autoFocus>Cancelar</button>
        <button className="danger-button" onClick={confirm} disabled={busy}><Icon name="trash" size={15} /> {confirmLabel}</button>
      </div>
    </Modal>
  );
}
