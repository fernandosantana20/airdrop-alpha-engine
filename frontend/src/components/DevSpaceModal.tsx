"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import type {
  AdminActivityLog,
  AdminOverview,
  AdminProjectItem,
  AdminUserSummary,
} from "@/types/airdrop";
import { api, formatRelativeDate, formatUsd } from "@/lib/api";

interface DevSpaceModalProps {
  onClose: () => void;
  onInspectProject: (projectId: number) => Promise<void>;
}

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  ANALYZE_PROJECT: {
    label: "Analisou Projeto",
    color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  FOMO_SEARCH: {
    label: "Busca Radar FOMO",
    color: "bg-orange-500/15 text-orange-700 dark:text-orange-400",
  },
  NANSEN_SEARCH: {
    label: "Busca Nansen",
    color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  ARKHAM_SEARCH: {
    label: "Busca Arkham",
    color: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  },
  ARKHAM_LOOKUP: {
    label: "Rastreio Arkham",
    color: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  },
  CHANGE_PASSWORD: {
    label: "Trocou Senha",
    color: "bg-elevated text-fg-secondary",
  },
  UPDATE_PROFILE: {
    label: "Atualizou Perfil",
    color: "bg-elevated text-fg-secondary",
  },
  DISCOVER_SEARCH: {
    label: "Busca Descobrir Alpha",
    color: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
  WALLET_CHECK: {
    label: "Checou Carteira",
    color: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  },
  TOGGLE_PARTICIPATING: {
    label: "Participação",
    color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  UPDATE_TELEGRAM: {
    label: "Configurou Telegram",
    color: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
  LOGIN: {
    label: "Login",
    color: "bg-elevated text-fg-secondary",
  },
};

export function DevSpaceModal({ onClose, onInspectProject }: DevSpaceModalProps) {
  const [tab, setTab] = useState<"dashboard" | "users" | "activity">("dashboard");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [projects, setProjects] = useState<AdminProjectItem[]>([]);
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [selectedUserFilter, setSelectedUserFilter] = useState<string>("ALL");
  const [verdictFilter, setVerdictFilter] = useState<string>("ALL");
  const [projectSearch, setProjectSearch] = useState<string>("");
  const [actionFilter, setActionFilter] = useState<string>("ALL");

  // Create user form
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{
    username: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Reset password inline
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const uid =
        selectedUserFilter === "ALL" || selectedUserFilter === "GUESTS"
          ? undefined
          : Number(selectedUserFilter);
      const scope = selectedUserFilter === "GUESTS" ? "guests" : "all";

      const [ov, pList, aList] = await Promise.all([
        api.adminOverview(),
        api.adminListProjects({ userId: uid, scope }),
        api.adminListActivity({
          user_id: uid,
          action: actionFilter,
          limit: 120,
        }),
      ]);
      setOverview(ov);
      setProjects(pList);
      setLogs(aList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao carregar Espaço Dev."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedUserFilter, actionFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const users: AdminUserSummary[] = overview?.users || [];

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (verdictFilter === "PARTICIPATING" && !p.is_participating) return false;
      if (
        verdictFilter !== "ALL" &&
        verdictFilter !== "PARTICIPATING" &&
        p.verdict !== verdictFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${p.name} ${p.category || ""} ${p.url} ${
          p.owner_display_name || ""
        } ${p.owner_username || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, verdictFilter, projectSearch]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const created = await api.adminCreateUser({
        username: newUsername.trim(),
        display_name: newDisplayName.trim() || newUsername.trim(),
        password: newPassword,
        role: "user",
        notes: newNotes.trim(),
      });
      setCreatedCreds({ username: created.username, password: newPassword });
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setNewNotes("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar usuário.");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (user: AdminUserSummary) => {
    try {
      await api.adminUpdateUser(user.id, { is_active: !user.is_active });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar usuário.");
    }
  };

  const handleResetPassword = async (userId: number) => {
    if (resetPassword.trim().length < 6) {
      setError("Nova senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    try {
      await api.adminUpdateUser(userId, { password: resetPassword.trim() });
      setResetUserId(null);
      setResetPassword("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao redefinir senha.");
    }
  };

  const handleDeleteUser = async (user: AdminUserSummary) => {
    try {
      await api.adminDeleteUser(user.id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir usuário.");
    }
  };

  const handleCopyCreds = () => {
    if (!createdCreds) return;
    const text = `Acesso Airdrop Alpha\nURL: ${window.location.origin}\nUsuário: ${createdCreds.username}\nSenha: ${createdCreds.password}`;
    navigator.clipboard.writeText(text);
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-fg">
                Espaço do Desenvolvedor
              </h2>
              <p className="text-[11px] text-fg-muted">
                Dashboard global de análises de todos os usuários, gestão de acessos e logs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={loadAll}
              disabled={loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg-secondary hover:border-border-strong hover:text-fg"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
            <button
              onClick={onClose}
              className="rounded-lg border border-border bg-canvas p-1.5 text-fg-muted hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-col gap-2 border-b border-border bg-surface/60 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              onClick={() => setTab("dashboard")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === "dashboard"
                  ? "bg-btn text-btn-fg"
                  : "text-fg-muted hover:bg-elevated hover:text-fg"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Dashboard Geral ({overview?.total_projects ?? projects.length})
            </button>
            <button
              onClick={() => setTab("users")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === "users"
                  ? "bg-btn text-btn-fg"
                  : "text-fg-muted hover:bg-elevated hover:text-fg"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Usuários ({users.length})
            </button>
            <button
              onClick={() => setTab("activity")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === "activity"
                  ? "bg-btn text-btn-fg"
                  : "text-fg-muted hover:bg-elevated hover:text-fg"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Pesquisas & Logs ({logs.length})
            </button>
          </div>

          {tab !== "users" && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedUserFilter}
                onChange={(e) => setSelectedUserFilter(e.target.value)}
                className="h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg focus:border-border-strong focus:outline-none"
              >
                <option value="ALL">Todos os usuários</option>
                <option value="GUESTS">Apenas convidados</option>
                {users.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.display_name} (@{u.username}){u.role === "developer" ? " [Dev]" : ""}
                  </option>
                ))}
              </select>

              {tab === "activity" && (
                <select
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  className="h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg focus:border-border-strong focus:outline-none"
                >
                  <option value="ALL">Todas ações</option>
                  <option value="ANALYZE_PROJECT">Análises de Projetos</option>
                  <option value="FOMO_SEARCH">Buscas Radar FOMO</option>
                  <option value="DISCOVER_SEARCH">Buscas Descobrir Alpha</option>
                  <option value="WALLET_CHECK">Checagens de Carteira</option>
                  <option value="TOGGLE_PARTICIPATING">Participação</option>
                  <option value="UPDATE_TELEGRAM">Telegram</option>
                  <option value="LOGIN">Logins</option>
                </select>
              )}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* TAB 1: GLOBAL DEVELOPER DASHBOARD */}
          {tab === "dashboard" && (
            <div className="space-y-5">
              {/* Global KPI Cards */}
              {overview && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-xl border border-border bg-surface p-3">
                    <div className="text-[11px] text-fg-muted">Usuários Ativos</div>
                    <div className="mt-1 font-mono-code text-lg font-bold text-fg">
                      {overview.active_users}/{overview.total_users}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3">
                    <div className="text-[11px] text-fg-muted">Total Analisados</div>
                    <div className="mt-1 font-mono-code text-lg font-bold text-fg">
                      {overview.total_projects}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3">
                    <div className="text-[11px] text-fg-muted">Aprovados (≥70)</div>
                    <div className="mt-1 font-mono-code text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {overview.approved_projects}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3">
                    <div className="text-[11px] text-fg-muted">Participando</div>
                    <div className="mt-1 font-mono-code text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {overview.participating_projects}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3">
                    <div className="text-[11px] text-fg-muted">Pesquisas / Ações</div>
                    <div className="mt-1 font-mono-code text-lg font-bold text-fg">
                      {overview.searches_count}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3">
                    <div className="text-[11px] text-fg-muted">Telegram Bot</div>
                    <div className="mt-1 font-mono-code text-lg font-bold text-sky-600 dark:text-sky-400">
                      {overview.telegram_connected_users}/{overview.total_users}
                    </div>
                  </div>
                </div>
              )}

              {/* Per-User Quick Breakdown Cards */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-fg-muted">
                  Resumo por Usuário (clique para filtrar)
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {users.map((u) => {
                    const isSelected = selectedUserFilter === String(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setSelectedUserFilter(isSelected ? "ALL" : String(u.id))
                        }
                        className={`rounded-xl border p-3 text-left transition ${
                          isSelected
                            ? "border-emerald-500/60 bg-emerald-500/10"
                            : "border-border bg-surface hover:border-border-strong"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {u.avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={u.avatar_url}
                                alt={u.display_name}
                                className="h-8 w-8 rounded-full border border-border object-cover shrink-0"
                              />
                            ) : (
                              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-canvas text-[11px] font-bold text-fg-secondary shrink-0">
                                {(u.display_name || u.username).slice(0, 2).toUpperCase()}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-semibold text-fg">
                                  {u.display_name}
                                </span>
                                <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-fg-secondary">
                                  {u.role === "developer" ? "Dev" : "Convidado"}
                                </span>
                              </div>
                              <p className="font-mono-code text-[11px] text-fg-muted">
                                @{u.username} · {formatRelativeDate(u.last_login_at)}
                              </p>
                            </div>
                          </div>
                          {u.telegram_connected && (
                            <span
                              title="Bot Telegram conectado"
                              className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400 shrink-0"
                            >
                              <Send className="h-2.5 w-2.5" />
                              Bot
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-border/60 pt-2 text-[11px]">
                          <div>
                            <div className="text-[10px] text-fg-muted">Projetos</div>
                            <div className="font-mono-code font-semibold text-fg">
                              {u.projects_count}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-fg-muted">Aprov.</div>
                            <div className="font-mono-code font-semibold text-emerald-600 dark:text-emerald-400">
                              {u.approved_count ?? 0}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-fg-muted">Partic.</div>
                            <div className="font-mono-code font-semibold text-fg">
                              {u.participating_count}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-fg-muted">Média</div>
                            <div className="font-mono-code font-semibold text-fg">
                              {u.avg_score ?? 0}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* All Projects Analysis Feed */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                    Análises de Projetos ({filteredProjects.length})
                  </h3>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:w-52">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
                      <input
                        type="text"
                        value={projectSearch}
                        onChange={(e) => setProjectSearch(e.target.value)}
                        placeholder="Filtrar projeto ou usuário..."
                        className="h-8 w-full rounded-lg border border-border bg-surface pl-8 pr-2.5 text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
                      />
                    </div>
                    <select
                      value={verdictFilter}
                      onChange={(e) => setVerdictFilter(e.target.value)}
                      className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-fg focus:border-border-strong focus:outline-none"
                    >
                      <option value="ALL">Todos status</option>
                      <option value="PARTICIPATING">Participando</option>
                      <option value="APPROVED">Aprovados</option>
                      <option value="WATCHLIST">Watchlist</option>
                      <option value="REJECTED">Reprovados</option>
                    </select>
                  </div>
                </div>

                {loading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Carregando análises...
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border py-12 text-center text-xs text-fg-muted">
                    Nenhuma análise encontrada para este filtro.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredProjects.map((p) => {
                      const scoreColor =
                        p.fundamental_score >= 70
                          ? "text-emerald-600 dark:text-emerald-400"
                          : p.fundamental_score >= 50
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-rose-600 dark:text-rose-400";
                      return (
                        <div
                          key={p.id}
                          className={`flex flex-col justify-between rounded-xl border bg-surface p-3.5 ${
                            p.is_participating
                              ? "border-emerald-500/45"
                              : "border-border"
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <h4 className="truncate text-sm font-semibold text-fg">
                                    {p.name}
                                  </h4>
                                  {p.is_participating && (
                                    <CheckCircle2
                                      className="h-3.5 w-3.5 text-emerald-500 shrink-0"
                                      aria-label="Participando"
                                    />
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-muted">
                                  <span className="rounded bg-elevated px-1.5 py-0.5 font-medium text-fg-secondary">
                                    @{p.owner_username || "sem-dono"}
                                  </span>
                                  <span>{p.category || "Web3"}</span>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <span
                                  className={`font-mono-code text-base font-bold ${scoreColor}`}
                                >
                                  {p.fundamental_score}
                                </span>
                                <span className="font-mono-code text-[10px] text-fg-muted">
                                  /100
                                </span>
                              </div>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-fg-muted">
                              <span>TVL: {formatUsd(p.tvl_usd)}</span>
                              <span>·</span>
                              <span>{p.verdict}</span>
                              <span>·</span>
                              <span>
                                {p.analysis_mode === "gemini" ? "IA" : "Heurístico"}
                              </span>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[11px]">
                            <span className="text-fg-muted">
                              {formatRelativeDate(p.created_at)}
                            </span>
                            <button
                              onClick={async () => {
                                await onInspectProject(p.id);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-btn px-2.5 py-1 text-[11px] font-medium text-btn-fg hover:opacity-90"
                            >
                              <Eye className="h-3 w-3" />
                              Abrir Análise
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: USERS MANAGEMENT */}
          {tab === "users" && (
            <div className="space-y-5">
              <div className="rounded-xl border border-border bg-surface p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-fg">
                  <UserPlus className="h-4 w-4 text-emerald-500" />
                  Criar Novo Acesso
                </div>
                <p className="mt-1 text-[11px] text-fg-muted">
                  O convidado terá um painel isolado, poderá conectar o próprio Telegram no bot e tudo que analisar/pesquisar aparecerá no seu Dashboard Geral.
                </p>

                <form
                  onSubmit={handleCreateUser}
                  className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Usuário (ex: atalaia)"
                    className="rounded-lg border border-border bg-canvas px-3 py-2 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="Nome (ex: Atalaia)"
                    className="rounded-lg border border-border bg-canvas px-3 py-2 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Senha inicial (mín. 6)"
                    className="rounded-lg border border-border bg-canvas px-3 py-2 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-btn px-4 py-2 text-xs font-semibold text-btn-fg transition hover:opacity-90 disabled:opacity-50"
                  >
                    {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Criar Acesso
                  </button>
                </form>

                {createdCreds && (
                  <div className="mt-3 flex flex-col gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-emerald-800 dark:text-emerald-300">
                      Acesso criado! Usuário:{" "}
                      <strong className="font-mono-code">{createdCreds.username}</strong> · Senha:{" "}
                      <strong className="font-mono-code">{createdCreds.password}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyCreds}
                      className="inline-flex items-center gap-1.5 self-start rounded-md border border-emerald-500/40 bg-canvas px-2.5 py-1 text-[11px] font-medium text-fg hover:border-emerald-500 sm:self-auto"
                    >
                      {copiedCreds ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          Copiado!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copiar convite
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                  Contas Cadastradas ({users.length})
                </h3>
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-fg">
                          {u.display_name}
                        </span>
                        <span className="font-mono-code text-xs text-fg-muted">
                          @{u.username}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            u.role === "developer"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                              : "bg-elevated text-fg-secondary"
                          }`}
                        >
                          {u.role === "developer" ? "Desenvolvedor" : "Convidado"}
                        </span>
                        {u.telegram_connected && (
                          <span className="inline-flex items-center gap-1 rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                            <Send className="h-2.5 w-2.5" />
                            Telegram ativo
                          </span>
                        )}
                        {!u.is_active && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-400">
                            Bloqueado
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-fg-muted">
                        <span>
                          Projetos: <strong className="text-fg">{u.projects_count}</strong>
                        </span>
                        <span>
                          Participando: <strong className="text-fg">{u.participating_count}</strong>
                        </span>
                        <span>
                          Atividades: <strong className="text-fg">{u.activity_count}</strong>
                        </span>
                        <span>
                          Último login: <strong className="text-fg">{formatRelativeDate(u.last_login_at)}</strong>
                        </span>
                      </div>
                    </div>

                    {u.role !== "developer" && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => {
                            setSelectedUserFilter(String(u.id));
                            setTab("dashboard");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-[11px] text-fg-secondary hover:border-border-strong hover:text-fg"
                        >
                          <Eye className="h-3 w-3" />
                          Ver análises
                        </button>

                        {resetUserId === u.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={resetPassword}
                              onChange={(e) => setResetPassword(e.target.value)}
                              placeholder="Nova senha"
                              className="w-28 rounded-lg border border-border bg-canvas px-2 py-1 text-xs text-fg"
                            />
                            <button
                              onClick={() => handleResetPassword(u.id)}
                              className="rounded-lg bg-btn px-2 py-1 text-[11px] font-medium text-btn-fg"
                            >
                              OK
                            </button>
                            <button
                              onClick={() => {
                                setResetUserId(null);
                                setResetPassword("");
                              }}
                              className="rounded-lg border border-border px-1.5 py-1 text-[11px] text-fg-muted"
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setResetUserId(u.id)}
                            title="Redefinir senha"
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2 py-1.5 text-[11px] text-fg-secondary hover:border-border-strong hover:text-fg"
                          >
                            <KeyRound className="h-3 w-3" />
                          </button>
                        )}

                        <button
                          onClick={() => handleToggleActive(u)}
                          title={u.is_active ? "Bloquear acesso" : "Reativar acesso"}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2 py-1.5 text-[11px] text-fg-secondary hover:border-border-strong hover:text-fg"
                        >
                          {u.is_active ? (
                            <UserX className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                          ) : (
                            <UserCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          )}
                        </button>

                        <button
                          onClick={() => handleDeleteUser(u)}
                          title="Excluir conta"
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2 py-1.5 text-[11px] text-fg-muted hover:border-rose-500/40 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: ACTIVITY & SEARCHES */}
          {tab === "activity" && (
            <div className="space-y-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando pesquisas e atividades...
                </div>
              ) : logs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-12 text-center text-xs text-fg-muted">
                  Nenhuma atividade registrada para este filtro.
                </div>
              ) : (
                logs.map((lg) => {
                  const meta = ACTION_LABELS[lg.action] || {
                    label: lg.action,
                    color: "bg-elevated text-fg-secondary",
                  };
                  return (
                    <div
                      key={lg.id}
                      className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-medium shrink-0 ${meta.color}`}>
                          {meta.label}
                        </span>
                        <span className="font-medium text-fg shrink-0">
                          {lg.display_name}{" "}
                          <span className="font-mono-code text-[11px] text-fg-muted">
                            (@{lg.username})
                          </span>
                        </span>
                        {lg.target && (
                          <span className="truncate font-mono-code text-[11px] text-fg-secondary">
                            {lg.target}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-fg-muted shrink-0">
                        {formatRelativeDate(lg.created_at)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
