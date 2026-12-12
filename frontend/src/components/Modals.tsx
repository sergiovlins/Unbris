import { useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "../api";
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

/** Criação de Neurônio com título manual obrigatório; o texto opcional vira o primeiro Sub-dado. */
export function CreateNeuronModal({ onClose, onCreated }: { onClose: () => void; onCreated: (neuron: Neuron) => void }) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const neuron = await api.createNeuron(title, content.trim() ? [{ heading: "", content }] : []);
      onCreated(neuron);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível criar o Neurônio.");
      setBusy(false);
    }
  }

  return (
    <Modal eyebrow="NOVO NEURÔNIO" title="Capture uma ideia" onClose={onClose}>
      <form onSubmit={submit} className="modal-form">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título do Neurônio (obrigatório)" maxLength={200} autoFocus aria-label="Título do Neurônio" />
        <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Comece a escrever. Este texto será o primeiro Sub-dado (opcional)." aria-label="Primeiro Sub-dado" />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={!title.trim() || busy}>Criar neurônio</button>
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
