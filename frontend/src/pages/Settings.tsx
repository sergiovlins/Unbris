import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import Icon from "../components/Icon";
import { Modal } from "../components/Modals";
import { formatBytes, plural } from "../format";
import type { ImportPreview, Settings as SettingsType, Stats } from "../types";

interface Props {
  settings: SettingsType;
  stats: Stats | null;
  onSettings: (settings: SettingsType) => void;
  onImported: (count: number, firstId: number) => void;
  notify: (text: string, kind?: "ok" | "error") => void;
}

type Tab = "general" | "portability";

export default function Settings({ settings, stats, onSettings, onImported, notify }: Props) {
  const [tab, setTab] = useState<Tab>("general");
  return (
    <section className="settings-layout">
      <div className="settings-nav panel">
        <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}>Geral</button>
        <button className={tab === "portability" ? "active" : ""} onClick={() => setTab("portability")}>Importar e exportar</button>
      </div>
      {tab === "general" ? (
        <General settings={settings} stats={stats} onSettings={onSettings} notify={notify} />
      ) : (
        <Portability stats={stats} onImported={onImported} notify={notify} />
      )}
    </section>
  );
}

function General({ settings, stats, onSettings, notify }: Omit<Props, "onImported">) {
  const [name, setName] = useState(settings.user_name);
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== settings.user_name && name.trim().length >= 2;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!changed) return;
    setBusy(true);
    try {
      onSettings(await api.saveSettings({ user_name: name }));
      notify("Preferências salvas.");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível salvar.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="settings-content panel" onSubmit={submit}>
      <span>PREFERÊNCIAS</span><h2>Configurações gerais</h2><p>Preferências salvas em um arquivo JSON local, separado do banco de conhecimento.</p>
      <div className="setting-row stacked">
        <div><strong>Seu nome</strong><small>Usado apenas para a saudação nesta instalação.</small></div>
        <input className="text-field" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Seu nome" />
      </div>
      <div className="setting-row stacked">
        <div><strong>Local dos dados</strong><small>Todos os arquivos permanecem no seu dispositivo ({stats ? formatBytes(stats.db_size_bytes) : "—"}).</small></div>
        <div className="path-field"><span>{stats?.db_path ?? "—"}</span></div>
      </div>
      <button className="primary-button save-button" type="submit" disabled={!changed || busy}>Salvar alterações</button>
    </form>
  );
}

function Portability({ stats, onImported, notify }: Pick<Props, "stats" | "onImported" | "notify">) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<(ImportPreview & { filename: string }) | null>(null);
  const [error, setError] = useState("");
  const empty = stats?.neurons === 0;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > 10 * 1024 * 1024) return setError("Arquivo grande demais (limite de 10 MB).");
    try {
      const content = await file.text();
      const result = await api.importPreview(file.name, content);
      setPreview({ ...result, filename: file.name });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível ler o arquivo.");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  return (
    <div className="settings-content panel">
      <span>PORTABILIDADE</span><h2>Importar e exportar</h2><p>Transfira seus Neurônios manualmente entre dispositivos. Formatos: .json, .md e .txt.</p>
      <div className="setting-row">
        <div><strong>Exportar todos os Neurônios</strong><small>JSON é completo e reimportável; Markdown é ideal para leitura.</small></div>
        <div className="button-row">
          <a className={`secondary-button ${empty ? "is-disabled" : ""}`} href={empty ? undefined : api.exportUrl("md")} download aria-disabled={empty}><Icon name="download" size={14} /> Markdown</a>
          <a className={`secondary-button ${empty ? "is-disabled" : ""}`} href={empty ? undefined : api.exportUrl("json")} download aria-disabled={empty}><Icon name="download" size={14} /> JSON</a>
        </div>
      </div>
      <div className="setting-row">
        <div><strong>Importar conteúdo</strong><small>Ex.: resumos gerados externamente. Você definirá o título de cada Neurônio antes de salvar.</small></div>
        <button className="primary-button" onClick={() => fileInput.current?.click()}><Icon name="upload" size={15} /> Escolher arquivo</button>
        <input ref={fileInput} type="file" accept=".json,.md,.markdown,.txt" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {preview && (
        <ImportTitlesModal
          preview={preview}
          onClose={() => setPreview(null)}
          onDone={(count, firstId) => {
            setPreview(null);
            notify(`${plural(count, "Neurônio importado", "Neurônios importados")}.`);
            onImported(count, firstId);
          }}
        />
      )}
    </div>
  );
}

/** Importação: etapa obrigatória de título manual antes da gravação. Nenhum título é preenchido automaticamente. */
function ImportTitlesModal({ preview, onClose, onDone }: { preview: ImportPreview & { filename: string }; onClose: () => void; onDone: (count: number, firstId: number) => void }) {
  const [titles, setTitles] = useState<string[]>(() => preview.items.map(() => ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = titles.every((t) => t.trim());
  useEffect(() => setTitles(preview.items.map(() => "")), [preview]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const items = preview.items.map((item, i) => ({ title: titles[i], subdata: item.subdata }));
      const result = await api.importCommit(items, preview.connections);
      onDone(result.created.length, result.created[0].id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível importar.");
      setBusy(false);
    }
  }

  return (
    <Modal eyebrow="IMPORTAÇÃO" title="Defina os títulos" onClose={onClose}>
      <form onSubmit={submit} className="modal-form import-form">
        <p className="import-intro">
          <strong>{preview.filename}</strong> · {plural(preview.items.length, "Neurônio", "Neurônios")}
          {preview.connections.length > 0 && ` · ${plural(preview.connections.length, "Sinapse", "Sinapses")}`}. Digite manualmente o título de cada Neurônio para concluir.
        </p>
        <div className="import-items">
          {preview.items.map((item, i) => (
            <div key={i} className="import-item">
              <label htmlFor={`import-title-${i}`}>Título do Neurônio {preview.items.length > 1 ? i + 1 : ""} <em>(obrigatório)</em></label>
              <input id={`import-title-${i}`} value={titles[i]} onChange={(e) => setTitles((prev) => prev.map((t, j) => (j === i ? e.target.value : t)))} maxLength={200} autoFocus={i === 0} placeholder="Digite o título" />
              <small>
                {item.source_title && <>Título no arquivo (apenas referência): “{item.source_title}” · </>}
                {plural(item.subdata.length, "Sub-dado", "Sub-dados")}
                {item.subdata[0] && <> · {(item.subdata[0].heading || item.subdata[0].content).slice(0, 90)}</>}
              </small>
            </div>
          ))}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={!ready || busy}>Importar</button>
        </div>
      </form>
    </Modal>
  );
}
