import type {
  AdminActivityLog,
  AdminOverview,
  AdminProjectItem,
  AdminUserSummary,
  AirdropTask,
  ArkhamLookupResult,
  ArkhamRadarResponse,
  AuthStatus,
  AuthTokenResponse,
  DashboardStats,
  DiscoverProjectItem,
  FomoTokenItem,
  HealthStatus,
  MonitorCheckResult,
  NansenRadarResponse,
  ProjectDetail,
  ProjectListItem,
  UserProfile,
  WalletCheckResult,
} from "@/types/airdrop";

function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "http://localhost:8000";
    }
    return "";
  }
  return "";
}

const API_KEY_STORAGE = "airdrop-alpha-api-key";
const AUTH_TOKEN_STORAGE = "airdrop-alpha-auth-token";

export function getStoredAuthToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(AUTH_TOKEN_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setStoredAuthToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const cleaned = token.trim();
    if (cleaned) localStorage.setItem(AUTH_TOKEN_STORAGE, cleaned);
    else localStorage.removeItem(AUTH_TOKEN_STORAGE);
  } catch {
    // ignore storage errors
  }
}

export function getStoredApiKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(API_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setStoredApiKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    const cleaned = key.trim();
    if (cleaned) localStorage.setItem(API_KEY_STORAGE, cleaned);
    else localStorage.removeItem(API_KEY_STORAGE);
  } catch {
    // ignore storage errors
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const apiKey = getStoredApiKey();
  const authToken = getStoredAuthToken();
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail || JSON.stringify(body);
    } catch {
      detail = await res.text();
    }
    throw new Error(detail || `Request failed (${res.status})`);
  }

  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<HealthStatus>("/api/health"),

  stats: () => request<DashboardStats>("/api/stats"),

  listProjects: (params?: {
    verdict?: string;
    participating?: boolean;
    search?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.verdict && params.verdict !== "ALL") {
      qs.set("verdict", params.verdict);
    }
    if (params?.participating) {
      qs.set("participating", "true");
    }
    if (params?.search?.trim()) {
      qs.set("search", params.search.trim());
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ProjectListItem[]>(`/api/projects${suffix}`);
  },

  getProject: (id: number) => request<ProjectDetail>(`/api/projects/${id}`),

  analyzeProject: (payload: {
    url: string;
    docs_url?: string;
    force_refresh?: boolean;
  }) =>
    request<ProjectDetail>("/api/projects/analyze", {
      method: "POST",
      body: JSON.stringify({
        url: payload.url,
        docs_url: payload.docs_url || null,
        force_refresh: Boolean(payload.force_refresh),
      }),
    }),

  deleteProject: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/projects/${id}`, {
      method: "DELETE",
    }),

  toggleTask: (taskId: number, completed: boolean) =>
    request<AirdropTask>(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ completed }),
    }),

  updateParticipating: (projectId: number, is_participating: boolean) =>
    request<ProjectDetail>(`/api/projects/${projectId}/participating`, {
      method: "PATCH",
      body: JSON.stringify({ is_participating }),
    }),

  updateMonitoring: (
    projectId: number,
    monitoring_enabled: boolean,
    monitored_url?: string
  ) =>
    request<ProjectDetail>(`/api/projects/${projectId}/monitoring`, {
      method: "PATCH",
      body: JSON.stringify({
        monitoring_enabled,
        monitored_url: monitored_url || null,
      }),
    }),

  updateReferral: (
    projectId: number,
    payload: { user_referral_link?: string; waitlist_url?: string }
  ) =>
    request<ProjectDetail>(`/api/projects/${projectId}/referral`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  updateTracker: (
    projectId: number,
    payload: {
      capital_invested_usd: number;
      gas_spent_usd: number;
      time_spent_hours: number;
      points_accumulated: string;
      reward_received_usd: number;
      investment_notes: string;
    }
  ) =>
    request<ProjectDetail>(`/api/projects/${projectId}/tracker`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  discover: (params?: {
    chain?: string;
    search?: string;
    sort?: string;
    min_tvl?: number;
    max_tvl?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.chain && params.chain !== "ALL") qs.set("chain", params.chain);
    if (params?.search?.trim()) qs.set("search", params.search.trim());
    if (params?.sort) qs.set("sort", params.sort);
    if (params?.min_tvl !== undefined) qs.set("min_tvl", String(params.min_tvl));
    if (params?.max_tvl !== undefined) qs.set("max_tvl", String(params.max_tvl));
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<DiscoverProjectItem[]>(`/api/discover${suffix}`);
  },

  fomoRadar: (params?: {
    radar_mode?: string;
    chain?: string;
    search?: string;
    min_liquidity?: number;
    sort?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.radar_mode && params.radar_mode !== "all") {
      qs.set("radar_mode", params.radar_mode);
    }
    if (params?.chain && params.chain !== "all") {
      qs.set("chain", params.chain);
    }
    if (params?.search?.trim()) {
      qs.set("search", params.search.trim());
    }
    if (params?.min_liquidity !== undefined) {
      qs.set("min_liquidity", String(params.min_liquidity));
    }
    if (params?.sort) {
      qs.set("sort", params.sort);
    }
    if (params?.limit !== undefined) {
      qs.set("limit", String(params.limit));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<FomoTokenItem[]>(`/api/fomo/radar${suffix}`);
  },

  checkProjectUpdates: (projectId: number) =>
    request<MonitorCheckResult>(`/api/projects/${projectId}/check-updates`, {
      method: "POST",
    }),

  runAllMonitors: () =>
    request<MonitorCheckResult[]>("/api/monitor/run-all", {
      method: "POST",
    }),

  testTelegram: () =>
    request<{ sent: boolean; reason: string }>("/api/notifications/test", {
      method: "POST",
    }),

  checkWallet: (address: string) =>
    request<WalletCheckResult>("/api/wallet/check", {
      method: "POST",
      body: JSON.stringify({ address }),
    }),

  // --- Auth & Session ---
  authStatus: () => request<AuthStatus>("/api/auth/status"),

  authSetup: (payload: {
    username: string;
    display_name: string;
    password: string;
  }) =>
    request<AuthTokenResponse>("/api/auth/setup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  authLogin: (payload: { username: string; password: string }) =>
    request<AuthTokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  authMe: () => request<UserProfile>("/api/auth/me"),

  changePassword: (payload: {
    current_password: string;
    new_password: string;
  }) =>
    request<UserProfile>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  dismissPasswordPrompt: () =>
    request<UserProfile>("/api/auth/dismiss-password-prompt", {
      method: "POST",
    }),

  nansenRadar: (params?: {
    chain?: string;
    search?: string;
    sort?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.chain && params.chain !== "all") qs.set("chain", params.chain);
    if (params?.search?.trim()) qs.set("search", params.search.trim());
    if (params?.sort) qs.set("sort", params.sort);
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<NansenRadarResponse>(`/api/radar/nansen${suffix}`);
  },

  arkhamRadar: (params?: { category?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== "all") {
      qs.set("category", params.category);
    }
    if (params?.search?.trim()) qs.set("search", params.search.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ArkhamRadarResponse>(`/api/radar/arkham${suffix}`);
  },

  arkhamLookup: (address: string) =>
    request<ArkhamLookupResult>("/api/radar/arkham/lookup", {
      method: "POST",
      body: JSON.stringify({ address }),
    }),

  updateProfile: (payload: { display_name?: string; avatar_url?: string }) =>
    request<UserProfile>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  updateTelegram: (telegram_chat_id: string | null) =>
    request<UserProfile>("/api/auth/telegram", {
      method: "PATCH",
      body: JSON.stringify({ telegram_chat_id }),
    }),

  // --- Exclusive Developer Space ---
  adminOverview: () => request<AdminOverview>("/api/admin/overview"),

  adminListUsers: () => request<AdminUserSummary[]>("/api/admin/users"),

  adminCreateUser: (payload: {
    username: string;
    display_name: string;
    password: string;
    role?: "user" | "developer";
    notes?: string;
  }) =>
    request<AdminUserSummary>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adminUpdateUser: (
    userId: number,
    payload: {
      display_name?: string;
      password?: string;
      is_active?: boolean;
      notes?: string;
    }
  ) =>
    request<AdminUserSummary>(`/api/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  adminDeleteUser: (userId: number) =>
    request<{ deleted: boolean; id: number }>(`/api/admin/users/${userId}`, {
      method: "DELETE",
    }),

  adminListActivity: (params?: {
    user_id?: number;
    action?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.user_id !== undefined) qs.set("user_id", String(params.user_id));
    if (params?.action && params.action !== "ALL") qs.set("action", params.action);
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<AdminActivityLog[]>(`/api/admin/activity${suffix}`);
  },

  adminListProjects: (params?: { userId?: number; scope?: "all" | "guests" }) => {
    const qs = new URLSearchParams();
    if (params?.userId !== undefined) qs.set("user_id", String(params.userId));
    if (params?.scope) qs.set("scope", params.scope);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<AdminProjectItem[]>(`/api/admin/projects${suffix}`);
  },
};

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined) return "N/A";
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "Nunca";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
