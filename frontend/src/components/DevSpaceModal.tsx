"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Check,
  Copy,
  Eye,
  FolderSearch,
  KeyRound,
  Loader2,
  RefreshCw,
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
  LOGIN: {
    label: "Login",
    color: "bg-elevated text-fg-secondary",
  },
};

export function DevSpaceModal({ onClose, onInspectProject }: DevSpaceModalProps) {
  const [tab, setTab] = useState<"users" | "projects" | "activity">("users");
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [projects, setProjects] = useState<AdminProjectItem[]>([]);
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [selectedUserId, setSelectedUserId] = useState<string>("ALL");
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
      const uid = selectedUserId === "ALL" ? undefined : Number(selectedUserId);
      const [uList, pList, aList] = await Promise.all([
        api.adminListUsers(),
        api.adminListProjects(uid),
        api.adminListActivity({
          user_id: uid,
          action: actionFilter,
          limit: 100,
        }),
      ]);
      setUsers(uList);
      setProjects(pList);
      setLogs(aList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao carregar Espaço Dev."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedUserId, actionFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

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

  const nonDevUsers = users.filter((u) => u.role !== "developer");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-2xl">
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
                Gestão de acessos, isolamento de contas e monitoramento de análises/pesquisas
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

        {/* Tabs + User Filter */}
        <div className="flex flex-col gap-2 border-b border-border bg-surface/60 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-1 overflow-x-auto">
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
              onClick={() => setTab("projects")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === "projects"
                  ? "bg-btn text-btn-fg"
                  : "text-fg-muted hover:bg-elevated hover:text-fg"
              }`}
            >
              <FolderSearch className="h-3.5 w-3.5" />
              Projetos dos Usuários ({projects.length})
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
            <div className="flex items-center gap-2">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg focus:border-border-strong focus:outline-none"
              >
                <option value="ALL">Todos os convidados</option>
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

          {tab === "users" && (
            <div className="space-y-5">
              {/* Create Friend / User Form */}
              <div className="rounded-xl border border-border bg-surface p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-fg">
                  <UserPlus className="h-4 w-4 text-emerald-500" />
                  Criar Novo Acesso (ex.: para seu amigo)
                </div>
                <p className="mt-1 text-[11px] text-fg-muted">
                  O usuário criado terá um painel totalmente isolado (não vê seus projetos nem o botão Dev), mas tudo que ele analisar ou pesquisar aparecerá aqui para você.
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
                    placeholder="Usuário (ex: joao)"
                    className="rounded-lg border border-border bg-canvas px-3 py-2 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="Nome (ex: João Silva)"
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

              {/* Users List */}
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
                            setSelectedUserId(String(u.id));
                            setTab("projects");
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

                {nonDevUsers.length === 0 && (
                  <p className="text-xs text-fg-muted">
                    Nenhum convidado criado ainda. Use o formulário acima para gerar o acesso do seu amigo.
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === "projects" && (
            <div className="space-y-3">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando projetos dos usuários...
                </div>
              ) : projects.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-12 text-center text-xs text-fg-muted">
                  Nenhum projeto analisado por convidados ainda.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {projects.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col justify-between rounded-xl border border-border bg-surface p-3.5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="truncate text-sm font-semibold text-fg">
                                {p.name}
                              </h4>
                              {p.is_participating && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                                  Participando
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-fg-muted">
                              Por{" "}
                              <strong className="text-fg">
                                {p.owner_display_name || "Usuário"}
                              </strong>{" "}
                              (@{p.owner_username || "?"}) · {formatRelativeDate(p.created_at)}
                            </p>
                          </div>
                          <span className="font-mono-code text-sm font-bold text-fg shrink-0">
                            {p.fundamental_score}/100
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-fg-muted">
                          <span>{p.category || "Web3"}</span>
                          <span>TVL: {formatUsd(p.tvl_usd)}</span>
                          <span>{p.verdict}</span>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate text-[11px] text-fg-muted hover:text-fg max-w-[200px]"
                        >
                          {p.url}
                        </a>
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
                  ))}
                </div>
              )}
            </div>
          )}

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
