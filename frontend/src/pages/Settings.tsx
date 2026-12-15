import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import ExportControls from "../components/ExportControls";
import Icon from "../components/Icon";
import { Modal } from "../components/Modals";
import { formatBytes, plural } from "../format";
import { effectiveZoom } from "../interface";
import type { ImportItemPayload, ImportPreview, InterfacePrefs, Milestones, Settings as SettingsType, Stats } from "../types";
import { useDebounced } from "../useDebounced";

export type SettingsTab = "general" | "interface" | "security" | "notifications" | "portability";

interface Props {
  settings: SettingsType;
  stats: Stats | null;
  tab: SettingsTab;
  setTab: (tab: SettingsTab) => void;
  onSettings: (settings: SettingsType) => void;
  onImported: (count: number, firstId: number) => void;
  onMilestonesSaved: () => void;
  onInterface: (prefs: InterfacePrefs) => void;
  notify: (text: string, kind?: "ok" | "error") => void;
}

const TABS: [SettingsTab, string][] = [
  ["general", "Geral"],
  ["interface", "Interface"],
  ["security", "Segurança"],
  ["notifications", "Notificações"],
  ["portability", "Importar e exportar"],
];

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export default function Settings(props: Props) {
  const { tab, setTab } = props;
  return (
    <section className="settings-layout">
      <div className="settings-nav panel" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "general" && <General {...props} />}
      {tab === "interface" && <InterfaceTab {...props} />}
      {tab === "security" && <Security {...props} />}
      {tab === "notifications" && <NotificationsTab {...props} />}
      {tab === "portability" && <Portability {...props} />}
    </section>
  );
}

function General({ settings, stats, onSettings, notify }: Props) {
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
      notify(errorText(err, "Não foi possível salvar."), "error");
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

/* ------------------------------------------------------------------ Interface */

const SCALES: { value: InterfacePrefs["scale"]; label: string }[] = [
  { value: 100, label: "Padrão" },
  { value: 115, label: "Grande" },
  { value: 130, label: "Muito grande" },
];

/** Chave seletora do protótipo (.switch), com semântica de acessibilidade (role="switch"). */
function Switch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? "on" : ""}`} onClick={onToggle}>
      <i />
    </button>
  );
}

/** Aba Interface — tema, tamanho da interface e modo de acessibilidade. Alterações valem na hora. */
function InterfaceTab({ settings, onInterface }: Props) {
  const prefs = settings.interface;
  const set = (changes: Partial<InterfacePrefs>) => onInterface({ ...prefs, ...changes });
  return (
    <div className="settings-content panel">
      <span>INTERFACE</span><h2>Aparência e acessibilidade</h2>
      <p>Ajuste o tema, o tamanho e o contraste da interface. As alterações são aplicadas imediatamente e salvas neste dispositivo.</p>
      <div className="setting-row">
        <div><strong id="pref-theme">Modo claro</strong><small>Interface com fundos claros, mantendo a identidade visual do UNBRIS.</small></div>
        <Switch on={prefs.theme === "light"} onToggle={() => set({ theme: prefs.theme === "light" ? "dark" : "light" })} label="Modo claro" />
      </div>
      <div className="setting-row stacked">
        <div><strong id="pref-scale">Tamanho da interface</strong><small>Aumenta o texto e todos os elementos da tela, complementando a adaptação a diferentes telas.</small></div>
        <div className="scale-switch" role="radiogroup" aria-labelledby="pref-scale">
          {SCALES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={prefs.scale === option.value}
              className={prefs.scale === option.value ? "on" : ""}
              onClick={() => set({ scale: option.value })}
            >
              <i aria-hidden="true" />{option.label} <small>{option.value}%</small>
            </button>
          ))}
        </div>
        {effectiveZoom(prefs.scale) < prefs.scale / 100 - 0.001 && (
          <small className="scale-note">Nesta largura de tela o tamanho foi limitado a {Math.round(effectiveZoom(prefs.scale) * 100)}% para manter todo o conteúdo visível.</small>
        )}
      </div>
      <div className="setting-row">
        <div><strong id="pref-contrast">Modo de acessibilidade</strong><small>Aumenta o contraste das cores de texto (mínimo de 7:1) nos temas claro e escuro.</small></div>
        <Switch on={prefs.high_contrast} onToggle={() => set({ high_contrast: !prefs.high_contrast })} label="Modo de acessibilidade" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Segurança */

const POLICY_RULES = [
  "Pelo menos 12 caracteres",
  "Pelo menos um sinal (ex.: @ ! # $ % & *)",
  "Sem números em sequência (ex.: 123, 4567, 987)",
];

function usePasswordProblems(password: string) {
  const term = useDebounced(password, 250);
  const [problems, setProblems] = useState<string[] | null>(null);
  useEffect(() => {
    if (!term) return setProblems(null);
    let alive = true;
    api.passwordProblems(term).then((res) => alive && setProblems(res.problems)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [term]);
  return term === password ? problems : null;
}

function PolicyChecklist({ password, problems }: { password: string; problems: string[] | null }) {
  const failing = (rule: string) => {
    if (!problems) return null;
    if (rule.startsWith("Pelo menos 12")) return problems.some((p) => p.includes("caracteres"));
    if (rule.startsWith("Pelo menos um sinal")) return problems.some((p) => p.includes("sinal"));
    return problems.some((p) => p.includes("sequência"));
  };
  return (
    <ul className="policy-list" aria-live="polite">
      {POLICY_RULES.map((rule) => {
        const fail = password ? failing(rule) : null;
        return (
          <li key={rule} className={fail === null ? "" : fail ? "fail" : "ok"}>
            <Icon name={fail === false ? "check" : "x"} size={12} /> {rule}
          </li>
        );
      })}
    </ul>
  );
}

function Security({ settings, onSettings, notify }: Props) {
  const isSet = settings.export_password_set;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const problems = usePasswordProblems(next);
  const matches = next.length > 0 && next === confirm;
  const valid = problems !== null && problems.length === 0 && matches && (!isSet || current.length > 0);

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError("");
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      onSettings(await api.setExportPassword(next, isSet ? current : undefined));
      reset();
      notify(isSet ? "Senha de exportação alterada." : "Senha de exportação cadastrada.");
    } catch (err) {
      setError(errorText(err, "Não foi possível salvar a senha."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!current || busy) return;
    setBusy(true);
    setError("");
    try {
      onSettings(await api.removeExportPassword(current));
      reset();
      setRemoving(false);
      notify("Senha de exportação removida.");
    } catch (err) {
      setError(errorText(err, "Não foi possível remover a senha."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-content panel">
      <span>SEGURANÇA</span><h2>Senha de exportação</h2>
      <p>Usada para criptografar arquivos exportados (AES-256-GCM). A senha não é guardada: o UNBRIS armazena apenas um verificador protegido (scrypt) nas configurações locais.</p>
      <div className={`security-status ${isSet ? "on" : ""}`}>
        <Icon name="lock" size={16} />
        <div>
          <strong>{isSet ? "Senha cadastrada" : "Nenhuma senha cadastrada"}</strong>
          <small>{isSet ? "Exportações podem ser protegidas em Importar e exportar ou na página de cada Neurônio." : "Cadastre uma senha para poder exportar arquivos protegidos."}</small>
        </div>
      </div>
      {removing ? (
        <form onSubmit={remove} className="security-form">
          <label>Senha atual<input type="password" className="text-field" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <p className="muted-text security-warning">Arquivos já exportados continuam exigindo a senha usada na exportação.</p>
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={() => { setRemoving(false); reset(); }}>Cancelar</button>
            <button type="submit" className="danger-button" disabled={!current || busy}><Icon name="trash" size={14} /> Remover senha</button>
          </div>
        </form>
      ) : (
        <form onSubmit={save} className="security-form">
          {isSet && <label>Senha atual<input type="password" className="text-field" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></label>}
          <label>{isSet ? "Nova senha" : "Senha"}<input type="password" className="text-field" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" maxLength={256} /></label>
          <PolicyChecklist password={next} problems={problems} />
          <label>Confirmar senha<input type="password" className="text-field" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" maxLength={256} /></label>
          {confirm && !matches && <p className="form-error">As senhas não coincidem.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <p className="muted-text security-warning">Atenção: não existe recuperação de senha. Sem ela, arquivos protegidos não podem ser abertos.</p>
          <div className="modal-actions">
            {isSet && <button type="button" className="danger-link" onClick={() => { reset(); setRemoving(true); }}>Remover senha</button>}
            <button type="submit" className="primary-button" disabled={!valid || busy}>{busy ? "Salvando…" : isSet ? "Alterar senha" : "Cadastrar senha"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Notificações */

function MilestoneEditor({ label, values, onChange }: { label: string; values: number[]; onChange: (values: number[]) => void }) {
  const [draft, setDraft] = useState("");
  const value = Number(draft);
  const valid = Number.isInteger(value) && value >= 1 && value <= 10_000_000 && !values.includes(value);
  return (
    <div className="setting-row stacked">
      <div><strong>{label}</strong><small>Você será avisado quando o total criado alcançar cada valor.</small></div>
      <div className="milestone-chips">
        {values.length === 0 && <span className="muted-text">Nenhum marco definido.</span>}
        {values.map((v) => (
          <span key={v} className="chip">
            {v.toLocaleString("pt-BR")}
            <button onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remover marco ${v}`}><Icon name="x" size={11} /></button>
          </span>
        ))}
      </div>
      <form className="milestone-add" onSubmit={(e) => { e.preventDefault(); if (valid) { onChange([...values, value].sort((a, b) => a - b)); setDraft(""); } }}>
        <input type="number" min={1} max={10000000} step={1} className="text-field" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ex.: quantidade" aria-label={`Novo marco: ${label}`} />
        <button type="submit" className="secondary-button" disabled={!valid || values.length >= 20}><Icon name="plus" size={13} /> Adicionar</button>
      </form>
    </div>
  );
}

function NotificationsTab({ settings, onSettings, onMilestonesSaved, notify }: Props) {
  const [draft, setDraft] = useState<Milestones>(settings.milestones);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(settings.milestones), [settings.milestones]);
  const changed = JSON.stringify(draft) !== JSON.stringify(settings.milestones);

  async function save() {
    setBusy(true);
    try {
      onSettings(await api.saveMilestones(draft));
      onMilestonesSaved();
      notify("Marcos salvos.");
    } catch (err) {
      notify(errorText(err, "Não foi possível salvar os marcos."), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-content panel">
      <span>NOTIFICAÇÕES</span><h2>Marcos da sua estrutura</h2>
      <p>Defina quantidades de Neurônios e de Sinapses criados. Ao alcançar cada marco, um alerta aparece no sino de notificações. Nenhum marco vem pré-definido.</p>
      <MilestoneEditor label="Neurônios criados" values={draft.neurons} onChange={(neurons) => setDraft({ ...draft, neurons })} />
      <MilestoneEditor label="Sinapses criadas" values={draft.connections} onChange={(connections) => setDraft({ ...draft, connections })} />
      <p className="muted-text security-warning">Marcos que já foram alcançados geram o alerta assim que forem salvos. Cada marco notifica uma única vez.</p>
      <button className="primary-button save-button" onClick={save} disabled={!changed || busy}>Salvar marcos</button>
    </div>
  );
}

/* ------------------------------------------------------------------ Importar e exportar */

type LoadedPreview = ImportPreview & { filename: string };

function Portability({ settings, stats, onImported, notify, setTab }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<LoadedPreview | null>(null);
  const [locked, setLocked] = useState<{ filename: string; content: string } | null>(null);
  const [error, setError] = useState("");
  const empty = stats?.neurons === 0;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Arquivo grande demais (limite de 10 MB).");
      const content = await file.text();
      const result = await api.importPreview(file.name, content);
      if ("encrypted" in result) setLocked({ filename: file.name, content });
      else setPreview({ ...result, filename: file.name });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível ler o arquivo.");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  return (
    <div className="settings-content panel">
      <span>PORTABILIDADE</span><h2>Importar e exportar</h2><p>Transfira seus Neurônios manualmente entre dispositivos. Formatos: .json, .md, .txt e arquivos protegidos .unbris.</p>
      <div className="setting-row stacked">
        <div><strong>Exportar todos os Neurônios</strong><small>JSON é completo e reimportável; Markdown é ideal para leitura. Ambos podem ser protegidos com senha.</small></div>
        <ExportControls passwordSet={settings.export_password_set} disabled={empty} onGoToSecurity={() => setTab("security")} notify={notify} />
      </div>
      <div className="setting-row">
        <div><strong>Importar conteúdo</strong><small>Ex.: resumos gerados externamente. Você definirá o título de cada Neurônio antes de salvar.</small></div>
        <button className="primary-button" onClick={() => fileInput.current?.click()}><Icon name="upload" size={15} /> Escolher arquivo</button>
        <input ref={fileInput} type="file" accept=".json,.md,.markdown,.txt,.unbris" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {locked && (
        <UnlockDialog
          file={locked}
          onClose={() => setLocked(null)}
          onUnlocked={(result) => {
            setLocked(null);
            setPreview({ ...result, filename: locked.filename });
          }}
        />
      )}
      {preview && (
        <ImportTitlesModal
          preview={preview}
          onClose={() => setPreview(null)}
          onDone={(created, merged, firstId) => {
            setPreview(null);
            const parts = [];
            if (created) parts.push(plural(created, "Neurônio importado", "Neurônios importados"));
            if (merged) parts.push(`${plural(merged, "Neurônio existente recebeu", "Neurônios existentes receberam")} novos Sub-dados`);
            notify(`${parts.join(" · ")}.`);
            onImported(created + merged, firstId);
          }}
        />
      )}
    </div>
  );
}

/** O arquivo protegido só é lido após a validação da senha. */
function UnlockDialog({ file, onClose, onUnlocked }: { file: { filename: string; content: string }; onClose: () => void; onUnlocked: (preview: ImportPreview) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.importPreview(file.filename, file.content, password);
      if ("encrypted" in result) throw new Error("Informe a senha do arquivo protegido.");
      onUnlocked(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível abrir o arquivo.");
      setBusy(false);
    }
  }

  return (
    <Modal eyebrow="ARQUIVO PROTEGIDO" title="Informe a senha do arquivo" onClose={onClose}>
      <form onSubmit={submit} className="modal-form">
        <p className="import-intro"><strong>{file.filename}</strong> está criptografado. Digite a senha usada na exportação.</p>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha do arquivo" autoFocus autoComplete="off" aria-label="Senha do arquivo" />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={!password || busy}>{busy ? "Verificando…" : "Abrir arquivo"}</button>
        </div>
      </form>
    </Modal>
  );
}

interface ItemState {
  title: string;
  existing: { id: number; title: string } | null;
  merge: boolean;
}

/** Verifica, enquanto o usuário digita, se o título de um item já existe. */
function ImportItemRow({ index, total, item, state, onChange }: {
  index: number;
  total: number;
  item: ImportPreview["items"][number];
  state: ItemState;
  onChange: (state: ItemState) => void;
}) {
  const term = useDebounced(state.title.trim(), 300);
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    if (!term) {
      if (latest.current.existing) onChange({ ...latest.current, existing: null, merge: false });
      return;
    }
    const ctrl = new AbortController();
    api
      .lookupTitle(term, ctrl.signal)
      .then((res) => {
        const existing = res.exists && res.id ? { id: res.id, title: res.title ?? term } : null;
        onChange({ ...latest.current, existing, merge: existing ? latest.current.merge : false });
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [term]);
  const hasContent = item.subdata.length > 0;

  return (
    <div className={`import-item ${state.existing && !state.merge ? "has-conflict" : ""}`}>
      <label htmlFor={`import-title-${index}`}>Título do Neurônio {total > 1 ? index + 1 : ""} <em>(obrigatório)</em></label>
      <input id={`import-title-${index}`} value={state.title} onChange={(e) => onChange({ ...state, title: e.target.value })} maxLength={200} autoFocus={index === 0} placeholder="Digite o título" disabled={state.merge} />
      <small>
        {item.source_title && <>Título no arquivo (apenas referência): “{item.source_title}” · </>}
        {plural(item.subdata.length, "Sub-dado", "Sub-dados")}
        {item.subdata[0] && <> · {(item.subdata[0].heading || item.subdata[0].content).slice(0, 90)}</>}
      </small>
      {state.existing && (
        <div className="duplicate-notice compact">
          <p><strong>Já existe um Neurônio chamado “{state.existing.title}”.</strong> {state.merge ? "O conteúdo será adicionado a ele como Sub-dados." : "Escolha outro título ou adicione o conteúdo a ele."}</p>
          <label className="check-row">
            <input type="checkbox" checked={state.merge} disabled={!hasContent} onChange={(e) => onChange({ ...state, merge: e.target.checked })} />
            <span>Adicionar como Sub-dados de “{state.existing.title}”{hasContent ? "" : " (sem conteúdo para adicionar)"}</span>
          </label>
        </div>
      )}
    </div>
  );
}

/** Importação: etapa obrigatória de título manual antes da gravação. Nenhum título é preenchido automaticamente. */
function ImportTitlesModal({ preview, onClose, onDone }: { preview: LoadedPreview; onClose: () => void; onDone: (created: number, merged: number, firstId: number) => void }) {
  const [states, setStates] = useState<ItemState[]>(() => preview.items.map(() => ({ title: "", existing: null, merge: false })));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = states.every((s) => (s.merge && s.existing) || (s.title.trim() && !s.existing));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const items: ImportItemPayload[] = preview.items.map((item, i) => {
        const s = states[i];
        if (s.merge && s.existing) return { target_id: s.existing.id, subdata: item.subdata };
        return { title: s.title, subdata: item.subdata, ...(item.color ? { color: item.color } : {}) };
      });
      const result = await api.importCommit(items, preview.connections);
      const first = result.created[0]?.id ?? result.merged[0]?.id;
      onDone(result.created.length, result.merged.length, first);
    } catch (err) {
      setError(errorText(err, "Não foi possível importar."));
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
            <ImportItemRow
              key={i}
              index={i}
              total={preview.items.length}
              item={item}
              state={states[i]}
              onChange={(next) => setStates((prev) => prev.map((s, j) => (j === i ? next : s)))}
            />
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
