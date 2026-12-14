"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Brain,
  Database,
  Eye,
  Flame,
  KeyRound,
  Loader2,
  LogOut,
  Menu,
  Radar,
  RefreshCw,
  Search,
  Send,
  Shield,
  Wallet,
  X,
} from "lucide-react";
import type {
  DashboardStats,
  HealthStatus,
  ProjectDetail,
  ProjectListItem,
  UserProfile,
} from "@/types/airdrop";
import {
  api,
  formatUsd,
  getStoredApiKey,
  getStoredAuthToken,
  setStoredApiKey,
  setStoredAuthToken,
} from "@/lib/api";
import { AnalyzeForm } from "@/components/AnalyzeForm";
import { ArkhamRadar } from "@/components/ArkhamRadar";
import { AuthScreen } from "@/components/AuthScreen";
import { BrandLogo } from "@/components/BrandLogo";
import { ChangePasswordModal } from "@/components/ChangePasswordModal";
import { DevSpaceModal } from "@/components/DevSpaceModal";
import { DiscoverRadar } from "@/components/DiscoverRadar";
import { FomoRadar } from "@/components/FomoRadar";
import { NansenRadar } from "@/components/NansenRadar";
import { ProfileModal } from "@/components/ProfileModal";
import { ProjectCard } from "@/components/ProjectCard";
import { ProjectDetailPanel } from "@/components/ProjectDetailPanel";
import { TelegramSettingsModal } from "@/components/TelegramSettingsModal";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WalletCheckerModal } from "@/components/WalletCheckerModal";

const VERDICT_TABS = [
  { id: "ALL", label: "Todos" },
  { id: "PARTICIPATING", label: "Participando" },
  { id: "APPROVED", label: "Aprovados" },
  { id: "WATCHLIST", label: "Watchlist" },
  { id: "WAITLIST_REF", label: "Waitlist / Referral" },
  { id: "REJECTED", label: "Reprovados" },
] as const;

export default function DashboardPage() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authInitialized, setAuthInitialized] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [showDevSpace, setShowDevSpace] = useState(false);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectDetail | null>(null);

  const [activeView, setActiveView] = useState<
    "portfolio" | "discover" | "fomo" | "nansen" | "arkham"
  >("portfolio");
  const [verdictFilter, setVerdictFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<
    "priority" | "date_desc" | "date_asc" | "name_asc" | "name_desc" | "tvl_desc"
  >("priority");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRunningMonitor, setIsRunningMonitor] = useState(false);
  const [isSyncingDb, setIsSyncingDb] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [showTelegramModal, setShowTelegramModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [firstLoginPromptDismissed, setFirstLoginPromptDismissed] = useState(false);
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [banner, setBanner] = useState<{
    type: "error" | "success" | "info";
    text: string;
  } | null>(null);

  const handleLogout = useCallback(() => {
    setStoredAuthToken("");
    setCurrentUser(null);
    setSelectedProject(null);
    setShowDevSpace(false);
    setProjects([]);
    setStats(null);
  }, []);

  // Bootstrap authentication state on first mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const st = await api.authStatus();
        if (!active) return;
        setAuthInitialized(st.initialized);
        const token = getStoredAuthToken();
        if (st.initialized && token) {
          try {
            const me = await api.authMe();
            if (active) setCurrentUser(me);
          } catch {
            setStoredAuthToken("");
            if (active) setCurrentUser(null);
          }
        }
      } catch {
        // ignore network hiccup on initial check
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!currentUser) return;
    try {
      const apiVerdict =
        verdictFilter === "WAITLIST_REF" || verdictFilter === "PARTICIPATING"
          ? "ALL"
          : verdictFilter;
      const [h, s, list] = await Promise.all([
        api.health(),
        api.stats(),
        api.listProjects({
          verdict: apiVerdict,
          participating: verdictFilter === "PARTICIPATING" ? true : undefined,
          search: searchQuery,
        }),
      ]);
      setHealth(h);
      setStats(s);
      setProjects(
        verdictFilter === "WAITLIST_REF"
          ? list.filter((p) => p.has_waitlist || p.has_referral)
          : list
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "desconhecido";
      if (msg.includes("Sessão inválida") || msg.includes("Autenticação necessária")) {
        handleLogout();
        return;
      }
      setBanner({
        type: "error",
        text: `Erro de conexão com a API (${msg}).`,
      });
    }
  }, [currentUser, verdictFilter, searchQuery, handleLogout]);

  useEffect(() => {
    if (currentUser) {
      loadData();
    }
  }, [currentUser, loadData]);

  const handleAnalyze = async (payload: {
    url: string;
    docs_url?: string;
    force_refresh?: boolean;
  }) => {
    setIsAnalyzing(true);
    setBanner(null);
    try {
      const detail = await api.analyzeProject(payload);
      setSelectedProject(detail);
      setBanner({
        type: detail.fundamental_score >= 70 ? "success" : "info",
        text: `${detail.name}: ${detail.fundamental_score}/100 (${detail.verdict})`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        text: `Erro na análise: ${
          err instanceof Error ? err.message : "Falha inesperada"
        }`,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleReanalyzeSelected = async (url: string, docsUrl?: string | null) => {
    const detail = await api.analyzeProject({
      url,
      docs_url: docsUrl || undefined,
      force_refresh: true,
    });
    setSelectedProject(detail);
    await loadData();
  };

  const handleSaveReferral = async (payload: {
    user_referral_link?: string;
    waitlist_url?: string;
  }) => {
    if (!selectedProject) return;
    const updated = await api.updateReferral(selectedProject.id, payload);
    setSelectedProject(updated);
    setBanner({ type: "success", text: "Waitlist / Referral salvo com sucesso." });
    await loadData();
  };

  const handleSaveTracker = async (payload: {
    capital_invested_usd: number;
    gas_spent_usd: number;
    time_spent_hours: number;
    points_accumulated: string;
    reward_received_usd: number;
    investment_notes: string;
  }) => {
    if (!selectedProject) return;
    const updated = await api.updateTracker(selectedProject.id, payload);
    setSelectedProject(updated);
    setBanner({ type: "success", text: "Controle de capital, tempo e pontos salvo." });
    await loadData();
  };

  const handleSelectProject = async (id: number) => {
    try {
      const detail = await api.getProject(id);
      setSelectedProject(detail);
    } catch (err) {
      setBanner({
        type: "error",
        text: `Falha ao abrir projeto: ${
          err instanceof Error ? err.message : "erro"
        }`,
      });
    }
  };

  const handleToggleTask = async (taskId: number, completed: boolean) => {
    await api.toggleTask(taskId, completed);
    if (selectedProject) {
      const updated = await api.getProject(selectedProject.id);
      setSelectedProject(updated);
    }
    await loadData();
  };

  const handleToggleMonitor = async (enabled: boolean) => {
    if (!selectedProject) return;
    const updated = await api.updateMonitoring(selectedProject.id, enabled);
    setSelectedProject(updated);
    await loadData();
  };

  const handleToggleParticipating = async (id: number, participating: boolean) => {
    const updated = await api.updateParticipating(id, participating);
    if (selectedProject?.id === id) {
      setSelectedProject(updated);
    }
    setBanner({
      type: participating ? "success" : "info",
      text: participating
        ? `${updated.name} marcado como "Participando".`
        : `${updated.name} removido de "Participando".`,
    });
    await loadData();
  };

  const handleCheckUpdates = async () => {
    if (!selectedProject) return null;
    const result = await api.checkProjectUpdates(selectedProject.id);
    const updated = await api.getProject(selectedProject.id);
    setSelectedProject(updated);
    await loadData();
    return result;
  };

  const handleDeleteProject = async (id: number) => {
    await api.deleteProject(id);
    if (selectedProject?.id === id) {
      setSelectedProject(null);
    }
    setBanner({ type: "info", text: "Projeto removido da sua lista." });
    await loadData();
  };

  const sortedProjects = useMemo(() => {
    const list = [...projects];
    switch (sortBy) {
      case "date_desc":
        return list.sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      case "date_asc":
        return list.sort(
          (a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
      case "name_asc":
        return list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      case "name_desc":
        return list.sort((a, b) => b.name.localeCompare(a.name, "pt-BR"));
      case "tvl_desc":
        return list.sort((a, b) => (b.tvl_usd ?? -1) - (a.tvl_usd ?? -1));
      case "priority":
      default:
        return list.sort((a, b) => {
          if (b.fundamental_score !== a.fundamental_score) {
            return b.fundamental_score - a.fundamental_score;
          }
          return (b.tvl_usd ?? 0) - (a.tvl_usd ?? 0);
        });
    }
  }, [projects, sortBy]);

  const handleSyncDatabase = async () => {
    if (!currentUser) return;
    setIsSyncingDb(true);
    setBanner(null);
    try {
      const [me] = await Promise.all([
        api.authMe(),
        loadData(),
        selectedProject
          ? api.getProject(selectedProject.id).then(setSelectedProject).catch(() => {})
          : Promise.resolve(),
      ]);
      setCurrentUser(me);
      const nowTime = new Intl.DateTimeFormat("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date());
      setBanner({
        type: "success",
        text: `Banco de dados sincronizado às ${nowTime}.`,
      });
    } catch (err) {
      setBanner({
        type: "error",
        text: `Erro ao sincronizar banco: ${
          err instanceof Error ? err.message : "erro"
        }`,
      });
    } finally {
      setIsSyncingDb(false);
    }
  };

  const handleRunAllMonitors = async () => {
    setIsRunningMonitor(true);
    setBanner(null);
    try {
      const results = await api.runAllMonitors();
      const changedCount = results.filter((r) => r.changed).length;
      setBanner({
        type: changedCount > 0 ? "success" : "info",
        text: `${results.length} projeto(s) verificados · ${changedCount} atualização(ões).`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        text: `Erro no monitor: ${err instanceof Error ? err.message : "erro"}`,
      });
    } finally {
      setIsRunningMonitor(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-[100dvh] w-full items-center justify-center bg-canvas text-xs text-fg-muted">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Verificando sessão...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        initialized={authInitialized}
        onAuthenticated={(user) => {
          setAuthInitialized(true);
          setCurrentUser(user);
        }}
      />
    );
  }

  const isDeveloper = currentUser.role === "developer";

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden pb-12">
      {/* Floating Glass Navbar — 100% Mobile-First Responsive */}
      <div className="sticky top-0 z-40 w-full px-2.5 pt-2 sm:px-5 sm:pt-3 lg:px-8 xl:px-10">
        <header className="mx-auto flex w-full max-w-[1800px] items-center justify-between gap-2 rounded-2xl border border-border/90 bg-surface/90 px-3 py-2 shadow-lg shadow-black/[0.03] backdrop-blur-xl dark:shadow-black/30 sm:px-4 sm:py-2.5">
          <div className="min-w-0 flex-1">
            <BrandLogo
              size="sm"
              showSubtitle
              subtitle="Due Diligence Web3 · Smart Money · Anti-Sybil · Radars"
            />
          </div>

          {/* Desktop Action Bar (lg+) */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0">
            {isDeveloper && (
              <button
                onClick={() => setShowDevSpace(true)}
                title="Espaço do Desenvolvedor — Dashboard global e gestão de acessos"
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-brand/40 bg-brand/10 px-2.5 text-xs font-semibold text-brand transition hover:bg-brand/20"
              >
                <Shield className="h-3.5 w-3.5 shrink-0" />
                <span>Dev</span>
              </button>
            )}
            {health?.auth_required && isDeveloper && (
              <button
                onClick={() => {
                  setApiKeyInput(getStoredApiKey());
                  setShowApiKeyModal(true);
                }}
                title="Configurar chave de acesso da API (X-API-Key)"
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-2.5 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span>Chave</span>
              </button>
            )}

            <button
              onClick={handleSyncDatabase}
              disabled={isSyncingDb}
              title="Sincronizar dados com o banco de dados agora"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-2.5 text-xs font-medium text-fg-secondary transition hover:border-brand/40 hover:text-fg disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 text-brand ${
                  isSyncingDb ? "animate-spin" : ""
                }`}
              />
              <span>Sincronizar</span>
            </button>

            <button
              onClick={() => setShowWalletModal(true)}
              title="Verificar saúde Anti-Sybil da sua carteira EVM / Solana"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-2.5 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg"
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span>Carteira</span>
            </button>

            <button
              onClick={() => setShowTelegramModal(true)}
              title="Configurar alertas no seu Telegram"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-2.5 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>Telegram</span>
            </button>

            <button
              onClick={handleRunAllMonitors}
              disabled={isRunningMonitor}
              title="Verificar atualizações de roadmaps"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-2.5 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg disabled:opacity-50"
            >
              <Radar
                className={`h-3.5 w-3.5 shrink-0 ${
                  isRunningMonitor ? "animate-spin" : ""
                }`}
              />
              <span>Roadmaps</span>
            </button>

            <button
              onClick={() => setShowPasswordModal(true)}
              title="Atualizar minha senha"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-2.5 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Senha</span>
            </button>

            <ThemeToggle />

            <button
              onClick={() => setShowProfileModal(true)}
              title={`Meu Perfil (${currentUser.display_name})`}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-canvas/80 px-1.5 pr-2 text-xs font-medium text-fg transition hover:border-brand/40"
            >
              {currentUser.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={currentUser.avatar_url}
                  alt={currentUser.display_name}
                  className="h-5 w-5 rounded-full object-cover ring-1 ring-brand/40 shrink-0"
                />
              ) : (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand/15 text-[10px] font-bold text-brand shrink-0">
                  {(currentUser.display_name || currentUser.username)
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
              )}
              <span className="max-w-[90px] truncate">
                {currentUser.display_name.split(" ")[0]}
              </span>
            </button>

            <button
              onClick={handleLogout}
              title={`Sair (@${currentUser.username})`}
              className="inline-flex h-8 items-center gap-1 rounded-xl border border-border bg-canvas/80 px-2 text-xs text-fg-muted transition hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>

          {/* Compact Mobile Action Bar (< lg) — Never overflows 360px+ screens */}
          <div className="flex lg:hidden items-center gap-1.5 shrink-0">
            <button
              onClick={handleSyncDatabase}
              disabled={isSyncingDb}
              title="Sincronizar banco de dados"
              aria-label="Sincronizar banco de dados"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-canvas/80 text-brand transition hover:border-brand/40 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncingDb ? "animate-spin" : ""}`}
              />
            </button>

            <button
              onClick={() => setShowProfileModal(true)}
              title={`Meu Perfil (${currentUser.display_name})`}
              aria-label="Meu Perfil"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-canvas/80 transition hover:border-brand/40"
            >
              {currentUser.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={currentUser.avatar_url}
                  alt={currentUser.display_name}
                  className="h-5 w-5 rounded-full object-cover ring-1 ring-brand/40"
                />
              ) : (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand/15 text-[10px] font-bold text-brand">
                  {(currentUser.display_name || currentUser.username)
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
              )}
            </button>

            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              title="Abrir menu"
              aria-label="Abrir menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-canvas/80 text-fg transition hover:border-border-strong"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Mobile Dropdown Menu Drawer (< lg) */}
        {mobileMenuOpen && (
          <div className="mx-auto mt-2 w-full max-w-[1800px] rounded-2xl border border-border bg-surface/95 p-3 shadow-xl backdrop-blur-xl lg:hidden">
            <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-fg">
                  {currentUser.display_name}
                </p>
                <p className="font-mono-code text-[11px] text-fg-muted">
                  @{currentUser.username}
                </p>
              </div>
              <ThemeToggle />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {isDeveloper && (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowDevSpace(true);
                  }}
                  className="col-span-2 flex items-center justify-center gap-2 rounded-xl border border-brand/40 bg-brand/10 px-3 py-2.5 text-xs font-semibold text-brand"
                >
                  <Shield className="h-4 w-4" />
                  Espaço do Desenvolvedor
                </button>
              )}

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleSyncDatabase();
                }}
                disabled={isSyncingDb}
                className="flex items-center gap-2 rounded-xl border border-border bg-canvas px-3 py-2.5 text-xs font-medium text-fg"
              >
                <Database className="h-3.5 w-3.5 text-brand shrink-0" />
                Sincronizar BD
              </button>

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowWalletModal(true);
                }}
                className="flex items-center gap-2 rounded-xl border border-border bg-canvas px-3 py-2.5 text-xs font-medium text-fg"
              >
                <Wallet className="h-3.5 w-3.5 text-fg-secondary shrink-0" />
                Carteira
              </button>

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowTelegramModal(true);
                }}
                className="flex items-center gap-2 rounded-xl border border-border bg-canvas px-3 py-2.5 text-xs font-medium text-fg"
              >
                <Send className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                Telegram
              </button>

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleRunAllMonitors();
                }}
                disabled={isRunningMonitor}
                className="flex items-center gap-2 rounded-xl border border-border bg-canvas px-3 py-2.5 text-xs font-medium text-fg"
              >
                <Radar className="h-3.5 w-3.5 text-fg-secondary shrink-0" />
                Roadmaps
              </button>

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowPasswordModal(true);
                }}
                className="flex items-center gap-2 rounded-xl border border-border bg-canvas px-3 py-2.5 text-xs font-medium text-fg"
              >
                <KeyRound className="h-3.5 w-3.5 text-fg-secondary shrink-0" />
                Alterar Senha
              </button>

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleLogout();
                }}
                className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                Sair da Conta
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Content — Full Fluid Responsive Width */}
      <main className="mx-auto w-full max-w-[1800px] px-2.5 pt-4 sm:px-5 sm:pt-6 lg:px-8 xl:px-10">
        {/* Primary Navigation Dock — Smooth horizontal scroll on small phones */}
        <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="no-scrollbar flex w-full sm:w-auto items-center gap-1 overflow-x-auto rounded-2xl border border-border bg-surface/95 p-1.5 shadow-sm dark:shadow-black/20">
            <button
              onClick={() => setActiveView("portfolio")}
              className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                activeView === "portfolio"
                  ? "bg-btn text-btn-fg shadow-sm shadow-brand/25"
                  : "text-fg-secondary hover:bg-elevated hover:text-fg"
              }`}
            >
              Meus Projetos
            </button>
            <button
              onClick={() => setActiveView("discover")}
              className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                activeView === "discover"
                  ? "bg-btn text-btn-fg shadow-sm shadow-brand/25"
                  : "text-fg-secondary hover:bg-elevated hover:text-fg"
              }`}
            >
              Descobrir Alpha
            </button>
            <button
              onClick={() => setActiveView("fomo")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                activeView === "fomo"
                  ? "bg-btn text-btn-fg shadow-sm shadow-brand/25"
                  : "text-fg-secondary hover:bg-elevated hover:text-fg"
              }`}
            >
              <Flame
                className={`h-3.5 w-3.5 ${
                  activeView === "fomo" ? "text-btn-fg" : "text-orange-500"
                }`}
              />
              FOMO
            </button>
            <button
              onClick={() => setActiveView("nansen")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                activeView === "nansen"
                  ? "bg-btn text-btn-fg shadow-sm shadow-brand/25"
                  : "text-fg-secondary hover:bg-elevated hover:text-fg"
              }`}
            >
              <Brain
                className={`h-3.5 w-3.5 ${
                  activeView === "nansen" ? "text-btn-fg" : "text-brand"
                }`}
              />
              Nansen
            </button>
            <button
              onClick={() => setActiveView("arkham")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                activeView === "arkham"
                  ? "bg-btn text-btn-fg shadow-sm shadow-brand/25"
                  : "text-fg-secondary hover:bg-elevated hover:text-fg"
              }`}
            >
              <Eye
                className={`h-3.5 w-3.5 ${
                  activeView === "arkham" ? "text-btn-fg" : "text-violet-500"
                }`}
              />
              Arkham
            </button>
          </div>

          {health && (
            <div className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-border bg-surface/80 px-3 py-1.5 text-[11px] text-fg-secondary">
              <span className="h-2 w-2 rounded-full bg-brand animate-pulse" />
              <span>
                Motor{" "}
                <strong className="font-medium text-fg">
                  {health.gemini_configured ? "Gemini AI" : "Heurístico"}
                </strong>
              </span>
            </div>
          )}
        </section>

        {/* Bento KPI Strip (Portfolio Overview) */}
        {activeView === "portfolio" && (
          <section className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-2xl border border-border bg-surface/95 px-4 py-3 shadow-sm dark:shadow-black/15">
              <div className="text-[11px] font-medium text-fg-muted">Auditados</div>
              <div className="mt-1 font-mono-code text-xl font-bold text-fg">
                {stats?.total_projects ?? 0}
              </div>
            </div>
            <div className="rounded-2xl border border-brand/30 bg-surface/95 px-4 py-3 shadow-sm dark:shadow-black/15">
              <div className="text-[11px] font-medium text-fg-muted">Participando</div>
              <div className="mt-1 font-mono-code text-xl font-bold text-brand">
                {stats?.participating_projects ?? 0}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-surface/95 px-4 py-3 shadow-sm dark:shadow-black/15">
              <div className="text-[11px] font-medium text-fg-muted">Aprovados (≥70)</div>
              <div className="mt-1 font-mono-code text-xl font-bold text-emerald-600 dark:text-emerald-400">
                {stats?.approved_projects ?? 0}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-surface/95 px-4 py-3 shadow-sm dark:shadow-black/15">
              <div className="text-[11px] font-medium text-fg-muted">Capital · Tempo</div>
              <div className="mt-1 font-mono-code text-base sm:text-lg font-bold text-fg">
                {formatUsd(stats?.total_capital_usd ?? 0)}{" "}
                <span className="text-xs font-normal text-fg-muted">
                  · {(stats?.total_hours ?? 0).toFixed(1)}h
                </span>
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-2xl border border-border bg-surface/95 px-4 py-3 shadow-sm dark:shadow-black/15">
              <div className="text-[11px] font-medium text-fg-muted">Resultado Líquido</div>
              <div
                className={`mt-1 font-mono-code text-xl font-bold ${
                  (stats?.net_roi_usd ?? 0) > 0
                    ? "text-brand"
                    : (stats?.net_roi_usd ?? 0) < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-fg"
                }`}
              >
                {(stats?.net_roi_usd ?? 0) >= 0 ? "+" : "-"}$
                {Math.abs(stats?.net_roi_usd ?? 0).toFixed(0)}
              </div>
            </div>
          </section>
        )}

        {/* Banner */}
        {banner && (
          <div
            className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
              banner.type === "error"
                ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : banner.type === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-surface text-fg-secondary"
            }`}
          >
            <span>{banner.text}</span>
            <button
              onClick={() => setBanner(null)}
              className="text-fg-muted hover:text-fg shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeView === "discover" ? (
          <div className="mt-4">
            <DiscoverRadar
              onAnalyzeUrl={async (url) => {
                await handleAnalyze({ url, force_refresh: true });
                setActiveView("portfolio");
              }}
            />
          </div>
        ) : activeView === "fomo" ? (
          <div className="mt-4">
            <FomoRadar
              onAnalyzeUrl={async (url) => {
                await handleAnalyze({ url, force_refresh: true });
                setActiveView("portfolio");
              }}
            />
          </div>
        ) : activeView === "nansen" ? (
          <div className="mt-4">
            <NansenRadar
              onAnalyzeUrl={async (url) => {
                await handleAnalyze({ url, force_refresh: true });
                setActiveView("portfolio");
              }}
            />
          </div>
        ) : activeView === "arkham" ? (
          <div className="mt-4">
            <ArkhamRadar />
          </div>
        ) : (
          <>
            {/* Analyze Input */}
            <section className="mt-4">
              <AnalyzeForm onAnalyze={handleAnalyze} isLoading={isAnalyzing} />
            </section>

            {/* Filter Tabs (Horizontally Scrollable on Mobile) & Sort/Search */}
            <section className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                {VERDICT_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setVerdictFilter(tab.id)}
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      verdictFilter === tab.id
                        ? "border border-border bg-elevated text-fg"
                        : "text-fg-muted hover:text-fg"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex items-center">
                  <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-muted" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    aria-label="Ordenar projetos"
                    className="w-full sm:w-auto appearance-none rounded-lg border border-border bg-surface py-2 pl-8 pr-7 text-base sm:text-xs text-fg focus:border-border-strong focus:outline-none"
                  >
                    <option value="priority">Prioridade (Score)</option>
                    <option value="date_desc">Data (Mais recentes)</option>
                    <option value="date_asc">Data (Mais antigos)</option>
                    <option value="name_asc">Nome (A → Z)</option>
                    <option value="name_desc">Nome (Z → A)</option>
                    <option value="tvl_desc">Maior TVL</option>
                  </select>
                </div>

                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar projeto ou rede..."
                    className="w-full rounded-lg border border-border bg-surface py-2 pl-8 pr-3 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {/* Responsive Grid */}
            <section className="mt-4">
              {sortedProjects.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-10 text-center text-xs text-fg-muted">
                  Nenhum projeto encontrado. Cole a URL de um protocolo acima ou abra &ldquo;Descobrir Alpha&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {sortedProjects.map((proj) => (
                    <ProjectCard
                      key={proj.id}
                      project={proj}
                      onSelect={handleSelectProject}
                      onToggleParticipating={handleToggleParticipating}
                      onDelete={handleDeleteProject}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Full-Screen Project Detail View */}
      {selectedProject && (
        <ProjectDetailPanel
          project={selectedProject}
          onClose={() => setSelectedProject(null)}
          onReanalyze={handleReanalyzeSelected}
          onSaveReferral={handleSaveReferral}
          onSaveTracker={handleSaveTracker}
          onToggleTask={handleToggleTask}
          onToggleMonitor={handleToggleMonitor}
          onToggleParticipating={(participating) =>
            handleToggleParticipating(selectedProject.id, participating)
          }
          onCheckUpdates={handleCheckUpdates}
          onDelete={handleDeleteProject}
        />
      )}

      {/* Exclusive Developer Space Modal */}
      {showDevSpace && isDeveloper && (
        <DevSpaceModal
          onClose={() => setShowDevSpace(false)}
          onInspectProject={handleSelectProject}
        />
      )}

      {/* Profile & Photo Mini-Editor Modal */}
      {showProfileModal && (
        <ProfileModal
          user={currentUser}
          onClose={() => setShowProfileModal(false)}
          onUserUpdated={(updated) => setCurrentUser(updated)}
          onOpenPassword={() => setShowPasswordModal(true)}
          onOpenTelegram={() => setShowTelegramModal(true)}
        />
      )}

      {/* Change Password Modal (manual or optional first-login prompt) */}
      {(showPasswordModal ||
        (Boolean(currentUser.must_change_password) && !firstLoginPromptDismissed)) && (
        <ChangePasswordModal
          user={currentUser}
          isFirstLoginPrompt={
            !showPasswordModal && Boolean(currentUser.must_change_password)
          }
          onClose={() => {
            setShowPasswordModal(false);
            setFirstLoginPromptDismissed(true);
          }}
          onUserUpdated={(updated) => setCurrentUser(updated)}
        />
      )}

      {/* Per-User Telegram Bot Settings Modal */}
      {showTelegramModal && (
        <TelegramSettingsModal
          user={currentUser}
          serverTelegramReady={Boolean(health?.telegram_configured)}
          onClose={() => setShowTelegramModal(false)}
          onUserUpdated={(updated) => setCurrentUser(updated)}
        />
      )}

      {/* On-Demand Anti-Sybil Wallet Health Modal */}
      {showWalletModal && (
        <WalletCheckerModal onClose={() => setShowWalletModal(false)} />
      )}

      {/* Optional API Access Key Modal (when API_ACCESS_KEY is enabled on Vercel) */}
      {showApiKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-canvas p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-sm font-semibold text-fg">Chave de Acesso da API</h2>
              <button
                onClick={() => setShowApiKeyModal(false)}
                className="rounded-lg border border-border bg-surface p-1 text-fg-muted hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-fg-secondary">
              Cole a <code className="font-mono-code">API_ACCESS_KEY</code> configurada na Vercel para liberar análises, edições e exclusões neste navegador.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setStoredApiKey(apiKeyInput);
                setShowApiKeyModal(false);
                setBanner({ type: "success", text: "Chave de acesso salva neste navegador." });
                loadData();
              }}
              className="mt-3 flex gap-2"
            >
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Sua API_ACCESS_KEY"
                className="flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-base sm:text-xs text-fg focus:border-border-strong focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-btn px-4 py-2 text-xs font-medium text-btn-fg hover:opacity-90"
              >
                Salvar
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
