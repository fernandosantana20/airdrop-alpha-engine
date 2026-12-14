"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type { FomoTokenItem } from "@/types/airdrop";
import { api, formatUsd } from "@/lib/api";

interface FomoRadarProps {
  onAnalyzeUrl: (url: string) => Promise<void>;
}

const RADAR_MODES = [
  { id: "off_radar", label: "Fora do Radar" },
  { id: "all", label: "Todos" },
  { id: "pumping", label: "Em Alta (24h)" },
  { id: "buy_pressure", label: "Pressão Compradora" },
] as const;

const CHAINS = [
  { id: "all", label: "Todas redes" },
  { id: "solana", label: "Solana" },
  { id: "base", label: "Base" },
  { id: "ethereum", label: "Ethereum" },
  { id: "arbitrum", label: "Arbitrum" },
  { id: "bsc", label: "BSC" },
  { id: "sui", label: "Sui" },
  { id: "ton", label: "TON" },
] as const;

const SORTS = [
  { id: "fomo_score", label: "Maior FOMO Score" },
  { id: "change_24h", label: "Maior Alta 24h" },
  { id: "change_1h", label: "Acelerando 1h" },
  { id: "volume_24h", label: "Maior Volume 24h" },
  { id: "buy_pressure", label: "Pressão Compradora" },
  { id: "newest", label: "Mais Recentes" },
] as const;

function formatPrice(price: number | null): string {
  if (price === null || price === undefined) return "N/A";
  if (price >= 1000) return `$${price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (price >= 1) return `$${price.toFixed(3)}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  if (price >= 0.0001) return `$${price.toFixed(6)}`;
  return `$${price.toExponential(2)}`;
}

function formatPct(val: number): string {
  const sign = val > 0 ? "+" : "";
  if (Math.abs(val) >= 1000) return `${sign}${val.toFixed(0)}%`;
  return `${sign}${val.toFixed(1)}%`;
}

function formatAge(hours: number | null): string {
  if (hours === null || hours === undefined) return "";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)}d`;
}

export function FomoRadar({ onAnalyzeUrl }: FomoRadarProps) {
  const [items, setItems] = useState<FomoTokenItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [radarMode, setRadarMode] = useState<string>("off_radar");
  const [chain, setChain] = useState<string>("all");
  const [sort, setSort] = useState<string>("fomo_score");
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [auditingUrl, setAuditingUrl] = useState<string | null>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.fomoRadar({
        radar_mode: activeSearch ? "all" : radarMode,
        chain,
        sort,
        search: activeSearch || undefined,
        min_liquidity: activeSearch ? 0 : 10_000,
        limit: 32,
      });
      setItems(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao consultar Radar FOMO."
      );
    } finally {
      setLoading(false);
    }
  }, [radarMode, chain, sort, activeSearch]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const handleCopyAddress = (addr: string) => {
    navigator.clipboard.writeText(addr);
    setCopiedAddr(addr);
    setTimeout(() => setCopiedAddr(null), 1500);
  };

  const handleAudit = async (url: string) => {
    setAuditingUrl(url);
    try {
      await onAnalyzeUrl(url);
    } finally {
      setAuditingUrl(null);
    }
  };

  return (
    <section className="space-y-4">
      {/* Header strip */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-orange-500 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-fg">
                Radar FOMO — Criptos Fora do Radar em Alta
              </h2>
              <p className="text-[11px] text-fg-muted">
                Fluxo em tempo real (GeckoTerminal + DexScreener) com pressão compradora, FDV e alertas Anti-Rug.
              </p>
            </div>
          </div>

          <button
            onClick={loadFeed}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 self-start rounded-lg border border-border bg-canvas px-3 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>

        {/* Search + Filter controls */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Mode pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {RADAR_MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  setActiveSearch("");
                  setSearchInput("");
                  setRadarMode(m.id);
                }}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  !activeSearch && radarMode === m.id
                    ? "bg-btn text-btn-fg"
                    : "text-fg-muted hover:bg-elevated hover:text-fg"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Search, Chain & Sort */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <form onSubmit={handleSearchSubmit} className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!e.target.value.trim() && activeSearch) {
                    setActiveSearch("");
                  }
                }}
                placeholder="Buscar token, ticker ou contrato..."
                className="h-8 w-full rounded-lg border border-border bg-canvas pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
              />
            </form>

            <div className="flex items-center gap-2">
              <select
                value={chain}
                onChange={(e) => setChain(e.target.value)}
                aria-label="Filtrar rede"
                className="h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg focus:border-border-strong focus:outline-none"
              >
                {CHAINS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>

              <div className="relative flex items-center">
                <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-muted" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  aria-label="Ordenar tokens"
                  className="h-8 rounded-lg border border-border bg-canvas pl-8 pr-2.5 text-xs text-fg focus:border-border-strong focus:outline-none"
                >
                  {SORTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface py-16 text-xs text-fg-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          Escaneando tokens fora do radar em tempo real...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface py-14 text-center">
          <p className="text-sm font-medium text-fg">
            Nenhum token encontrado com esse filtro.
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            Tente mudar a rede para &quot;Todas redes&quot; ou buscar por ticker/endereço de contrato.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {items.map((token) => {
            const chg24Pos = token.price_change_24h >= 0;
            const chg1Pos = token.price_change_1h >= 0;
            const scoreColor =
              token.fomo_score >= 72
                ? "text-emerald-600 dark:text-emerald-400"
                : token.fomo_score >= 52
                ? "text-amber-600 dark:text-amber-400"
                : "text-fg-secondary";

            const tierBadge =
              token.radar_tier === "FORA_DO_RADAR"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : token.radar_tier === "EM_ASCENSAO"
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                : "bg-elevated text-fg-muted";

            const riskBadge =
              token.risk_level === "BAIXO"
                ? "text-emerald-600 dark:text-emerald-400"
                : token.risk_level === "MEDIO"
                ? "text-amber-600 dark:text-amber-400"
                : "text-rose-600 dark:text-rose-400";

            return (
              <div
                key={token.id}
                className="flex flex-col justify-between rounded-xl border border-border bg-surface p-4 shadow-sm transition hover:border-border-strong dark:shadow-none"
              >
                <div>
                  {/* Top row: Token identity + FOMO Score */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {token.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={token.image_url}
                          alt={token.symbol}
                          className="h-8 w-8 rounded-full border border-border object-cover shrink-0 bg-canvas"
                        />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-canvas text-[11px] font-bold text-fg-secondary shrink-0">
                          {token.symbol.slice(0, 3).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="truncate text-sm font-semibold text-fg">
                            {token.symbol}
                          </h3>
                          <span className="rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] text-fg-secondary shrink-0">
                            {token.chain_label}
                          </span>
                          {token.age_hours !== null && (
                            <span className="text-[10px] text-fg-muted shrink-0">
                              {formatAge(token.age_hours)}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[11px] text-fg-muted">
                          {token.name}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="flex items-center justify-end gap-1">
                        <Flame className="h-3 w-3 text-orange-500" />
                        <span className={`font-mono-code text-base font-bold ${scoreColor}`}>
                          {token.fomo_score}
                        </span>
                      </div>
                      <span className="text-[10px] text-fg-muted">FOMO</span>
                    </div>
                  </div>

                  {/* Price & 1h / 24h changes */}
                  <div className="mt-3 flex items-baseline justify-between gap-2">
                    <span className="font-mono-code text-sm font-semibold text-fg">
                      {formatPrice(token.price_usd)}
                    </span>
                    <div className="flex items-center gap-2 font-mono-code text-xs font-medium">
                      <span
                        title="Variação 1h"
                        className={
                          chg1Pos
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        1h {formatPct(token.price_change_1h)}
                      </span>
                      <span
                        title="Variação 24h"
                        className={`rounded px-1.5 py-0.5 ${
                          chg24Pos
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        24h {formatPct(token.price_change_24h)}
                      </span>
                    </div>
                  </div>

                  {/* Badges: Radar tier + Risk */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${tierBadge}`}>
                      {token.radar_label}
                    </span>
                    <span
                      title={token.risk_flags.join(" · ") || "Sem alertas críticos"}
                      className={`inline-flex items-center gap-1 rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] font-medium ${riskBadge}`}
                    >
                      {token.risk_level === "BAIXO" ? (
                        <ShieldCheck className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      Risco {token.risk_level.toLowerCase()}
                    </span>
                    {token.signals.slice(0, 1).map((sig) => (
                      <span
                        key={sig}
                        className="inline-flex items-center gap-1 rounded bg-elevated px-1.5 py-0.5 text-[10px] text-fg-secondary"
                      >
                        <TrendingUp className="h-2.5 w-2.5" />
                        {sig}
                      </span>
                    ))}
                  </div>

                  {/* Key metrics: FDV, Liquidity, Volume 24h */}
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-border bg-canvas/60 px-2.5 py-2 text-[11px]">
                    <div>
                      <div className="text-[10px] text-fg-muted">FDV</div>
                      <div className="font-mono-code font-medium text-fg">
                        {formatUsd(token.fdv_usd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-fg-muted">Liquidez</div>
                      <div className="font-mono-code font-medium text-fg">
                        {formatUsd(token.liquidity_usd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-fg-muted">Vol 24h</div>
                      <div className="font-mono-code font-medium text-fg">
                        {formatUsd(token.volume_24h_usd)}
                      </div>
                    </div>
                  </div>

                  {/* Buy Pressure bar */}
                  <div className="mt-2.5">
                    <div className="flex items-center justify-between text-[10px] text-fg-muted">
                      <span>
                        Pressão compradora{" "}
                        <strong className="font-mono-code text-fg">
                          {token.buy_pressure_pct.toFixed(0)}%
                        </strong>
                      </span>
                      <span className="font-mono-code">
                        {token.buys_24h}C / {token.sells_24h}V
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-rose-500/25">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{
                          width: `${Math.max(4, Math.min(96, token.buy_pressure_pct))}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Risk flags (if any) */}
                  {token.risk_flags.length > 0 && (
                    <p className="mt-2 truncate text-[10px] text-amber-700 dark:text-amber-400">
                      ⚠ {token.risk_flags[0]}
                    </p>
                  )}
                </div>

                {/* Footer actions */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                  <div className="flex items-center gap-2 text-fg-muted">
                    <button
                      onClick={() => handleCopyAddress(token.token_address)}
                      title={`Copiar contrato: ${token.token_address}`}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition hover:bg-elevated hover:text-fg"
                    >
                      {copiedAddr === token.token_address ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span className="font-mono-code">
                            {token.token_address.slice(0, 4)}…{token.token_address.slice(-4)}
                          </span>
                        </>
                      )}
                    </button>
                    {token.twitter_url && (
                      <a
                        href={token.twitter_url}
                        target="_blank"
                        rel="noreferrer"
                        title="X (Twitter)"
                        className="font-semibold text-[11px] transition hover:text-fg"
                      >
                        𝕏
                      </a>
                    )}
                    {token.telegram_url && (
                      <a
                        href={token.telegram_url}
                        target="_blank"
                        rel="noreferrer"
                        title="Telegram"
                        className="transition hover:text-fg"
                      >
                        <Send className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {token.website_url && (
                      <button
                        onClick={() => handleAudit(token.website_url!)}
                        disabled={auditingUrl === token.website_url}
                        title="Rodar Due Diligence completa no site deste projeto"
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-1 text-[11px] font-medium text-fg-secondary transition hover:border-border-strong hover:text-fg disabled:opacity-50"
                      >
                        {auditingUrl === token.website_url ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        Auditar
                      </button>
                    )}
                    <a
                      href={token.dex_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-btn px-2 py-1 text-[11px] font-medium text-btn-fg transition hover:opacity-90"
                    >
                      Gráfico
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
