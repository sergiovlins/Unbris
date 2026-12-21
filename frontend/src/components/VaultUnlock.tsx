import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import type { VaultStatus } from "../types";
import Icon from "./Icon";

interface Props {
  vault: VaultStatus | null;
  onVault: (status: VaultStatus) => void;
  onGoToSecurity: () => void;
  compact?: boolean;
}

const mmss = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * Abertura dos Neurônios Protegidos mediante a senha global (a mesma da exportação protegida).
 * Exibe o bloqueio temporário (10 min) após tentativas incorretas.
 * Durante o bloqueio, sugere redefinir a senha nas Configurações.
 */
export default function VaultUnlock({ vault, onVault, onGoToSecurity, compact = false }: Props) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockedFor, setLockedFor] = useState(vault?.locked_out ? vault.retry_after : 0);

  useEffect(() => setLockedFor(vault?.locked_out ? vault.retry_after : 0), [vault?.locked_out, vault?.retry_after]);
  useEffect(() => {
    if (lockedFor <= 0) return;
    const timer = window.setInterval(() => setLockedFor((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [lockedFor > 0]);

  if (vault && !vault.password_set) {
    return (
      <div className={`vault-card ${compact ? "compact" : ""}`}>
        <Icon name="lock" size={22} />
        <strong>Senha global não cadastrada</strong>
        <p>Os Neurônios Protegidos usam a mesma senha da exportação protegida. Cadastre-a para começar.</p>
        <button type="button" className="secondary-button" onClick={onGoToSecurity}>Ir para Configurações › Segurança</button>
      </div>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || busy || lockedFor > 0) return;
    setBusy(true);
    setError("");
    try {
      const status = await api.unlockVault(password);
      setPassword("");
      onVault(status);
    } catch (err) {
      const data = err instanceof ApiError ? err.data : {};
      if (data.locked_out) setLockedFor(Number(data.retry_after) || 600);
      setError(err instanceof Error ? err.message : "Não foi possível desbloquear.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`vault-card ${compact ? "compact" : ""}`} onSubmit={submit}>
      <Icon name="lock" size={22} />
      <strong>Neurônios Protegidos bloqueados</strong>
      <p>Digite a senha global do UNBRIS para abrir os Neurônios e as Sinapses protegidos.</p>
      <label className="sr-only" htmlFor={compact ? "vault-password-c" : "vault-password"}>Senha global</label>
      <input
        id={compact ? "vault-password-c" : "vault-password"}
        type="password"
        className="text-field"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Senha global"
        autoComplete="current-password"
        disabled={lockedFor > 0}
      />
      {lockedFor > 0 ? (
        <div className="vault-lockout" role="alert">
          <strong>Bloqueado por tentativas incorretas.</strong> Tente novamente em {mmss(lockedFor)}.
          <span>
            Esqueceu a senha?{" "}
            <button type="button" className="link-button" onClick={onGoToSecurity}>Redefinir senha nas Configurações</button>
          </span>
        </div>
      ) : (
        error && <p className="form-error" role="alert">{error}</p>
      )}
      <button type="submit" className="primary-button" disabled={!password || busy || lockedFor > 0}>
        <Icon name="lock" size={14} /> {busy ? "Verificando…" : "Desbloquear"}
      </button>
    </form>
  );
}
