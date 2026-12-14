"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Loader2,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";
import type { ArkhamEntityItem, ArkhamLookupResult } from "@/types/airdrop";
import { api, formatUsd } from "@/lib/api";

const CATEGORIES = [
  { id: "all", label: "Todas Entidades" },
  { id: "market maker", label: "Market Makers" },
  { id: "tier-1 vc", label: "Fundos / VCs" },
  { id: "founder", label: "Fundadores / Baleias" },
  { id: "treasury", label: "Tesourarias / DAOs" },
  { id: "exchange", label: "Exchanges" },
] as const;

export function ArkhamRadar() {
  const [entities, setEntities] = useState<ArkhamEntityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  // Live Address Lookup (EVM or Solana)
  const [lookupInput, setLookupInput] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<ArkhamLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const loadEntities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.arkhamRadar({
        category,
        search: search.trim() || undefined,
      });
      setEntities(res.entities || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao carregar Radar Arkham."
      );
    } finally {
      setLoading(false);
    }
  }, [category, search]);

  useEffect(() => {
    loadEntities();
  }, [loadEntities]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await api.arkhamLookup(lookupInput.trim());
      setLookupResult(res);
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? err.message
          : "Endereço inválido (use EVM 0x... ou Solana)."
      );
    } finally {
      setLookupLoading(false);
    }
  };

  const handleCopy = (addr: string) => {
    navigator.clipboard.writeText(addr);
    setCopiedAddr(addr);
    setTimeout(() => setCopiedAddr(null), 1500);
  };

  return (
    <section className="space-y-4">
      {/* Header + Live Address Tracker */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-violet-500 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-fg">
                Arkham · Inteligência On-Chain, Baleias &amp; Entidades
              </h2>
              <p className="text-[11px] text-fg-muted">
                Monitore carteiras institucionais (VCs, Market Makers, Tesourarias) ao vivo ou rastreie qualquer endereço EVM/Solana com links diretos ao Arkham Visualizer.
              </p>
            </div>
          </div>

          <button
            onClick={loadEntities}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 self-start rounded-lg border border-border bg-canvas px-3 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>

        {/* Live Address / Whale Lookup Bar */}
        <form
          onSubmit={handleLookup}
          className="flex flex-col gap-2 rounded-xl border border-border bg-canvas/70 p-3 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Wallet className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Rastrear qualquer carteira EVM (0x...) ou Solana..."
              className="h-8 w-full rounded-lg border border-border bg-surface pl-8 pr-3 font-mono-code text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={lookupLoading}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-btn px-3.5 text-xs font-semibold text-btn-fg transition hover:opacity-90 disabled:opacity-50"
          >
            {lookupLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            Rastrear Carteira
          </button>
        </form>

        {lookupError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {lookupError}
          </div>
        )}

        {lookupResult && (
          <div className="rounded-xl border border-violet-500/35 bg-violet-500/5 p-3.5 text-xs">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-fg">
                    {lookupResult.entity_label}
                  </span>
                  <span className="rounded bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                    {lookupResult.whale_tier}
                  </span>
                  <span className="rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] text-fg-secondary">
                    {lookupResult.wallet_type}
                  </span>
                </div>
                <p className="mt-1 font-mono-code text-[11px] text-fg-muted break-all">
                  {lookupResult.address}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <a
                  href={lookupResult.arkham_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-btn px-2.5 py-1 text-[11px] font-medium text-btn-fg hover:opacity-90"
                >
                  Arkham Intel
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={lookupResult.nansen_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2.5 py-1 text-[11px] text-fg-secondary hover:text-fg"
                >
                  Nansen
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={lookupResult.explorer_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2.5 py-1 text-[11px] text-fg-secondary hover:text-fg"
                >
                  Explorer
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-border bg-surface p-2.5">
              <div>
                <div className="text-[10px] text-fg-muted">Saldo Nativo</div>
                <div className="font-mono-code font-semibold text-fg">
                  {lookupResult.total_eth_balance.toFixed(4)}{" "}
                  {lookupResult.native_symbol || "ETH"}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-fg-muted">Transações</div>
                <div className="font-mono-code font-semibold text-fg">
                  {lookupResult.total_transactions.toLocaleString("pt-BR")}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-fg-muted">Redes Ativas</div>
                <div className="font-mono-code font-semibold text-fg">
                  {lookupResult.active_chains_count}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Category Pills + Filter Search */}
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                onClick={() => setCategory(c.id)}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  category === c.id
                    ? "bg-btn text-btn-fg"
                    : "text-fg-muted hover:bg-elevated hover:text-fg"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar entidade..."
              className="h-8 w-full rounded-lg border border-border bg-canvas pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
            />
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
          Consultando saldos on-chain das entidades monitoradas...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {entities.map((ent) => (
            <div
              key={ent.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-surface p-4 shadow-sm transition hover:border-border-strong dark:shadow-none"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-fg">
                      {ent.name}
                    </h3>
                    <p className="text-[11px] text-fg-muted">
                      {ent.category} · {ent.chain}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono-code text-sm font-bold text-fg">
                      {formatUsd(ent.balance_usd)}
                    </div>
                    <div className="font-mono-code text-[10px] text-fg-muted">
                      {ent.native_balance !== null
                        ? `${ent.native_balance.toLocaleString("en-US", {
                            maximumFractionDigits: 1,
                          })} ${ent.symbol}`
                        : "Saldo RPC"}
                    </div>
                  </div>
                </div>

                <p className="mt-2 text-xs text-fg-secondary leading-relaxed">
                  {ent.focus}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {ent.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] text-fg-secondary"
                    >
                      {tag}
                    </span>
                  ))}
                  {ent.tx_count !== null && (
                    <span className="rounded bg-elevated px-1.5 py-0.5 font-mono-code text-[10px] text-fg-muted">
                      {ent.tx_count.toLocaleString("pt-BR")} txns
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                <button
                  onClick={() => handleCopy(ent.address)}
                  className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg"
                >
                  {copiedAddr === ent.address ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span className="font-mono-code">
                    {ent.address.slice(0, 6)}…{ent.address.slice(-4)}
                  </span>
                </button>

                <div className="flex items-center gap-1.5">
                  <a
                    href={ent.nansen_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-1 text-[11px] text-fg-secondary hover:border-border-strong hover:text-fg"
                  >
                    Nansen
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={ent.arkham_entity_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-btn px-2 py-1 text-[11px] font-medium text-btn-fg hover:opacity-90"
                  >
                    Arkham
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
