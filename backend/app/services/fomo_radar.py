from __future__ import annotations

import asyncio
import json
import logging
import math
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

import httpx

from app.database import ExternalCache, SessionLocal

logger = logging.getLogger(__name__)

DEXSCREENER_BASE = "https://api.dexscreener.com"
GECKOTERMINAL_BASE = "https://api.geckoterminal.com/api/v2"

# L1 in-memory cache (key -> (timestamp, data))
_L1_CACHE: Dict[str, Tuple[float, Any]] = {}
FEED_TTL_SECONDS = 300  # 5 minutes

CHAIN_LABELS: Dict[str, str] = {
    "solana": "Solana",
    "base": "Base",
    "ethereum": "Ethereum",
    "eth": "Ethereum",
    "arbitrum": "Arbitrum",
    "bsc": "BSC",
    "polygon": "Polygon",
    "polygon_pos": "Polygon",
    "avalanche": "Avalanche",
    "avax": "Avalanche",
    "sui": "Sui",
    "sui-network": "Sui",
    "ton": "TON",
    "optimism": "Optimism",
    "linea": "Linea",
    "scroll": "Scroll",
    "berachain": "Berachain",
    "hyperliquid": "Hyperliquid",
    "sonic": "Sonic",
}


def _normalize_chain(chain_id: str) -> str:
    c = (chain_id or "").strip().lower()
    mapping = {
        "eth": "ethereum",
        "polygon_pos": "polygon",
        "avax": "avalanche",
        "sui-network": "sui",
        "arbitrum_one": "arbitrum",
        "bnb": "bsc",
    }
    return mapping.get(c, c or "unknown")


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (ValueError, TypeError):
        return None


def _safe_int(val: Any) -> int:
    try:
        return int(val or 0)
    except (ValueError, TypeError):
        return 0


def _read_l2_cache(cache_key: str, ttl_seconds: int) -> Optional[Any]:
    now = time.time()
    cached = _L1_CACHE.get(cache_key)
    if cached and (now - cached[0]) < ttl_seconds:
        return cached[1]
    try:
        db = SessionLocal()
        try:
            row = db.query(ExternalCache).filter(ExternalCache.key == cache_key).first()
            if row and row.updated_at:
                updated_ts = (
                    row.updated_at.replace(tzinfo=timezone.utc).timestamp()
                    if row.updated_at.tzinfo is None
                    else row.updated_at.timestamp()
                )
                if (now - updated_ts) < ttl_seconds:
                    parsed = json.loads(row.payload_json)
                    _L1_CACHE[cache_key] = (updated_ts, parsed)
                    return parsed
        finally:
            db.close()
    except Exception as exc:
        logger.debug("FOMO L2 cache read skipped: %s", exc)
    return None


def _write_l2_cache(cache_key: str, payload: Any) -> None:
    now = time.time()
    _L1_CACHE[cache_key] = (now, payload)
    try:
        serialized = json.dumps(payload, ensure_ascii=False)
        db = SessionLocal()
        try:
            row = db.query(ExternalCache).filter(ExternalCache.key == cache_key).first()
            if row:
                row.payload_json = serialized
                row.updated_at = datetime.now(timezone.utc)
            else:
                db.add(
                    ExternalCache(
                        key=cache_key,
                        payload_json=serialized,
                        updated_at=datetime.now(timezone.utc),
                    )
                )
            db.commit()
        finally:
            db.close()
    except Exception as exc:
        logger.debug("FOMO L2 cache write skipped: %s", exc)


def _score_and_classify(item: Dict[str, Any]) -> Dict[str, Any]:
    """Compute FOMO Score (0-100), Radar Tier (Off-Radar vs Mainstream), and Anti-Rug risk flags."""
    liq = float(item.get("liquidity_usd") or 0.0)
    vol24 = float(item.get("volume_24h_usd") or 0.0)
    fdv = _safe_float(item.get("fdv_usd"))
    chg1h = float(item.get("price_change_1h") or 0.0)
    chg24h = float(item.get("price_change_24h") or 0.0)
    buys24 = _safe_int(item.get("buys_24h"))
    sells24 = _safe_int(item.get("sells_24h"))
    txns24 = buys24 + sells24
    buy_pressure = round((buys24 / txns24) * 100.0, 1) if txns24 > 0 else 50.0
    vol_liq_ratio = round(vol24 / liq, 2) if liq > 0 else 0.0
    age_hours = _safe_float(item.get("age_hours"))

    # --- 1. Momentum Score (0-35) ---
    score = 0.0
    if chg24h >= 150:
        score += 22
    elif chg24h >= 60:
        score += 18
    elif chg24h >= 20:
        score += 14
    elif chg24h >= 5:
        score += 9
    elif chg24h > 0:
        score += 4

    if chg1h >= 15:
        score += 13
    elif chg1h >= 5:
        score += 10
    elif chg1h >= 1:
        score += 6
    elif chg1h < -10:
        score -= 8

    # --- 2. Buy Pressure & Organic Txns (0-25) ---
    if buy_pressure >= 65 and txns24 >= 80:
        score += 20
    elif buy_pressure >= 57 and txns24 >= 40:
        score += 15
    elif buy_pressure >= 51:
        score += 9
    elif buy_pressure < 43:
        score -= 8

    if txns24 >= 2000:
        score += 5
    elif txns24 >= 400:
        score += 3

    # --- 3. Volume & Liquidity Health (0-25) ---
    if vol24 >= 2_000_000:
        score += 13
    elif vol24 >= 500_000:
        score += 10
    elif vol24 >= 100_000:
        score += 7
    elif vol24 >= 30_000:
        score += 4

    if liq >= 250_000:
        score += 12
    elif liq >= 80_000:
        score += 9
    elif liq >= 30_000:
        score += 5
    elif liq < 12_000:
        score -= 12

    # --- 4. Off-Radar Bonus & Signals (0-15) ---
    if fdv is not None:
        if 150_000 <= fdv <= 15_000_000:
            score += 12
        elif 15_000_000 < fdv <= 50_000_000:
            score += 9
        elif 50_000_000 < fdv <= 200_000_000:
            score += 5
    if item.get("boosts_active", 0) > 0:
        score += 3

    fomo_score = max(5, min(99, int(round(score))))

    # --- Radar Tier ---
    if fdv is not None and fdv < 25_000_000:
        radar_tier = "FORA_DO_RADAR"
        radar_label = "Fora do Radar"
    elif fdv is not None and fdv < 120_000_000:
        radar_tier = "EM_ASCENSAO"
        radar_label = "Ganhando Tração"
    elif fdv is None:
        radar_tier = "FORA_DO_RADAR"
        radar_label = "Fora do Radar"
    else:
        radar_tier = "RADAR_ALTO"
        radar_label = "Já no Radar"

    # --- Anti-Rug Risk Analysis ---
    risk_flags: List[str] = []
    risk_points = 0
    if liq < 15_000:
        risk_flags.append("Liquidez muito baixa (< $15K)")
        risk_points += 3
    elif liq < 50_000:
        risk_flags.append("Liquidez moderada/baixa (< $50K)")
        risk_points += 1

    if age_hours is not None and age_hours < 24:
        risk_flags.append("Par recém-criado (< 24h)")
        risk_points += 2
    elif age_hours is not None and age_hours < 72:
        risk_flags.append("Token novo (< 3 dias)")
        risk_points += 1

    if chg24h > 40 and chg1h < -12:
        risk_flags.append("Realização forte na última 1h")
        risk_points += 2

    if buy_pressure < 44 and txns24 >= 30:
        risk_flags.append("Pressão vendedora dominante")
        risk_points += 2

    if vol_liq_ratio > 25 and liq < 80_000:
        risk_flags.append("Volume muito alto vs. liquidez (alta volatilidade)")
        risk_points += 1

    if risk_points >= 4:
        risk_level = "ALTO"
    elif risk_points >= 2:
        risk_level = "MEDIO"
    else:
        risk_level = "BAIXO"

    # --- Highlight signals (short positive tags) ---
    signals: List[str] = []
    if radar_tier == "FORA_DO_RADAR" and vol24 >= 100_000:
        signals.append("Micro/Small-Cap com volume forte")
    if buy_pressure >= 60 and txns24 >= 50:
        signals.append(f"Pressão compradora {buy_pressure:.0f}%")
    if chg1h >= 8 and chg24h >= 15:
        signals.append("Acelerando na última 1h")
    if liq >= 150_000:
        signals.append("Boa liquidez")
    if item.get("source") == "geckoterminal":
        signals.append("Trending orgânico on-chain")
    elif item.get("boosts_active", 0) > 0:
        signals.append("Hype / Boost ativo")

    item["buy_pressure_pct"] = buy_pressure
    item["txns_24h"] = txns24
    item["vol_liq_ratio"] = vol_liq_ratio
    item["fomo_score"] = fomo_score
    item["radar_tier"] = radar_tier
    item["radar_label"] = radar_label
    item["risk_level"] = risk_level
    item["risk_flags"] = risk_flags[:3]
    item["signals"] = signals[:3]
    return item


def _parse_dexscreener_pair(
    pair: Dict[str, Any],
    source: str = "dexscreener",
    extra_links: Optional[List[Dict[str, Any]]] = None,
) -> Optional[Dict[str, Any]]:
    base = pair.get("baseToken") or {}
    address = str(base.get("address") or "").strip()
    symbol = str(base.get("symbol") or "").strip()
    name = str(base.get("name") or symbol or "").strip()
    if not address or not symbol:
        return None

    chain_id = _normalize_chain(str(pair.get("chainId") or ""))
    liq = _safe_float((pair.get("liquidity") or {}).get("usd")) or 0.0
    vol = pair.get("volume") or {}
    chg = pair.get("priceChange") or {}
    txns = pair.get("txns") or {}
    txns_24 = txns.get("h24") or {}
    txns_1 = txns.get("h1") or {}

    created_ms = _safe_float(pair.get("pairCreatedAt"))
    age_hours: Optional[float] = None
    if created_ms and created_ms > 0:
        age_hours = max(0.0, round((time.time() * 1000.0 - created_ms) / 3_600_000.0, 1))

    info = pair.get("info") or {}
    website_url: Optional[str] = None
    twitter_url: Optional[str] = None
    telegram_url: Optional[str] = None

    for w in info.get("websites") or []:
        if isinstance(w, dict) and w.get("url"):
            website_url = str(w["url"]).strip()
            break
    for s in info.get("socials") or []:
        if not isinstance(s, dict):
            continue
        stype = str(s.get("type") or "").lower()
        surl = str(s.get("url") or "").strip()
        if not surl:
            continue
        if stype == "twitter" and not twitter_url:
            twitter_url = surl
        elif stype == "telegram" and not telegram_url:
            telegram_url = surl

    if extra_links:
        for lnk in extra_links:
            if not isinstance(lnk, dict):
                continue
            ltype = str(lnk.get("type") or "").lower()
            lurl = str(lnk.get("url") or "").strip()
            if not lurl:
                continue
            if ltype == "twitter" and not twitter_url:
                twitter_url = lurl
            elif ltype == "telegram" and not telegram_url:
                telegram_url = lurl
            elif not ltype and not website_url and lurl.startswith("http"):
                website_url = lurl

    boosts_active = _safe_int((pair.get("boosts") or {}).get("active"))

    return _score_and_classify(
        {
            "id": f"{chain_id}:{address.lower()}",
            "name": name[:80],
            "symbol": symbol[:24],
            "chain": chain_id,
            "chain_label": CHAIN_LABELS.get(chain_id, chain_id.title()),
            "token_address": address,
            "pair_address": str(pair.get("pairAddress") or ""),
            "dex": str(pair.get("dexId") or ""),
            "price_usd": _safe_float(pair.get("priceUsd")),
            "price_change_1h": _safe_float(chg.get("h1")) or 0.0,
            "price_change_6h": _safe_float(chg.get("h6")) or 0.0,
            "price_change_24h": _safe_float(chg.get("h24")) or 0.0,
            "volume_1h_usd": _safe_float(vol.get("h1")) or 0.0,
            "volume_24h_usd": _safe_float(vol.get("h24")) or 0.0,
            "liquidity_usd": liq,
            "fdv_usd": _safe_float(pair.get("fdv")) or _safe_float(pair.get("marketCap")),
            "buys_1h": _safe_int(txns_1.get("buys")),
            "sells_1h": _safe_int(txns_1.get("sells")),
            "buys_24h": _safe_int(txns_24.get("buys")),
            "sells_24h": _safe_int(txns_24.get("sells")),
            "age_hours": age_hours,
            "boosts_active": boosts_active,
            "image_url": info.get("imageUrl"),
            "dex_url": str(pair.get("url") or f"https://dexscreener.com/{chain_id}/{address}"),
            "website_url": website_url,
            "twitter_url": twitter_url,
            "telegram_url": telegram_url,
            "source": source,
        }
    )


async def _fetch_dexscreener_trending(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    """Fetch top & latest boosted tokens on DexScreener and enrich with live pair metrics."""
    boosts_raw: List[Dict[str, Any]] = []
    for path in ("/token-boosts/top/v1", "/token-boosts/latest/v1"):
        try:
            resp = await client.get(f"{DEXSCREENER_BASE}{path}", timeout=10.0)
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data, list):
                    boosts_raw.extend(data)
        except Exception as exc:
            logger.debug("DexScreener %s failed: %s", path, exc)

    # Group unique token addresses by chainId (max 25 per chain)
    by_chain: Dict[str, List[str]] = {}
    meta_by_key: Dict[str, Dict[str, Any]] = {}
    for b in boosts_raw:
        if not isinstance(b, dict):
            continue
        cid = str(b.get("chainId") or "").strip().lower()
        addr = str(b.get("tokenAddress") or "").strip()
        if not cid or not addr:
            continue
        key = f"{cid}:{addr.lower()}"
        if key in meta_by_key:
            continue
        meta_by_key[key] = b
        bucket = by_chain.setdefault(cid, [])
        if len(bucket) < 25:
            bucket.append(addr)

    async def _fetch_chain_batch(cid: str, addrs: List[str]) -> List[Dict[str, Any]]:
        if not addrs:
            return []
        url = f"{DEXSCREENER_BASE}/tokens/v1/{cid}/{','.join(addrs)}"
        try:
            resp = await client.get(url, timeout=10.0)
            if resp.status_code == 200:
                data = resp.json()
                return data if isinstance(data, list) else []
        except Exception as exc:
            logger.debug("DexScreener batch %s failed: %s", cid, exc)
        return []

    # Fetch top 6 active chains in parallel
    top_chains = sorted(by_chain.items(), key=lambda kv: len(kv[1]), reverse=True)[:6]
    batches = await asyncio.gather(
        *[_fetch_chain_batch(cid, addrs) for cid, addrs in top_chains],
        return_exceptions=True,
    )

    # Keep the highest-liquidity pair per token
    best_pair_by_token: Dict[str, Dict[str, Any]] = {}
    for batch in batches:
        if not isinstance(batch, list):
            continue
        for pair in batch:
            if not isinstance(pair, dict):
                continue
            cid = str(pair.get("chainId") or "").strip().lower()
            addr = str((pair.get("baseToken") or {}).get("address") or "").strip()
            if not cid or not addr:
                continue
            key = f"{cid}:{addr.lower()}"
            liq = _safe_float((pair.get("liquidity") or {}).get("usd")) or 0.0
            prev = best_pair_by_token.get(key)
            prev_liq = (
                _safe_float((prev.get("liquidity") or {}).get("usd")) or 0.0
                if prev
                else -1.0
            )
            if liq > prev_liq:
                best_pair_by_token[key] = pair

    items: List[Dict[str, Any]] = []
    for key, pair in best_pair_by_token.items():
        meta = meta_by_key.get(key) or {}
        parsed = _parse_dexscreener_pair(
            pair,
            source="dexscreener",
            extra_links=meta.get("links") if isinstance(meta.get("links"), list) else None,
        )
        if parsed:
            if not parsed.get("image_url") and meta.get("icon"):
                parsed["image_url"] = meta.get("icon")
            items.append(parsed)
    return items


async def _fetch_geckoterminal_trending(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    """Fetch organically trending on-chain pools from GeckoTerminal."""
    url = f"{GECKOTERMINAL_BASE}/networks/trending_pools?include=base_token&page=1"
    try:
        resp = await client.get(
            url,
            headers={"Accept": "application/json;version=20230302"},
            timeout=10.0,
        )
        if resp.status_code != 200:
            return []
        payload = resp.json()
    except Exception as exc:
        logger.debug("GeckoTerminal trending failed: %s", exc)
        return []

    included_tokens: Dict[str, Dict[str, Any]] = {}
    for inc in payload.get("included") or []:
        if isinstance(inc, dict) and inc.get("type") == "token":
            included_tokens[str(inc.get("id") or "")] = inc.get("attributes") or {}

    items: List[Dict[str, Any]] = []
    for pool in payload.get("data") or []:
        if not isinstance(pool, dict):
            continue
        attrs = pool.get("attributes") or {}
        rels = pool.get("relationships") or {}
        base_token_id = str(((rels.get("base_token") or {}).get("data") or {}).get("id") or "")
        token_attrs = included_tokens.get(base_token_id) or {}

        # base_token_id format: "<network>_<address>"
        raw_net = base_token_id.split("_", 1)[0] if "_" in base_token_id else ""
        token_addr = str(token_attrs.get("address") or "").strip()
        if not token_addr and "_" in base_token_id:
            token_addr = base_token_id.split("_", 1)[1]
        if not token_addr:
            continue

        chain_id = _normalize_chain(raw_net)
        pool_name = str(attrs.get("name") or "")
        symbol = str(token_attrs.get("symbol") or pool_name.split("/")[0].strip() or "").strip()
        name = str(token_attrs.get("name") or symbol).strip()
        if not symbol:
            continue

        chg = attrs.get("price_change_percentage") or {}
        vol = attrs.get("volume_usd") or {}
        txns = attrs.get("transactions") or {}
        tx24 = txns.get("h24") or {}
        tx1 = txns.get("h1") or {}
        liq = _safe_float(attrs.get("reserve_in_usd")) or 0.0
        fdv = _safe_float(attrs.get("fdv_usd")) or _safe_float(attrs.get("market_cap_usd"))

        age_hours: Optional[float] = None
        created_iso = attrs.get("pool_created_at")
        if isinstance(created_iso, str) and created_iso:
            try:
                dt = datetime.fromisoformat(created_iso.replace("Z", "+00:00"))
                age_hours = max(
                    0.0, round((datetime.now(timezone.utc) - dt).total_seconds() / 3600.0, 1)
                )
            except Exception:
                age_hours = None

        pool_addr = str(attrs.get("address") or "")
        dex_url = (
            f"https://www.geckoterminal.com/{raw_net or chain_id}/pools/{pool_addr}"
            if pool_addr
            else f"https://dexscreener.com/{chain_id}/{token_addr}"
        )

        items.append(
            _score_and_classify(
                {
                    "id": f"{chain_id}:{token_addr.lower()}",
                    "name": name[:80],
                    "symbol": symbol[:24],
                    "chain": chain_id,
                    "chain_label": CHAIN_LABELS.get(chain_id, chain_id.title()),
                    "token_address": token_addr,
                    "pair_address": pool_addr,
                    "dex": str(((rels.get("dex") or {}).get("data") or {}).get("id") or ""),
                    "price_usd": _safe_float(attrs.get("base_token_price_usd")),
                    "price_change_1h": _safe_float(chg.get("h1")) or 0.0,
                    "price_change_6h": _safe_float(chg.get("h6")) or 0.0,
                    "price_change_24h": _safe_float(chg.get("h24")) or 0.0,
                    "volume_1h_usd": _safe_float(vol.get("h1")) or 0.0,
                    "volume_24h_usd": _safe_float(vol.get("h24")) or 0.0,
                    "liquidity_usd": liq,
                    "fdv_usd": fdv,
                    "buys_1h": _safe_int(tx1.get("buys")),
                    "sells_1h": _safe_int(tx1.get("sells")),
                    "buys_24h": _safe_int(tx24.get("buys")),
                    "sells_24h": _safe_int(tx24.get("sells")),
                    "age_hours": age_hours,
                    "boosts_active": 0,
                    "image_url": token_attrs.get("image_url"),
                    "dex_url": dex_url,
                    "website_url": None,
                    "twitter_url": None,
                    "telegram_url": None,
                    "source": "geckoterminal",
                }
            )
        )
    return items


async def _search_dexscreener(client: httpx.AsyncClient, query: str) -> List[Dict[str, Any]]:
    """Live search any coin, symbol, or contract address on DexScreener."""
    url = f"{DEXSCREENER_BASE}/latest/dex/search?q={quote(query.strip())}"
    try:
        resp = await client.get(url, timeout=10.0)
        if resp.status_code != 200:
            return []
        pairs = (resp.json() or {}).get("pairs") or []
    except Exception as exc:
        logger.debug("DexScreener search failed: %s", exc)
        return []

    best_by_token: Dict[str, Dict[str, Any]] = {}
    for pair in pairs[:40]:
        if not isinstance(pair, dict):
            continue
        parsed = _parse_dexscreener_pair(pair, source="dexscreener_search")
        if not parsed:
            continue
        prev = best_by_token.get(parsed["id"])
        if not prev or (parsed["liquidity_usd"] or 0) > (prev["liquidity_usd"] or 0):
            best_by_token[parsed["id"]] = parsed
    return list(best_by_token.values())


async def get_fomo_radar(
    radar_mode: str = "all",
    chain: Optional[str] = None,
    search: Optional[str] = None,
    min_liquidity: float = 10_000.0,
    sort: str = "fomo_score",
    limit: int = 30,
) -> List[Dict[str, Any]]:
    """
    Aggregate real-time trending & off-radar crypto tokens from GeckoTerminal + DexScreener,
    compute FOMO Score (0-100), Buy Pressure, Radar Tier, and Anti-Rug flags.
    """
    headers = {"User-Agent": "AirdropAlphaEngine/1.0", "Accept": "application/json"}
    query_clean = (search or "").strip()

    async with httpx.AsyncClient(headers=headers, follow_redirects=True) as client:
        if query_clean:
            # Live search mode — directly queries DexScreener for any symbol/name/contract
            items = await _search_dexscreener(client, query_clean)
        else:
            cache_key = "fomo:radar:feed:v1"
            cached = _read_l2_cache(cache_key, FEED_TTL_SECONDS)
            if isinstance(cached, list) and cached:
                items = cached
            else:
                gt_items, ds_items = await asyncio.gather(
                    _fetch_geckoterminal_trending(client),
                    _fetch_dexscreener_trending(client),
                    return_exceptions=True,
                )
                merged: Dict[str, Dict[str, Any]] = {}
                for group in (gt_items, ds_items):
                    if not isinstance(group, list):
                        continue
                    for item in group:
                        tid = item["id"]
                        existing = merged.get(tid)
                        if not existing:
                            merged[tid] = item
                        else:
                            # Prefer item with richer links or higher liquidity
                            if (item.get("website_url") and not existing.get("website_url")) or (
                                (item.get("liquidity_usd") or 0) > (existing.get("liquidity_usd") or 0)
                            ):
                                # Preserve any website/social discovered from the other source
                                item["website_url"] = item.get("website_url") or existing.get("website_url")
                                item["twitter_url"] = item.get("twitter_url") or existing.get("twitter_url")
                                item["telegram_url"] = item.get("telegram_url") or existing.get("telegram_url")
                                merged[tid] = item
                items = list(merged.values())
                if items:
                    _write_l2_cache(cache_key, items)

    # Apply filters
    chain_norm = _normalize_chain(chain) if chain and chain.lower() != "all" else None
    mode = (radar_mode or "all").lower()
    filtered: List[Dict[str, Any]] = []
    for item in items:
        liq = float(item.get("liquidity_usd") or 0.0)
        if not query_clean and liq < min_liquidity:
            continue
        if chain_norm and item.get("chain") != chain_norm:
            continue
        if mode == "off_radar":
            fdv = _safe_float(item.get("fdv_usd"))
            if fdv is not None and fdv > 50_000_000:
                continue
        elif mode == "pumping":
            if (item.get("price_change_24h") or 0.0) < 10.0:
                continue
        elif mode == "buy_pressure":
            if (item.get("buy_pressure_pct") or 0.0) < 55.0 or (item.get("txns_24h") or 0) < 30:
                continue
        filtered.append(item)

    # Sort
    if sort == "change_24h":
        filtered.sort(key=lambda x: float(x.get("price_change_24h") or -9999), reverse=True)
    elif sort == "change_1h":
        filtered.sort(key=lambda x: float(x.get("price_change_1h") or -9999), reverse=True)
    elif sort == "volume_24h":
        filtered.sort(key=lambda x: float(x.get("volume_24h_usd") or 0), reverse=True)
    elif sort == "buy_pressure":
        filtered.sort(
            key=lambda x: (float(x.get("buy_pressure_pct") or 0), int(x.get("txns_24h") or 0)),
            reverse=True,
        )
    elif sort == "newest":
        filtered.sort(key=lambda x: float(x.get("age_hours") if x.get("age_hours") is not None else 999999))
    else:
        filtered.sort(
            key=lambda x: (int(x.get("fomo_score") or 0), float(x.get("volume_24h_usd") or 0)),
            reverse=True,
        )

    return filtered[:limit]
