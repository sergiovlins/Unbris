import { useState, type FormEvent } from "react";
import Icon from "../components/Icon";
import SynapseMotif from "../components/SynapseMotif";

export default function Welcome({ onContinue }: { onContinue: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canContinue = name.trim().length >= 2 && !busy;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canContinue) return;
    setBusy(true);
    setError("");
    try {
      await onContinue(name.trim());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="welcome-page">
      <div className="welcome-glow glow-one" />
      <div className="welcome-glow glow-two" />
      <div className="welcome-network" aria-hidden="true">
        <span className="network-node n1" /><span className="network-node n2" /><span className="network-node n3" /><span className="network-node n4" /><span className="network-node n5" />
        <i className="network-line motion-keep l1" /><i className="network-line motion-keep l2" /><i className="network-line motion-keep l3" /><i className="network-line motion-keep l4" />
      </div>
      {/* Sinapses animadas também na identidade da tela de boas-vindas */}
      <SynapseMotif size={260} className="welcome-motif motif-left" />
      <SynapseMotif size={220} className="welcome-motif motif-right" />
      <section className="welcome-card">
        <div className="welcome-brand">
          <img src="/assets/unbris-symbol.png" alt="U.N.B.R.I.S." />
          <div><strong>UNBRIS</strong><small>UNLIMITED NEURAL BRAIN REPOSITORY & INFORMATION SYSTEM</small></div>
        </div>
        <div className="welcome-copy">
          <span>SEU CONHECIMENTO. SUAS CONEXÕES.</span>
          <h1>Bem-vindo ao seu<br /><em>segundo cérebro.</em></h1>
          <p>Um espaço privado e independente para transformar informações dispersas em conhecimento conectado.</p>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="user-name">Como podemos chamar você?</label>
          <div className="name-field">
            <input id="user-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Digite seu nome" autoFocus autoComplete="name" maxLength={80} />
            <button type="submit" disabled={!canContinue} aria-label="Continuar"><Icon name="chevron" /></button>
          </div>
          {error ? <small className="form-error" role="alert">{error}</small> : <small>Seu nome ficará armazenado somente neste dispositivo.</small>}
        </form>
        <div className="welcome-footer"><span><i />100% local</span><span>Privado por princípio</span><span>Sem dependência de nuvem</span></div>
      </section>
    </main>
  );
}
