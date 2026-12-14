from __future__ import annotations

import asyncio
import json
import logging
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.database import ExternalCache, SessionLocal
from app.services.fomo_radar import get_fomo_radar
from app.services.wallet_checker import check_wallet_anti_sybil

logger = logging.getLogger(__name__)

NANSEN_CHAIN_MAP: Dict[str, str] = {
    "ethereum": "ethereum",
    "solana": "solana",
    "base": "base",
    "arbitrum": "arbitrum",
    "bsc": "bnb",
    "polygon": "polygon",
    "avalanche": "avalanche",
    "optimism": "optimism",
    "sui": "sui",
}

# Curated real public institutional / whale entities with verified on-chain addresses
TRACKED_ENTITIES: List[Dict[str, Any]] = [
    {
        "id": "wintermute",
        "name": "Wintermute Trading",
        "category": "Market Maker",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0xDBF5E9c5206d0dB70a90108bf936DA60221dC080",
        "arkham_entity": "wintermute",
        "tags": ["Market Maker", "Smart Money", "Cex Liquidity"],
        "focus": "Provedor de liquidez institucional em Ethereum, Solana e L2s; entradas antecipam listagens.",
    },
    {
        "id": "vitalik",
        "name": "Vitalik Buterin",
        "category": "Founder / Whale",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
        "arkham_entity": "vitalik-buterin",
        "tags": ["Founder", "Ethereum", "Smart Money"],
        "focus": "Cofundador do Ethereum; movimentações e doações on-chain geram forte sinal de mercado.",
    },
    {
        "id": "jump-trading",
        "name": "Jump Trading",
        "category": "Market Maker",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0xf584F8728B874a6a5c7A8d4d387C9aae9172D621",
        "arkham_entity": "jump-trading",
        "tags": ["Market Maker", "DeFi", "Institutional"],
        "focus": "Mesa proprietária institucional com forte atuação em infraestrutura DeFi e Solana.",
    },
    {
        "id": "a16z",
        "name": "a16z Crypto",
        "category": "Tier-1 VC",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0x05e793cE0C6027323Ac150F6d45C2344d28B6019",
        "arkham_entity": "a16z",
        "tags": ["Tier-1 VC", "Governance", "Long-Term"],
        "focus": "Fundo Tier-1 de Web3; acumulação e delegação de governança sinalizam convicção institucional.",
    },
    {
        "id": "ethereum-foundation",
        "name": "Ethereum Foundation",
        "category": "Treasury / DAO",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe",
        "arkham_entity": "ethereum-foundation",
        "tags": ["Treasury", "Grants", "Ecosystem"],
        "focus": "Tesouraria oficial do Ethereum; transferências para DEXs/CEXs são monitoradas como sinal macro.",
    },
    {
        "id": "justin-sun",
        "name": "Justin Sun",
        "category": "Founder / Whale",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0x3DdfA8eC3052539b6C9549F12cEA2C295cfF5296",
        "arkham_entity": "justin-sun",
        "tags": ["Whale", "DeFi Farming", "Restaking"],
        "focus": "Uma das maiores baleias de DeFi/Restaking; costuma farmar novos protocolos com dezenas de milhões.",
    },
    {
        "id": "binance-hot",
        "name": "Binance Hot Wallet 14",
        "category": "Exchange",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0x28C6c06298d514Db089934071355E5743bf21d60",
        "arkham_entity": "binance",
        "tags": ["CEX", "Exchange Flow", "Liquidez"],
        "focus": "Carteira quente principal da Binance; saídas de tokens para carteiras novas indicam acumulação.",
    },
    {
        "id": "paradigm",
        "name": "Paradigm",
        "category": "Tier-1 VC",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0x66B870dDf78c975af5Cd8EDC6De25eCA81791DE1",
        "arkham_entity": "paradigm",
        "tags": ["Tier-1 VC", "Research", "Early Stage"],
        "focus": "Fundo referência em infraestrutura cripto e protocolos com airdrops de alto valor.",
    },
    {
        "id": "arbitrum-dao",
        "name": "Arbitrum DAO Treasury",
        "category": "Treasury / DAO",
        "chain": "Ethereum",
        "symbol": "ETH",
        "address": "0xF3FC178157fb3c87548bAA86F9d24BA38E649B58",
        "arkham_entity": "arbitrum",
        "tags": ["DAO", "L2", "Incentivos"],
        "focus": "Tesouraria do ecossistema Arbitrum; liberações de incentivos impulsionam TVL e airdrops na rede.",
    },
]

ETH_RPC_URLS = [
    "https://ethereum-rpc.publicnode.com",
    "https://eth.llamarpc.com",
]

_L1_SMART_CACHE: Dict[str, tuple[float, Any]] = {}


def _read_cache(key: str, ttl: int) -> Optional[Any]:
    now = time.time()
    c = _L1_SMART_CACHE.get(key)
    if c and (now - c[0]) < ttl:
        return c[1]
    try:
        db = SessionLocal()
        try:
            row = db.query(ExternalCache).filter(ExternalCache.key == key).first()
            if row and row.updated_at:
                ts = (
                    row.updated_at.replace(tzinfo=timezone.utc).timestamp()
                    if row.updated_at.tzinfo is None
                    else row.updated_at.timestamp()
                )
                if (now - ts) < ttl:
                    parsed = json.loads(row.payload_json)
                    _L1_SMART_CACHE[key] = (ts, parsed)
                    return parsed
        finally:
            db.close()
    except Exception:
        pass
    return None


def _write_cache(key: str, payload: Any) -> None:
    now = time.time()
    _L1_SMART_CACHE[key] = (now, payload)
    try:
        db = SessionLocal()
        try:
            serialized = json.dumps(payload, ensure_ascii=False)
            row = db.query(ExternalCache).filter(ExternalCache.key == key).first()
            if row:
                row.payload_json = serialized
                row.updated_at = datetime.now(timezone.utc)
            else:
                db.add(
                    ExternalCache(
                        key=key,
                        payload_json=serialized,
                        updated_at=datetime.now(timezone.utc),
                    )
                )
            db.commit()
        finally:
            db.close()
    except Exception:
        pass


async def _fetch_top_chain_flows(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    """Fetch top chains by TVL from DefiLlama for Smart Money capital rotation context."""
    cache_key = "smart_money:chains:v1"
    cached = _read_cache(cache_key, 1800)
    if isinstance(cached, list) and cached:
        return cached

    try:
        resp = await client.get("https://api.llama.fi/v2/chains", timeout=10.0)
        if resp.status_code != 200:
            return []
        data = resp.json()
        if not isinstance(data, list):
            return []
        cleaned = [
            {
                "name": str(c.get("name") or ""),
                "token_symbol": c.get("tokenSymbol") or "",
                "tvl_usd": float(c.get("tvl") or 0.0),
            }
            for c in data
            if isinstance(c, dict) and float(c.get("tvl") or 0.0) > 100_000_000
        ]
        cleaned.sort(key=lambda x: x["tvl_usd"], reverse=True)
        top = cleaned[:10]
        if top:
            _write_cache(cache_key, top)
        return top
    except Exception as exc:
        logger.debug("Chain flows fetch failed: %s", exc)
        return []


async def get_nansen_smart_money(
    chain: Optional[str] = None,
    search: Optional[str] = None,
    sort: str = "smart_score",
    limit: int = 24,
) -> Dict[str, Any]:
    """
    Nansen-style Smart Money Radar:
    Filters real-time on-chain tokens for high liquidity, Whale-sized average ticket (Vol / Txns),
    positive Net Buy Flow, and provides direct Nansen Token God Mode + Arkham deep links.
    """
    async with httpx.AsyncClient(
        headers={"User-Agent": "AirdropAlphaEngine/1.0"}, follow_redirects=True
    ) as client:
        raw_tokens, chain_flows = await asyncio.gather(
            get_fomo_radar(
                radar_mode="all",
                chain=chain,
                search=search,
                min_liquidity=0.0 if (search and search.strip()) else 40_000.0,
                sort="volume_24h",
                limit=50,
            ),
            _fetch_top_chain_flows(client),
        )

    enriched: List[Dict[str, Any]] = []
    for t in raw_tokens:
        vol24 = float(t.get("volume_24h_usd") or 0.0)
        liq = float(t.get("liquidity_usd") or 0.0)
        txns = int(t.get("txns_24h") or 0)
        buy_pct = float(t.get("buy_pressure_pct") or 50.0)
        chg24 = float(t.get("price_change_24h") or 0.0)
        chg1h = float(t.get("price_change_1h") or 0.0)

        avg_tx_usd = round(vol24 / txns, 2) if txns > 0 else 0.0
        net_buy_flow_usd = round(vol24 * ((buy_pct - 50.0) / 50.0), 2)

        # Smart Money Score (0-99): prioritizes whale ticket size + institutional liquidity + net inflow
        sm_score = 30.0
        if avg_tx_usd >= 5_000:
            sm_score += 24
        elif avg_tx_usd >= 1_500:
            sm_score += 18
        elif avg_tx_usd >= 500:
            sm_score += 11
        elif avg_tx_usd >= 150:
            sm_score += 5

        if liq >= 500_000:
            sm_score += 18
        elif liq >= 150_000:
            sm_score += 12
        elif liq >= 60_000:
            sm_score += 6

        if buy_pct >= 62 and net_buy_flow_usd > 50_000:
            sm_score += 18
        elif buy_pct >= 54 and net_buy_flow_usd > 10_000:
            sm_score += 12
        elif buy_pct < 45:
            sm_score -= 10

        if vol24 >= 1_000_000:
            sm_score += 9
        elif vol24 >= 250_000:
            sm_score += 5

        if chg1h > 2 and chg24 > 0:
            sm_score += 4

        sm_score_int = max(10, min(99, int(round(sm_score))))

        if avg_tx_usd >= 1_500 and buy_pct >= 55:
            signal = "Entrada de Baleias"
        elif net_buy_flow_usd >= 50_000 and buy_pct >= 56:
            signal = "Acumulação Smart Money"
        elif vol24 >= 500_000 and liq >= 150_000:
            signal = "Rotação de Capital"
        elif buy_pct < 45:
            signal = "Distribuição / Venda"
        else:
            signal = "Monitorar Fluxo"

        nansen_chain = NANSEN_CHAIN_MAP.get(t["chain"], t["chain"])
        nansen_url = (
            f"https://app.nansen.ai/token-god-mode?tokenAddress={t['token_address']}&chain={nansen_chain}"
        )
        arkham_url = f"https://intel.arkm.com/explorer/address/{t['token_address']}"

        enriched.append(
            {
                **t,
                "smart_money_score": sm_score_int,
                "avg_tx_usd": avg_tx_usd,
                "net_buy_flow_usd": net_buy_flow_usd,
                "smart_signal": signal,
                "nansen_url": nansen_url,
                "arkham_url": arkham_url,
            }
        )

    if sort == "avg_tx":
        enriched.sort(key=lambda x: x["avg_tx_usd"], reverse=True)
    elif sort == "net_inflow":
        enriched.sort(key=lambda x: x["net_buy_flow_usd"], reverse=True)
    elif sort == "liquidity":
        enriched.sort(key=lambda x: x["liquidity_usd"], reverse=True)
    elif sort == "volume_24h":
        enriched.sort(key=lambda x: x["volume_24h_usd"], reverse=True)
    else:
        enriched.sort(
            key=lambda x: (x["smart_money_score"], x["net_buy_flow_usd"]),
            reverse=True,
        )

    return {
        "tokens": enriched[:limit],
        "chain_flows": chain_flows,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


async def _eth_rpc_balance_and_tx(
    client: httpx.AsyncClient, address: str
) -> tuple[Optional[float], Optional[int]]:
    payload = [
        {"jsonrpc": "2.0", "id": 1, "method": "eth_getBalance", "params": [address, "latest"]},
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "eth_getTransactionCount",
            "params": [address, "latest"],
        },
    ]
    for rpc in ETH_RPC_URLS:
        try:
            resp = await client.post(rpc, json=payload, timeout=7.0)
            if resp.status_code != 200:
                continue
            data = resp.json()
            if not isinstance(data, list):
                continue
            by_id = {item.get("id"): item.get("result") for item in data if isinstance(item, dict)}
            bal_hex = by_id.get(1)
            tx_hex = by_id.get(2)
            bal_eth = round(int(bal_hex, 16) / 1e18, 4) if isinstance(bal_hex, str) else None
            tx_cnt = int(tx_hex, 16) if isinstance(tx_hex, str) else None
            return bal_eth, tx_cnt
        except Exception:
            continue
    return None, None


async def _fetch_eth_price_usd(client: httpx.AsyncClient) -> float:
    cached = _read_cache("smart_money:eth_price:v1", 600)
    if isinstance(cached, (int, float)) and cached > 100:
        return float(cached)
    try:
        resp = await client.get(
            "https://coins.llama.fi/prices/current/coingecko:ethereum", timeout=8.0
        )
        if resp.status_code == 200:
            price = (
                (resp.json() or {})
                .get("coins", {})
                .get("coingecko:ethereum", {})
                .get("price")
            )
            if price:
                _write_cache("smart_money:eth_price:v1", float(price))
                return float(price)
    except Exception:
        pass
    return 3000.0


async def get_arkham_whales(
    category: Optional[str] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Arkham-style Entity & Whale Intelligence:
    Returns curated institutional/whale entities enriched with live on-chain ETH balances & tx counts,
    plus direct Arkham Intel Visualizer & Nansen Profiler links.
    """
    cache_key = "arkham:entities:v1"
    entities = _read_cache(cache_key, 600)

    if not isinstance(entities, list) or not entities:
        async with httpx.AsyncClient(
            headers={"User-Agent": "AirdropAlphaEngine/1.0"}
        ) as client:
            eth_price = await _fetch_eth_price_usd(client)
            rpc_results = await asyncio.gather(
                *[_eth_rpc_balance_and_tx(client, e["address"]) for e in TRACKED_ENTITIES],
                return_exceptions=True,
            )

        entities = []
        for ent, res in zip(TRACKED_ENTITIES, rpc_results):
            bal_eth, tx_cnt = (None, None)
            if isinstance(res, tuple):
                bal_eth, tx_cnt = res
            bal_usd = round(bal_eth * eth_price, 2) if bal_eth is not None else None
            entities.append(
                {
                    **ent,
                    "native_balance": bal_eth,
                    "balance_usd": bal_usd,
                    "tx_count": tx_cnt,
                    "arkham_entity_url": f"https://intel.arkm.com/explorer/entity/{ent['arkham_entity']}",
                    "arkham_address_url": f"https://intel.arkm.com/explorer/address/{ent['address']}",
                    "nansen_url": f"https://app.nansen.ai/profiler?address={ent['address']}",
                    "debank_url": f"https://debank.com/profile/{ent['address']}",
                }
            )
        _write_cache(cache_key, entities)

    cat_clean = (category or "").strip().lower()
    q = (search or "").strip().lower()
    filtered = []
    for e in entities:
        if cat_clean and cat_clean != "all" and cat_clean not in e["category"].lower():
            continue
        if q:
            hay = f"{e['name']} {e['category']} {e['address']} {' '.join(e.get('tags') or [])}".lower()
            if q not in hay:
                continue
        filtered.append(e)

    filtered.sort(key=lambda x: float(x.get("balance_usd") or 0.0), reverse=True)
    return {
        "entities": filtered,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


async def lookup_arkham_address(address: str) -> Dict[str, Any]:
    """On-demand Arkham/Nansen entity lookup for ANY EVM or Solana address."""
    wallet_data = await check_wallet_anti_sybil(address)
    cleaned = wallet_data["address"]
    wtype = wallet_data.get("wallet_type", "EVM")
    total_tx = int(wallet_data.get("total_transactions") or 0)
    total_bal = float(wallet_data.get("total_eth_balance") or 0.0)

    # Check if address matches a known institutional entity
    known = next(
        (e for e in TRACKED_ENTITIES if e["address"].lower() == cleaned.lower()),
        None,
    )

    if known:
        entity_label = f"{known['name']} ({known['category']})"
        tier = "Entidade Institucional"
    elif (wtype == "EVM" and total_bal >= 50) or (wtype == "SOLANA" and total_bal >= 500):
        entity_label = "Carteira Baleia (High Balance)"
        tier = "Baleia / Smart Money"
    elif total_tx >= 200:
        entity_label = "Power User / Smart Wallet"
        tier = "Smart Wallet"
    elif total_tx >= 30:
        entity_label = "Carteira Orgânica Ativa"
        tier = "Investidor Ativo"
    else:
        entity_label = "Carteira Nova / Baixa Atividade"
        tier = "Varejo / Inicial"

    return {
        **wallet_data,
        "entity_label": entity_label,
        "whale_tier": tier,
        "arkham_url": f"https://intel.arkm.com/explorer/address/{cleaned}",
        "nansen_url": f"https://app.nansen.ai/profiler?address={cleaned}",
        "explorer_url": (
            f"https://solscan.io/account/{cleaned}"
            if wtype == "SOLANA"
            else f"https://debank.com/profile/{cleaned}"
        ),
    }
