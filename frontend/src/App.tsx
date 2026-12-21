import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import Header from "./components/Header";
import { CreateNeuronModal } from "./components/Modals";
import Sidebar from "./components/Sidebar";
import Toasts, { type ToastMessage } from "./components/Toast";
import BrainView from "./pages/BrainView";
import History from "./pages/History";
import Library from "./pages/Library";
import NeuronDetail from "./pages/NeuronDetail";
import Overview from "./pages/Overview";
import SearchPage from "./pages/SearchPage";
import SettingsPage, { type SettingsTab } from "./pages/Settings";
import Welcome from "./pages/Welcome";
import { applyInterface } from "./interface";
import type { InterfacePrefs, NotificationList, Page, Settings, Stats, VaultStatus } from "./types";

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [bootError, setBootError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [page, setPage] = useState<Page>("overview");
  const [neuronId, setNeuronId] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [version, setVersion] = useState(0); // incrementado após cada alteração de dados
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastId = useRef(0);
  const [detailNonce, setDetailNonce] = useState(0); // força recarregar o Neurônio aberto após mudanças externas
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [notifications, setNotifications] = useState<NotificationList | null>(null);
  const lastNotification = useRef<number | null>(null);

  const notify = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, text, kind }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  const changed = useCallback(() => setVersion((v) => v + 1), []);

  // Estado dos Neurônios Protegidos (desbloqueio, bloqueio por tentativas, expiração da sessão)
  const [vault, setVault] = useState<VaultStatus | null>(null);
  const refreshVault = useCallback(() => {
    api.vault().then(setVault).catch(() => undefined);
  }, []);
  const onVault = useCallback(
    (status: VaultStatus) => {
      setVault(status);
      changed(); // grafo, listas e detalhe refletem o novo estado
    },
    [changed],
  );

  useEffect(() => {
    api
      .settings()
      .then((loaded) => {
        applyInterface(loaded.interface);
        setSettings(loaded);
      })
      .catch((err) => setBootError((err as Error).message));
  }, []);

  // Aplica na hora e salva no settings.json; em caso de erro, volta ao último estado salvo.
  // A gravação espera 300 ms sem mudanças (ex.: arrastar o controle de tamanho) para não gravar a cada passo.
  const savedInterface = useRef<InterfacePrefs | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const changeInterface = (prefs: InterfacePrefs) => {
    if (!settings) return;
    if (savedInterface.current === null) savedInterface.current = settings.interface;
    applyInterface(prefs);
    setSettings({ ...settings, interface: prefs });
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      api
        .saveSettings({ interface: prefs })
        .then((saved) => {
          savedInterface.current = saved.interface;
        })
        .catch((err) => {
          const previous = savedInterface.current ?? prefs;
          applyInterface(previous);
          setSettings((current) => (current ? { ...current, interface: previous } : current));
          notify((err as Error).message || "Não foi possível salvar as preferências de interface.", "error");
        });
    }, 300);
  };

  useEffect(() => {
    if (!settings?.user_name) return;
    api.stats().then(setStats).catch(() => undefined);
  }, [settings?.user_name, version]);

  useEffect(() => {
    if (settings?.user_name) refreshVault();
  }, [settings?.user_name, settings?.export_password_set, version, refreshVault]);

  // A sessão desbloqueada expira no servidor após 15 min sem uso; reflete isso na interface.
  useEffect(() => {
    if (!vault?.unlocked) return;
    const timer = window.setTimeout(refreshVault, (vault.seconds_left + 1) * 1000);
    return () => window.clearTimeout(timer);
  }, [vault, refreshVault]);

  // Após cada alteração de dados, verifica se algum marco foi alcançado.
  useEffect(() => {
    if (!settings?.user_name) return;
    api
      .notifications()
      .then((list) => {
        const newest = list.items[0];
        if (lastNotification.current !== null && newest && newest.id > lastNotification.current) {
          list.items.filter((n) => n.id > (lastNotification.current ?? 0) && !n.read).reverse().forEach((n) => notify(n.message));
        }
        lastNotification.current = newest ? newest.id : 0;
        setNotifications(list);
      })
      .catch(() => undefined);
  }, [settings?.user_name, version, notify]);

  const readNotifications = (id?: number) => {
    api.readNotifications(id).then(setNotifications).catch(() => undefined);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPage("search");
      }
      if (event.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (next: Page) => {
    setPage(next);
    window.scrollTo(0, 0);
  };
  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    go("settings");
  };
  const openNeuron = (id: number) => {
    setNeuronId(id);
    go("neuron");
  };

  if (bootError) {
    return <main className="boot-screen"><img src="/assets/unbris-symbol.png" alt="" /><h1>Servidor local indisponível</h1><p>{bootError}</p><p>Inicie o back-end com <code>python run.py</code> na pasta backend.</p></main>;
  }
  if (!settings) return <main className="boot-screen"><img src="/assets/unbris-symbol.png" alt="" /><p>Carregando…</p></main>;
  if (!settings.user_name) {
    return <Welcome onContinue={async (name) => setSettings(await api.saveSettings({ user_name: name }))} />;
  }

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={go} open={menuOpen} setOpen={setMenuOpen} userName={settings.user_name} stats={stats} />
      <main className="main-content">
        <Header
          page={page}
          onMenu={() => setMenuOpen(true)}
          onCreate={() => setModalOpen(true)}
          userName={settings.user_name}
          notifications={notifications}
          onReadNotifications={readNotifications}
        />
        <div className="content-scroll">
          {/* Somente a página ativa é montada; as demais não consomem recursos. */}
          {page === "overview" && <Overview stats={stats} version={version} setPage={go} openNeuron={openNeuron} onCreate={() => setModalOpen(true)} />}
          {page === "library" && <Library version={version} openNeuron={openNeuron} onCreate={() => setModalOpen(true)} />}
          {page === "graph" && <BrainView version={version} openNeuron={openNeuron} onChanged={changed} notify={notify} vault={vault} onVault={onVault} onGoToSecurity={() => openSettings("security")} appearance={`${settings.interface.theme}:${settings.interface.high_contrast}:${settings.interface.effects?.[settings.interface.theme] ?? "normal"}`} />}
          {page === "search" && <SearchPage query={query} setQuery={setQuery} openNeuron={openNeuron} stats={stats} />}
          {page === "history" && <History version={version} />}
          {page === "settings" && (
            <SettingsPage
              settings={settings}
              stats={stats}
              tab={settingsTab}
              setTab={setSettingsTab}
              onSettings={setSettings}
              notify={notify}
              onInterface={changeInterface}
              vault={vault}
              onVaultReset={(status) => {
                setVault(status);
                changed();
              }}
              onImported={(count, firstId) => { changed(); if (count === 1) openNeuron(firstId); else go("library"); }}
            />
          )}
          {page === "neuron" && neuronId !== null && (
            <NeuronDetail
              key={`${neuronId}:${detailNonce}`}
              neuronId={neuronId}
              onBack={() => go("library")}
              openNeuron={openNeuron}
              onChanged={changed}
              notify={notify}
              passwordSet={settings.export_password_set}
              onGoToSecurity={() => openSettings("security")}
              vault={vault}
              onVault={onVault}
              onDeleted={(title) => {
                notify(`Neurônio “${title}” excluído.`);
                changed();
                go("library");
              }}
            />
          )}
        </div>
      </main>
      {modalOpen && (
        <CreateNeuronModal
          onClose={() => setModalOpen(false)}
          onCreated={(neuron) => {
            setModalOpen(false);
            notify(`Neurônio “${neuron.title}” criado.`);
            changed();
            openNeuron(neuron.id);
          }}
          onMerged={(neuronId, title) => {
            setModalOpen(false);
            notify(`Conteúdo adicionado como Sub-dado de “${title}”.`);
            changed();
            setDetailNonce((n) => n + 1);
            openNeuron(neuronId);
          }}
        />
      )}
      <Toasts items={toasts} />
    </div>
  );
}
