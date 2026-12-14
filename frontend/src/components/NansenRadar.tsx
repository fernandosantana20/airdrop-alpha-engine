"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpDown,
  Brain,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type { ChainFlowItem, NansenTokenItem } from "@/types/airdrop";
import { api, formatUsd } from "@/lib/api";

interface NansenRadarProps {
  onAnalyzeUrl: (url: string) => Promise<void>;
}

const CHAINS = [
  { id: "all", label: "Todas redes" },
  { id: "solana", label: "Solana" },
  { id: "ethereum", label: "Ethereum" },
  { id: "base", label: "Base" },
  { id: "arbitrum", label: "Arbitrum" },
  { id: "bsc", label: "BSC" },
  { id: "sui", label: "Sui" },
] as const;

const SORTS = [
  { id: "smart_score", label: "Maior Smart Money Score" },
  { id: "avg_tx", label: "Maior Ticket Médio (Baleias)" },
  { id: "net_inflow", label: "Maior Fluxo Comprador (USD)" },
  { id: "liquidity", label: "Maior Liquidez" },
  { id: "volume_24h", label: "Maior Volume 24h" },
] as const;

function formatPrice(price: number | null): string {
  if (price === null || price === undefined) return "N/A";
  if (price >= 1000) return `$${price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (price >= 1) return `$${price.toFixed(3)}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  if (price >= 0.0001) return `$${price.toFixed(6)}`;
  return `$${price.toExponential(2)}`;
}

export function NansenRadar({ onAnalyzeUrl }: NansenRadarProps) {
  const [tokens, setTokens] = useState<NansenTokenItem[]>([]);
  const [chainFlows, setChainFlows] = useState<ChainFlowItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [chain, setChain] = useState("all");
  const [sort, setSort] = useState("smart_score");
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [auditingUrl, setAuditingUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.nansenRadar({
        chain,
        sort,
        search: activeSearch || undefined,
        limit: 24,
      });
      setTokens(res.tokens || []);
      setChainFlows(res.chain_flows || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao carregar Radar Nansen."
      );
    } finally {
      setLoading(false);
    }
  }, [chain, sort, activeSearch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const handleCopy = (addr: string) => {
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
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-emerald-500 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-fg">
                Nansen · Smart Money &amp; Fluxo de Capital
              </h2>
              <p className="text-[11px] text-fg-muted">
                Detecta acumulação de baleias por ticket médio por transação, fluxo comprador líquido e liquidez institucional, com acesso direto ao Nansen Token God Mode.
              </p>
            </div>
          </div>

          <button
            onClick={loadData}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 self-start rounded-lg border border-border bg-canvas px-3 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>

        {/* Top Chains Capital Strip */}
        {chainFlows.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[10px] font-medium uppercase tracking-wider text-fg-muted shrink-0 mr-1">
              Capital por Rede:
            </span>
            {chainFlows.slice(0, 8).map((c) => (
              <span
                key={c.name}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-border bg-canvas px-2 py-1 text-[11px] text-fg-secondary shrink-0"
              >
                <span className="font-medium text-fg">{c.name}</span>
                <span className="font-mono-code text-[10px] text-fg-muted">
                  {formatUsd(c.tvl_usd)}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Filter bar */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <form onSubmit={handleSearch} className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (!e.target.value.trim() && activeSearch) setActiveSearch("");
              }}
              placeholder="Buscar token, ticker ou contrato no Smart Money..."
              className="h-8 w-full rounded-lg border border-border bg-canvas pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
            />
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={chain}
              onChange={(e) => setChain(e.target.value)}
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

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface py-16 text-xs text-fg-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          Analisando fluxos Smart Money on-chain...
        </div>
      ) : tokens.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface py-14 text-center text-xs text-fg-muted">
          Nenhum fluxo Smart Money encontrado para este filtro.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {tokens.map((t) => {
            const inflowPos = t.net_buy_flow_usd >= 0;
            const signalColor =
              t.smart_signal === "Entrada de Baleias" ||
              t.smart_signal === "Acumulação Smart Money"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : t.smart_signal === "Distribuição / Venda"
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                : "bg-sky-500/15 text-sky-700 dark:text-sky-400";

            return (
              <div
                key={t.id}
                className="flex flex-col justify-between rounded-xl border border-border bg-surface p-4 shadow-sm transition hover:border-border-strong dark:shadow-none"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-sm font-semibold text-fg">
                          {t.symbol}
                        </h3>
                        <span className="rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] text-fg-secondary">
                          {t.chain_label}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-fg-muted">{t.name}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-code text-base font-bold text-emerald-600 dark:text-emerald-400">
                        {t.smart_money_score}
                      </div>
                      <div className="text-[10px] text-fg-muted">Smart</div>
                    </div>
                  </div>

                  {/* Signal & Price */}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${signalColor}`}
                    >
                      <TrendingUp className="h-3 w-3" />
                      {t.smart_signal}
                    </span>
                    <span className="font-mono-code text-xs font-semibold text-fg">
                      {formatPrice(t.price_usd)}
                    </span>
                  </div>

                  {/* Smart Money Metrics Grid */}
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-border bg-canvas/60 p-2.5 text-[11px]">
                    <div>
                      <div className="text-[10px] text-fg-muted">Ticket Médio / Tx</div>
                      <div className="font-mono-code font-semibold text-fg">
                        {formatUsd(t.avg_tx_usd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-fg-muted">Fluxo Líquido 24h</div>
                      <div
                        className={`font-mono-code font-semibold ${
                          inflowPos
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {inflowPos ? "+" : "-"}
                        {formatUsd(Math.abs(t.net_buy_flow_usd))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-fg-muted">Liquidez</div>
                      <div className="font-mono-code font-medium text-fg">
                        {formatUsd(t.liquidity_usd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-fg-muted">Vol 24h · Compras</div>
                      <div className="font-mono-code font-medium text-fg">
                        {formatUsd(t.volume_24h_usd)} ({t.buy_pressure_pct.toFixed(0)}%)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Links */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                  <button
                    onClick={() => handleCopy(t.token_address)}
                    className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg"
                  >
                    {copiedAddr === t.token_address ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span className="font-mono-code">
                      {t.token_address.slice(0, 4)}…{t.token_address.slice(-4)}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {t.website_url && (
                      <button
                        onClick={() => handleAudit(t.website_url!)}
                        disabled={auditingUrl === t.website_url}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-1 text-[11px] font-medium text-fg-secondary hover:border-border-strong hover:text-fg"
                      >
                        {auditingUrl === t.website_url ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        Auditar
                      </button>
                    )}
                    <a
                      href={t.nansen_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-btn px-2 py-1 text-[11px] font-medium text-btn-fg hover:opacity-90"
                    >
                      Nansen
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
