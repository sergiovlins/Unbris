import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import Icon from "./Icon";
import { Modal } from "./Modals";

interface Props {
  neuronId?: number;
  passwordSet: boolean;
  disabled?: boolean;
  onGoToSecurity?: () => void;
  notify: (text: string, kind?: "ok" | "error") => void;
}

/**
 * Exportação em Markdown ou JSON, opcionalmente protegida com a senha de exportação
 * cadastrada nas Configurações; o arquivo protegido (.unbris) só abre com essa senha.
 */
export default function ExportControls({ neuronId, passwordSet, disabled = false, onGoToSecurity, notify }: Props) {
  const [protect, setProtect] = useState(false);
  const [pending, setPending] = useState<"json" | "md" | null>(null);
  const encrypt = protect && passwordSet;

  return (
    <div className="export-controls">
      <label className={`check-row ${passwordSet ? "" : "is-disabled"}`}>
        <input type="checkbox" checked={encrypt} disabled={!passwordSet || disabled} onChange={(e) => setProtect(e.target.checked)} />
        <span><Icon name="lock" size={13} /> Proteger com senha (criptografia)</span>
      </label>
      {!passwordSet && (
        <small className="muted-text export-hint">
          Para proteger exportações, cadastre uma senha em{" "}
          {onGoToSecurity ? <button type="button" className="link-button" onClick={onGoToSecurity}>Configurações › Segurança</button> : "Configurações › Segurança"}.
        </small>
      )}
      <div className="button-row">
        {(["md", "json"] as const).map((format) =>
          encrypt ? (
            <button key={format} type="button" className="secondary-button" disabled={disabled} onClick={() => setPending(format)}>
              <Icon name="lock" size={14} /> {format === "md" ? "Markdown" : "JSON"} protegido
            </button>
          ) : (
            <a key={format} className={`secondary-button ${disabled ? "is-disabled" : ""}`} href={disabled ? undefined : api.exportUrl(format, neuronId)} download aria-disabled={disabled}>
              <Icon name="download" size={14} /> {format === "md" ? "Markdown" : "JSON"}
            </a>
          ),
        )}
      </div>
      {pending && (
        <ProtectedExportDialog
          format={pending}
          neuronId={neuronId}
          onClose={() => setPending(null)}
          onDone={() => {
            setPending(null);
            notify("Arquivo protegido exportado. Guarde a senha: sem ela não é possível abrir o arquivo.");
          }}
        />
      )}
    </div>
  );
}

function ProtectedExportDialog({ format, neuronId, onClose, onDone }: { format: "json" | "md"; neuronId?: number; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.exportProtected(format, password, neuronId);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível exportar.");
      setBusy(false);
    }
  }

  return (
    <Modal eyebrow="EXPORTAÇÃO PROTEGIDA" title="Confirme a senha de exportação" onClose={onClose}>
      <form onSubmit={submit} className="modal-form">
        <p className="import-intro">O arquivo {format === "md" ? "Markdown" : "JSON"} será criptografado (AES-256-GCM) e salvo com a extensão <strong>.unbris</strong>.</p>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha de exportação" autoFocus autoComplete="current-password" aria-label="Senha de exportação" />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={!password || busy}>{busy ? "Protegendo…" : "Exportar protegido"}</button>
        </div>
      </form>
    </Modal>
  );
}
