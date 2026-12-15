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
import type { InterfacePrefs, NotificationList, Page, Settings, Stats } from "./types";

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

  useEffect(() => {
    api
      .settings()
      .then((loaded) => {
        applyInterface(loaded.interface);
        setSettings(loaded);
      })
      .catch((err) => setBootError((err as Error).message));
  }, []);

  // Aplica na hora e salva no settings.json; em caso de erro, volta ao estado anterior.
  const changeInterface = (prefs: InterfacePrefs) => {
    if (!settings) return;
    const previous = settings.interface;
    applyInterface(prefs);
    setSettings({ ...settings, interface: prefs });
    api.saveSettings({ interface: prefs }).catch((err) => {
      applyInterface(previous);
      setSettings((current) => (current ? { ...current, interface: previous } : current));
      notify((err as Error).message || "Não foi possível salvar as preferências de interface.", "error");
    });
  };

  useEffect(() => {
    if (!settings?.user_name) return;
    api.stats().then(setStats).catch(() => undefined);
  }, [settings?.user_name, version]);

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
          onConfigureMilestones={() => openSettings("notifications")}
        />
        <div className="content-scroll">
          {/* Somente a página ativa é montada; as demais não consomem recursos. */}
          {page === "overview" && <Overview stats={stats} version={version} setPage={go} openNeuron={openNeuron} onCreate={() => setModalOpen(true)} />}
          {page === "library" && <Library version={version} openNeuron={openNeuron} onCreate={() => setModalOpen(true)} />}
          {page === "graph" && <BrainView version={version} openNeuron={openNeuron} appearance={`${settings.interface.theme}:${settings.interface.high_contrast}`} />}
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
              onMilestonesSaved={changed}
              onInterface={changeInterface}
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
