#!/usr/bin/env python3
"""
Manekshaw.Vision Multi-Niche Social & Blog Trend Corroboration Pipeline
- Collects clean signals across Reddit (Arctic Shift free API), Hacker News (Algolia),
  Medium RSS, and Bluesky RSS without headless browsers or paid APIs.
- Enforces strict anti-raw-media rules (blocks i.redd.it, v.redd.it, imgur, direct images/videos,
  and raw imageboard links) while allowing blunt/profane text that is genuinely niche-relevant.
- Uses 4chan text-only catalog feeds (a.4cdn.org/<board>/catalog.json) strictly for
  internal entity/burst counting (zero URLs/media stored or surfaced).
- Maps trends into our 6 niches, correlates against verified articles in Supabase, gates
  cross-source emerging possibilities via Groq/Gemini free tiers, and logs exposure vs.
  suppression decisions into private backend table `public.intel_exposure_log`.
"""

import os
import sys
import json
import time
import re
import urllib.request
import urllib.parse
import urllib.error
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from concurrent.futures import ThreadPoolExecutor
from typing import List, Dict, Any, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from scripts.ingest import (
    SUPABASE_URL,
    SUPABASE_KEY,
    GROQ_API_KEY,
    GEMINI_API_KEY,
    USER_AGENT,
    GAZETTEER_FILE,
    build_supabase_headers,
    is_safe_public_url,
    is_service_role_key,
    upsert_supabase,
    hash_id,
    parse_iso_time,
    clean_html_text,
    clean_url,
    is_valid_article_url,
    is_raw_media_url,
    Georesolver,
    classify_keyword,
    classify_niches,
    _OFFTOPIC_NOISE_TERMS,
    _discover_groq_models,
    _discover_gemini_models,
)

# Trend endpoints (100% free, no Playwright/headless browsers)
REDDIT_SUBREDDITS: List[Dict[str, Any]] = [
    {"sub": "geopolitics", "niches": ["geopolitics"], "region": "global"},
    {"sub": "CredibleDefense", "niches": ["geopolitics"], "region": "global"},
    {"sub": "india", "niches": ["india_news", "social_issues"], "region": "india"},
    {"sub": "IndianDefense", "niches": ["india_news", "geopolitics"], "region": "india"},
    {"sub": "IndiaSpeaks", "niches": ["india_news", "india_critical"], "region": "india"},
    {"sub": "technology", "niches": ["tech"], "region": "global"},
    {"sub": "cybersecurity", "niches": ["tech"], "region": "global"},
    {"sub": "OSINT", "niches": ["geopolitics", "tech"], "region": "global"},
]

MEDIUM_TAG_FEEDS: List[Dict[str, Any]] = [
    {"name": "Medium Geopolitics", "url": "https://medium.com/feed/tag/geopolitics", "niches": ["geopolitics"]},
    {"name": "Medium India Policy", "url": "https://medium.com/feed/tag/india", "niches": ["india_news", "social_issues"]},
    {"name": "Medium Cybersecurity", "url": "https://medium.com/feed/tag/cybersecurity", "niches": ["tech"]},
]

BLUESKY_RSS_FEEDS: List[Dict[str, Any]] = [
    {"name": "Bluesky OSINT (Bellingcat)", "url": "https://bsky.app/profile/bellingcat.com/rss", "niches": ["geopolitics"]},
]

FOURCHAN_BOARDS: List[str] = ["k", "g", "pol"]

_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "over", "after",
    "amid", "under", "about", "what", "when", "where", "which", "have", "has", "are",
    "was", "were", "will", "would", "could", "should", "they", "their", "them", "been",
    "says", "said", "report", "reports", "update", "breaking", "news", "discussion",
    "thread", "megathread", "why", "how", "more", "than", "just", "new", "near",
    "people", "today", "years", "year", "week", "weeks", "month", "months", "things",
    "before", "pick", "takes", "took", "make", "made", "using", "first", "still",
    "while", "could", "also", "other", "another", "only", "many", "most", "some",
}

_GENERIC_GEO_TOKENS = {
    "india", "indian", "china", "chinese", "russia", "russian", "ukraine",
    "trump", "biden", "modi", "world", "global", "united", "states", "national",
}

_OBSCENE_TEXT_MARKER = re.compile(
    r"\b(fuck|fucking|shit|bullshit|damn|bastard|hell|crap|wtf|bitch|asshole|screwed|clusterfuck)\b",
    re.IGNORECASE,
)

_MEDIA_ONLY_HINTS = {"image", "hosted:video", "rich:video"}

_TRACKED_DARK_ENTITIES = [
    "india", "kashmir", "ladakh", "delhi", "mumbai", "manipuri", "manipur",
    "pakistan", "china", "taiwan", "iran", "israel", "gaza", "ukraine",
    "russia", "red sea", "hormuz", "cyber", "ransomware", "zero-day",
    "blackout", "grid", "earthquake", "nuclear", "satellite", "isro",
    "missile", "drone", "submarine", "strait", "sanctions",
]


def _tokenize_topic(text: str) -> List[str]:
    words = re.findall(r"[a-z0-9]{3,}", text.lower())
    return [w for w in words if w not in _STOPWORDS and not w.isdigit()]


def _topic_key_from_text(text: str, related_hotspot: Optional[str] = None) -> str:
    tokens = _tokenize_topic(text)
    if related_hotspot:
        core = [related_hotspot.lower()] + tokens[:4]
    else:
        core = tokens[:5]
    return " ".join(sorted(set(core))) if core else text[:48].lower()


MAX_RESPONSE_BYTES = 3 * 1024 * 1024  # 3 MB cap to avoid OOM on oversized feeds


def _http_get_json(url: str, timeout: int = 7) -> Optional[Any]:
    if not is_safe_public_url(url):
        return None
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/plain, */*",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                return None
            return json.loads(raw.decode("utf-8", errors="ignore"))
    except Exception:
        return None


def _http_get_bytes(url: str, timeout: int = 7) -> Optional[bytes]:
    if not is_safe_public_url(url):
        return None
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/xml, text/xml, */*",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                return None
            return raw
    except Exception:
        return None


def _make_exposure_row(
    item_key: str,
    title: str,
    source_name: str,
    origin_type: str,
    niches: List[str],
    status: str,
    decision_reason: str,
    velocity_multiplier: float = 1.0,
    safe_reference_url: Optional[str] = None,
    now_iso: Optional[str] = None,
) -> Dict[str, Any]:
    now_val = now_iso or datetime.now(timezone.utc).isoformat()
    day_bucket = now_val[:10]
    row_id = f"exp_{hash_id(f'{day_bucket}:{status}:{item_key}')}"
    safe_url = safe_reference_url
    if safe_url and (is_raw_media_url(safe_url) or "4chan" in safe_url.lower() or "4cdn" in safe_url.lower()):
        safe_url = None
    return {
        "id": row_id,
        "logged_at": now_val,
        "last_seen_at": now_val,
        "item_key": item_key[:140],
        "title": title[:220],
        "source_name": source_name[:120],
        "origin_type": origin_type if origin_type in ("press", "indie", "community") else "community",
        "niches": niches or ["geopolitics"],
        "status": status,
        "decision_reason": decision_reason[:260],
        "velocity_multiplier": round(float(velocity_multiplier), 2),
        "safe_reference_url": safe_url,
        "hit_count": 1,
    }


def fetch_reddit_signals(georesolver: Georesolver, now_iso: str) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Fetches Reddit discussions via Arctic Shift free public API, enforcing anti-raw-media rules."""
    signals: List[Dict[str, Any]] = []
    audit_rows: List[Dict[str, Any]] = []

    def _fetch_sub(cfg: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        sub = cfg["sub"]
        sub_signals: List[Dict[str, Any]] = []
        sub_audits: List[Dict[str, Any]] = []
        url = f"https://arctic-shift.photon-reddit.com/api/posts/search?subreddit={urllib.parse.quote(sub)}&limit=18&sort=desc"
        payload = _http_get_json(url, timeout=8)
        posts = (payload or {}).get("data", []) if isinstance(payload, dict) else []
        cutoff = datetime.now(timezone.utc) - timedelta(hours=36)

        for post in posts:
            if not isinstance(post, dict):
                continue
            title = clean_html_text(post.get("title") or "")
            selftext = clean_html_text(post.get("selftext") or "")
            if not title or len(title) < 12:
                continue

            created_utc = post.get("created_utc")
            if not created_utc:
                continue
            try:
                dt = datetime.fromtimestamp(float(created_utc), tz=timezone.utc)
            except Exception:
                continue
            if dt < cutoff:
                continue

            post_url = clean_url(post.get("url") or "")
            permalink = post.get("permalink") or ""
            reddit_thread_url = f"https://www.reddit.com{permalink}" if permalink.startswith("/") else ""
            is_video = bool(post.get("is_video"))
            over_18 = bool(post.get("over_18"))
            post_hint = str(post.get("post_hint") or "").lower()

            combined = f"{title} {selftext}"
            coords, country, region, hotspot = georesolver.resolve(combined)
            if region == "global" and cfg.get("region") == "india":
                region = "india"
                country = "IN"

            cat, sev = classify_keyword(combined)
            niches = classify_niches(
                title,
                selftext,
                {"name": f"r/{sub}", "defaultNiches": cfg["niches"]},
                cat,
                sev,
                country,
                region,
            )

            # Reject off-topic civilian noise before admitting
            low_comb = combined.lower()
            if any(noise in low_comb for noise in _OFFTOPIC_NOISE_TERMS):
                sub_audits.append(
                    _make_exposure_row(
                        item_key=f"reddit:{post.get('id', hash_id(title))}",
                        title=title,
                        source_name=f"Reddit r/{sub}",
                        origin_type="community",
                        niches=niches,
                        status="blocked_offtopic",
                        decision_reason="Filtered by off-topic noise list.",
                        now_iso=now_iso,
                    )
                )
                continue

            # Anti-Raw-Media Policy:
            # Never surface or redirect to raw image/video/meme URLs or media-only galleries.
            points_to_raw_media = is_raw_media_url(post_url) or is_video or post_hint in _MEDIA_ONLY_HINTS
            has_substantive_text = len(selftext) >= 80
            safe_url = ""

            if post_url and not is_raw_media_url(post_url) and is_valid_article_url(post_url) and "reddit.com" not in post_url:
                safe_url = post_url
            elif has_substantive_text and reddit_thread_url and not over_18:
                # Discussion text post (even if an external media URL was stripped) -> link only to clean discussion thread
                safe_url = reddit_thread_url

            if points_to_raw_media and not safe_url:
                sub_audits.append(
                    _make_exposure_row(
                        item_key=f"reddit_media:{post.get('id', hash_id(title))}",
                        title=title,
                        source_name=f"Reddit r/{sub}",
                        origin_type="community",
                        niches=niches,
                        status="blocked_raw_media",
                        decision_reason=f"Blocked raw media / gallery post (is_video={is_video}, post_hint={post_hint or 'media_host'}).",
                        now_iso=now_iso,
                    )
                )
                continue

            if not safe_url:
                continue

            score = max(0, int(post.get("score") or 0))
            comments = max(0, int(post.get("num_comments") or 0))
            engagement = float(score + comments * 2)
            if engagement < 8:
                continue

            summary_text = (selftext[:240] if selftext else f"Community signal on r/{sub} ({score} upvotes, {comments} comments).").strip()
            is_obscene = bool(_OBSCENE_TEXT_MARKER.search(combined))
            entities = sorted({w for w in _tokenize_topic(title)[:8]})

            sub_signals.append(
                {
                    "id": f"sig_rd_{hash_id(str(post.get('id') or safe_url))}",
                    "platform": "reddit",
                    "origin_type": "community",
                    "source_name": f"Reddit r/{sub}",
                    "source_handle": f"r/{sub}",
                    "title": title[:220],
                    "summary": summary_text[:280],
                    "canonical_url": safe_url,
                    "published_at": dt.isoformat(),
                    "ingested_at": now_iso,
                    "niches": niches,
                    "entities": entities,
                    "engagement_score": engagement,
                    "is_obscene_text": is_obscene,
                    "related_hotspot": hotspot,
                    "country_code": country,
                    "region": region,
                    "coordinates": coords,
                    "category": cat,
                    "severity": sev,
                }
            )
        return sub_signals, sub_audits

    with ThreadPoolExecutor(max_workers=8) as ex:
        for res_sigs, res_auds in ex.map(_fetch_sub, REDDIT_SUBREDDITS):
            signals.extend(res_sigs)
            audit_rows.extend(res_auds)

    return signals, audit_rows


def fetch_hackernews_signals(georesolver: Georesolver, now_iso: str) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Fetches Hacker News front-page stories via Algolia public JSON API."""
    signals: List[Dict[str, Any]] = []
    audit_rows: List[Dict[str, Any]] = []
    payload = _http_get_json("https://hn.algolia.com/api/v1/search_by_date?tags=front_page&hitsPerPage=25", timeout=7)
    hits = (payload or {}).get("hits", []) if isinstance(payload, dict) else []

    for hit in hits:
        if not isinstance(hit, dict):
            continue
        title = clean_html_text(hit.get("title") or "")
        url = clean_url(hit.get("url") or f"https://news.ycombinator.com/item?id={hit.get('objectID', '')}")
        if not title or len(title) < 10:
            continue

        if is_raw_media_url(url):
            audit_rows.append(
                _make_exposure_row(
                    item_key=f"hn_media:{hit.get('objectID', hash_id(title))}",
                    title=title,
                    source_name="Hacker News",
                    origin_type="community",
                    niches=["tech"],
                    status="blocked_raw_media",
                    decision_reason="Blocked direct raw-media URL on Hacker News.",
                    now_iso=now_iso,
                )
            )
            continue

        if not is_valid_article_url(url):
            continue

        pub_iso = parse_iso_time(hit.get("created_at") or "") or now_iso
        points = max(0, int(hit.get("points") or 0))
        comments = max(0, int(hit.get("num_comments") or 0))
        engagement = float(points + comments * 2)
        if engagement < 40:
            continue

        coords, country, region, hotspot = georesolver.resolve(title)
        cat, sev = classify_keyword(title)
        niches = classify_niches(title, "", {"name": "Hacker News", "defaultNiches": ["tech"]}, cat, sev, country, region)

        signals.append(
            {
                "id": f"sig_hn_{hash_id(str(hit.get('objectID') or url))}",
                "platform": "hackernews",
                "origin_type": "community",
                "source_name": "Hacker News",
                "source_handle": "ycombinator",
                "title": title[:220],
                "summary": f"Trending technology/policy discussion on Hacker News ({points} points, {comments} comments).",
                "canonical_url": url,
                "published_at": pub_iso,
                "ingested_at": now_iso,
                "niches": niches,
                "entities": sorted(set(_tokenize_topic(title)[:8])),
                "engagement_score": engagement,
                "is_obscene_text": bool(_OBSCENE_TEXT_MARKER.search(title)),
                "related_hotspot": hotspot,
                "country_code": country,
                "region": region,
                "coordinates": coords,
                "category": cat,
                "severity": sev,
            }
        )

    return signals, audit_rows


def _first_elem(parent: ET.Element, *tags: str) -> Optional[ET.Element]:
    for tag in tags:
        found = parent.find(tag)
        if found is not None:
            return found
    return None


def fetch_rss_trend_feeds(
    feed_specs: List[Dict[str, Any]],
    platform_name: str,
    origin_type: str,
    georesolver: Georesolver,
    now_iso: str,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Fetches clean Medium blog tag feeds or Bluesky OSINT RSS feeds."""
    signals: List[Dict[str, Any]] = []
    audit_rows: List[Dict[str, Any]] = []

    def _one(spec: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        xml_bytes = _http_get_bytes(spec["url"], timeout=7)
        if not xml_bytes:
            return [], []
        out: List[Dict[str, Any]] = []
        auds: List[Dict[str, Any]] = []
        try:
            root = ET.fromstring(xml_bytes)
            raw_items = root.findall(".//item") or root.findall(".//{http://www.w3.org/2005/Atom}entry")
            for elem in raw_items[:12]:
                t_node = _first_elem(elem, "title", "{http://www.w3.org/2005/Atom}title")
                title = clean_html_text(t_node.text if t_node is not None and t_node.text else "")
                l_node = _first_elem(elem, "link", "{http://www.w3.org/2005/Atom}link")
                link = clean_url((l_node.attrib.get("href") or l_node.text or "") if l_node is not None else "")
                d_node = _first_elem(elem, "description", "summary", "{http://purl.org/rss/1.0/modules/content/}encoded")
                desc = clean_html_text(d_node.text if d_node is not None and d_node.text else "")
                p_node = _first_elem(elem, "pubDate", "published", "updated")
                pub_iso = parse_iso_time(p_node.text if p_node is not None and p_node.text else "") or now_iso

                if not title or len(title) < 12 or not link:
                    continue
                if is_raw_media_url(link):
                    auds.append(
                        _make_exposure_row(
                            item_key=f"{platform_name}_media:{hash_id(link)}",
                            title=title,
                            source_name=spec["name"],
                            origin_type=origin_type,
                            niches=spec["niches"],
                            status="blocked_raw_media",
                            decision_reason="Blocked raw media URL on RSS trend feed.",
                            now_iso=now_iso,
                        )
                    )
                    continue
                if not is_valid_article_url(link):
                    continue

                combined = f"{title} {desc[:300]}"
                if any(noise in combined.lower() for noise in _OFFTOPIC_NOISE_TERMS):
                    auds.append(
                        _make_exposure_row(
                            item_key=f"{platform_name}_noise:{hash_id(link)}",
                            title=title,
                            source_name=spec["name"],
                            origin_type=origin_type,
                            niches=spec["niches"],
                            status="blocked_offtopic",
                            decision_reason="Filtered by off-topic noise terms on RSS trend feed.",
                            now_iso=now_iso,
                        )
                    )
                    continue

                coords, country, region, hotspot = georesolver.resolve(combined)
                cat, sev = classify_keyword(combined)
                niches = classify_niches(
                    title,
                    desc[:300],
                    {"name": spec["name"], "defaultNiches": spec["niches"]},
                    cat,
                    sev,
                    country,
                    region,
                )
                out.append(
                    {
                        "id": f"sig_{platform_name[:3]}_{hash_id(link)}",
                        "platform": platform_name,
                        "origin_type": origin_type,
                        "source_name": spec["name"],
                        "source_handle": spec["name"],
                        "title": title[:220],
                        "summary": (desc[:240] if desc else title)[:280],
                        "canonical_url": link,
                        "published_at": pub_iso,
                        "ingested_at": now_iso,
                        "niches": niches,
                        "entities": sorted(set(_tokenize_topic(title)[:8])),
                        "engagement_score": 55.0,
                        "is_obscene_text": bool(_OBSCENE_TEXT_MARKER.search(combined)),
                        "related_hotspot": hotspot,
                        "country_code": country,
                        "region": region,
                        "coordinates": coords,
                        "category": cat,
                        "severity": sev,
                    }
                )
        except Exception:
            pass
        return out, auds

    with ThreadPoolExecutor(max_workers=4) as ex:
        for res_sigs, res_auds in ex.map(_one, feed_specs):
            signals.extend(res_sigs)
            audit_rows.extend(res_auds)
    return signals, audit_rows


def scan_4chan_text_dark_signals(now_iso: str) -> Tuple[Dict[str, int], List[Dict[str, Any]]]:
    """
    Strictly text-only catalog frequency scan on a.4cdn.org/<board>/catalog.json.
    SECURITY & ANTI-RAW-MEDIA GUARANTEE:
      - NEVER reads or persists `tim`, `ext`, `filename`, or media fields.
      - NEVER stores or constructs `4chan.org` / `4channel.org` thread URLs.
      - Returns aggregated entity thread counts + private audit summary ONLY.
    """
    entity_counts: Dict[str, int] = {}
    board_hits: Dict[str, set] = {}

    def _scan_board(board: str) -> List[Tuple[str, str]]:
        hits: List[Tuple[str, str]] = []
        pages = _http_get_json(f"https://a.4cdn.org/{board}/catalog.json", timeout=6)
        if not isinstance(pages, list):
            return hits
        for page in pages[:5]:
            for thread in page.get("threads", []):
                # Extract ONLY subject + text comment; ignore tim/ext/media fields completely
                sub_txt = clean_html_text(thread.get("sub") or "")
                com_txt = clean_html_text(thread.get("com") or "")
                text_low = f"{sub_txt} {com_txt[:350]}".lower()
                if not text_low.strip():
                    continue
                for ent in _TRACKED_DARK_ENTITIES:
                    if re.search(r"\b" + re.escape(ent) + r"\b", text_low):
                        hits.append((ent, board))
        return hits

    with ThreadPoolExecutor(max_workers=3) as ex:
        for res in ex.map(_scan_board, FOURCHAN_BOARDS):
            for ent, board in res:
                entity_counts[ent] = entity_counts.get(ent, 0) + 1
                board_hits.setdefault(ent, set()).add(board)

    audit_rows: List[Dict[str, Any]] = []
    for ent, count in sorted(entity_counts.items(), key=lambda x: x[1], reverse=True):
        if count >= 4:
            audit_rows.append(
                _make_exposure_row(
                    item_key=f"dark4c:{ent}",
                    title=f"Anonymous Dark-Signal Velocity Spike: {ent.upper()} ({count} active threads)",
                    source_name="Text Sensor (Chatter Baseline)",
                    origin_type="community",
                    niches=["geopolitics", "india_news"] if ent in ("india", "kashmir", "ladakh", "delhi", "mumbai", "isro") else ["geopolitics"],
                    status="dark_signal_uncorroborated",
                    decision_reason=f"Internal text-only burst sensor detected {count} threads across /{', /'.join(sorted(board_hits.get(ent, set())))}/. Withheld from public display unless clean press/community convergence confirms.",
                    velocity_multiplier=min(5.0, round(count / 3.0, 2)),
                    safe_reference_url=None,
                    now_iso=now_iso,
                )
            )
    return entity_counts, audit_rows[:12]


def _llm_gate_emerging_candidates(candidates: List[Dict[str, Any]]) -> Dict[str, bool]:
    """
    Uses free Groq/Gemini tiers to verify emerging cross-source possibilities are NOT
    video-game lore, movie spoilers, old recycled memes, or obvious hoaxes.
    Returns map `{candidate_id: True/False}`. Defaults to True cleanly if LLM keys are offline.
    """
    if not candidates or (not GROQ_API_KEY and not GEMINI_API_KEY):
        return {c["id"]: True for c in candidates}

    sample = candidates[:10]
    prompt_lines = [
        f'{c["id"]} | Title: {c["title"]} | Niches: {",".join(c["niches"])} | Platforms: {",".join(c["distinct_platforms"])}'
        for c in sample
    ]
    sys_prompt = (
        "You are an OSINT veracity & relevance gatekeeper for Manekshaw.Vision. "
        "Decide for each emerging trend whether it represents a plausible real-world event in one of our 6 operational niches "
        "(geopolitics, india_news, india_critical, emergencies, social_issues, tech). "
        "Return ONLY valid JSON object mapping id -> boolean (true=keep plausible real-world signal, false=reject if video game/fiction/movie/sports/obvious meme hoax). "
        "Note: blunt or coarse wording in real-world political/defense commentary should be kept (true)."
    )
    user_msg = "\n".join(prompt_lines)

    raw_text = ""
    if GROQ_API_KEY:
        for model_name in _discover_groq_models()[:3]:
            try:
                payload = json.dumps({
                    "model": model_name,
                    "messages": [
                        {"role": "system", "content": sys_prompt},
                        {"role": "user", "content": user_msg},
                    ],
                    "temperature": 0.0,
                    "response_format": {"type": "json_object"},
                }).encode("utf-8")
                req = urllib.request.Request(
                    "https://api.groq.com/openai/v1/chat/completions",
                    data=payload,
                    headers={
                        "Authorization": f"Bearer {GROQ_API_KEY}",
                        "Content-Type": "application/json",
                        "User-Agent": USER_AGENT,
                    },
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                    raw_text = res["choices"][0]["message"]["content"]
                    break
            except Exception:
                continue

    if not raw_text and GEMINI_API_KEY:
        for model_name in _discover_gemini_models()[:2]:
            try:
                payload = json.dumps({
                    "contents": [{"parts": [{"text": f"{sys_prompt}\n\n{user_msg}"}]}],
                    "generationConfig": {"temperature": 0.0},
                }).encode("utf-8")
                req = urllib.request.Request(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent",
                    data=payload,
                    headers={
                        "Content-Type": "application/json",
                        "x-goog-api-key": GEMINI_API_KEY,
                        "User-Agent": USER_AGENT,
                    },
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                    raw_text = res["candidates"][0]["content"]["parts"][0]["text"]
                    break
            except Exception:
                continue

    verdicts: Dict[str, bool] = {c["id"]: True for c in candidates}
    if raw_text:
        try:
            match = re.search(r"\{.*\}", raw_text, re.DOTALL)
            parsed = json.loads(match.group(0) if match else raw_text)
            if isinstance(parsed, dict):
                for cid, keep in parsed.items():
                    if cid in verdicts and isinstance(keep, bool):
                        verdicts[cid] = keep
        except Exception:
            pass
    return verdicts


def _fetch_recent_articles_from_supabase() -> List[Dict[str, Any]]:
    """Fetches last 18h verified press articles from Supabase when credentials are set."""
    if not SUPABASE_KEY:
        return []
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=18)).strftime("%Y-%m-%dT%H:%M:%SZ")
    url = (
        f"{SUPABASE_URL}/rest/v1/articles"
        f"?select=id,title,summary,source,category,severity,related_hotspot,country_code,region,published_at,niches,link,coordinates"
        f"&published_at=gte.{urllib.parse.quote(cutoff)}"
        f"&order=published_at.desc&limit=180"
    )
    req = urllib.request.Request(
        url,
        headers={**build_supabase_headers(SUPABASE_KEY), "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data if isinstance(data, list) else []
    except Exception:
        return []


def _patch_article_velocities(article_boosts: Dict[str, float]) -> None:
    """Patches `trend_velocity` on confirmed press articles that also show social velocity."""
    if not SUPABASE_KEY or not is_service_role_key(SUPABASE_KEY) or not article_boosts:
        return
    headers = build_supabase_headers(SUPABASE_KEY, content_type="application/json")
    for art_id, vel in list(article_boosts.items())[:25]:
        try:
            url = f"{SUPABASE_URL}/rest/v1/articles?id=eq.{urllib.parse.quote(art_id)}"
            data = json.dumps({"trend_velocity": round(vel, 2)}).encode("utf-8")
            req = urllib.request.Request(url, data=data, headers=headers, method="PATCH")
            urllib.request.urlopen(req, timeout=5)
        except Exception:
            pass


def _prune_trend_tables() -> None:
    """Keeps trend tables & private audit log lightweight for Supabase Free Tier (500 MB)."""
    if not SUPABASE_KEY or not is_service_role_key(SUPABASE_KEY):
        return
    headers = build_supabase_headers(SUPABASE_KEY, content_type="application/json")
    cutoff_7d = urllib.parse.quote((datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ"))
    cutoff_90d = urllib.parse.quote((datetime.now(timezone.utc) - timedelta(days=90)).strftime("%Y-%m-%dT%H:%M:%SZ"))
    targets = [
        f"{SUPABASE_URL}/rest/v1/trend_signals?published_at=lt.{cutoff_7d}",
        f"{SUPABASE_URL}/rest/v1/trend_clusters?last_updated_at=lt.{cutoff_7d}",
        f"{SUPABASE_URL}/rest/v1/intel_exposure_log?last_seen_at=lt.{cutoff_90d}",
    ]
    for url in targets:
        try:
            req = urllib.request.Request(url, headers=headers, method="DELETE")
            urllib.request.urlopen(req, timeout=6)
        except Exception:
            pass


def run_trend_pipeline(recent_articles: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    start_ts = time.time()
    now_iso = datetime.now(timezone.utc).isoformat()
    print("=" * 70)
    print("MANEKSHAW.VISION // MULTI-NICHE TREND & CORROBORATION ENGINE")
    print("=" * 70)

    georesolver = Georesolver(GAZETTEER_FILE)

    # 1. Parallel collection across clean community & indie blog sources + dark-signal sensor
    with ThreadPoolExecutor(max_workers=5) as ex:
        fut_rd = ex.submit(fetch_reddit_signals, georesolver, now_iso)
        fut_hn = ex.submit(fetch_hackernews_signals, georesolver, now_iso)
        fut_med = ex.submit(fetch_rss_trend_feeds, MEDIUM_TAG_FEEDS, "medium", "indie", georesolver, now_iso)
        fut_bsky = ex.submit(fetch_rss_trend_feeds, BLUESKY_RSS_FEEDS, "bluesky", "community", georesolver, now_iso)
        fut_4c = ex.submit(scan_4chan_text_dark_signals, now_iso)

        rd_sigs, rd_aud = fut_rd.result()
        hn_sigs, hn_aud = fut_hn.result()
        med_sigs, med_aud = fut_med.result()
        bsky_sigs, bsky_aud = fut_bsky.result()
        dark_counts, dark_aud = fut_4c.result()

    all_signals = rd_sigs + hn_sigs + med_sigs + bsky_sigs
    all_audit_rows = rd_aud + hn_aud + med_aud + bsky_aud + dark_aud

    # Precompute reference articles from Supabase (or caller)
    articles = recent_articles if recent_articles is not None else _fetch_recent_articles_from_supabase()
    article_tokens: List[Tuple[Dict[str, Any], set]] = [
        (art, set(_tokenize_topic(f"{art.get('title', '')} {art.get('summary', '')}")))
        for art in articles
    ]

    # 2. Group signals into topic buckets by hotspot / distinctive keyword overlap
    buckets: List[Dict[str, Any]] = []
    for sig in all_signals:
        sig_tokens = set(_tokenize_topic(sig["title"]))
        sig_distinct = {t for t in sig_tokens if t not in _GENERIC_GEO_TOKENS and len(t) >= 5}
        placed = False
        for b in buckets:
            shared_all = sig_tokens & b["tokens"]
            shared_distinct = sig_distinct & b["distinct_tokens"]
            same_hotspot = sig.get("related_hotspot") and sig.get("related_hotspot") == b.get("related_hotspot")
            if len(shared_distinct) >= 2 or (same_hotspot and len(shared_all) >= 2):
                b["signals"].append(sig)
                b["tokens"] |= sig_tokens
                b["distinct_tokens"] |= sig_distinct
                placed = True
                break
        if not placed:
            buckets.append(
                {
                    "lead": sig,
                    "signals": [sig],
                    "tokens": sig_tokens,
                    "distinct_tokens": sig_distinct,
                    "related_hotspot": sig.get("related_hotspot"),
                }
            )

    # 3. Correlate buckets against verified press articles & compute velocity multiplier
    avg_eng = sum(s.get("engagement_score", 10.0) for s in all_signals) / max(len(all_signals), 1)
    trend_clusters: List[Dict[str, Any]] = []
    article_boosts: Dict[str, float] = {}
    emerging_candidates: List[Dict[str, Any]] = []

    for b in buckets:
        sigs = b["signals"]
        lead = max(sigs, key=lambda s: s.get("engagement_score", 0))
        distinct_sources = sorted({s["source_name"] for s in sigs})
        distinct_platforms = sorted({s["platform"] for s in sigs})
        total_eng = sum(s.get("engagement_score", 0) for s in sigs)
        velocity = min(9.9, max(1.0, round((total_eng / max(avg_eng, 1.0)) * (1.0 + 0.35 * (len(distinct_platforms) - 1)), 2)))

        # Check dark-signal entity boost (boolean flag ONLY, never exposed URL/text)
        dark_corroborated = any(dark_counts.get(ent, 0) >= 3 for ent in b["tokens"])
        if dark_corroborated:
            velocity = min(9.9, round(velocity + 0.5, 2))

        # Match against verified Tier-1/2 press in public.articles (require distinctive entity/topic words, never generic words alone)
        best_art = None
        best_overlap = 0
        for art, art_tok in article_tokens:
            shared = b["tokens"] & art_tok
            shared_distinct = [t for t in shared if t not in _GENERIC_GEO_TOKENS and len(t) >= 5]
            if len(shared) >= 4 or (len(shared) >= 3 and len(shared_distinct) >= 2):
                score = len(shared) + len(shared_distinct)
                if score > best_overlap:
                    best_overlap = score
                    best_art = art

        merged_niches = sorted({n for s in sigs for n in s.get("niches", [])}) or ["geopolitics"]
        cluster_id = f"tr_{hash_id(_topic_key_from_text(lead['title'], lead.get('related_hotspot')))}"

        if best_art and best_overlap >= 4:
            # Matches an already confirmed article -> boost velocity & log shown_confirmed
            art_id = best_art["id"]
            article_boosts[art_id] = max(article_boosts.get(art_id, 1.0), velocity)
            trend_clusters.append(
                {
                    "id": cluster_id,
                    "title": lead["title"],
                    "summary": lead["summary"],
                    "confidence": "CONFIRMED",
                    "category": lead.get("category", "geopolitical"),
                    "severity": lead.get("severity", "medium"),
                    "niches": merged_niches,
                    "origin_type": lead.get("origin_type", "community"),
                    "velocity_multiplier": velocity,
                    "distinct_platforms": distinct_platforms,
                    "platform_count": len(distinct_sources),
                    "dark_signal_corroborated": dark_corroborated,
                    "corroborated_article_id": art_id,
                    "source_name": ", ".join(distinct_sources[:2]),
                    "canonical_url": lead["canonical_url"],
                    "coordinates": lead.get("coordinates") or [86.35, 25.06],
                    "related_hotspot": lead.get("related_hotspot"),
                    "country_code": lead.get("country_code", "GLOBAL"),
                    "region": lead.get("region", "global"),
                    "first_seen_at": lead["published_at"],
                    "last_updated_at": now_iso,
                    "expires_at": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
                }
            )
            all_audit_rows.append(
                _make_exposure_row(
                    item_key=cluster_id,
                    title=lead["title"],
                    source_name=", ".join(distinct_sources[:2]),
                    origin_type=lead.get("origin_type", "community"),
                    niches=merged_niches,
                    status="shown_confirmed",
                    decision_reason=f"Corroborates press article {art_id} (score={best_overlap}, {velocity}x velocity).",
                    velocity_multiplier=velocity,
                    safe_reference_url=lead["canonical_url"],
                    now_iso=now_iso,
                )
            )
        elif (
            (len(distinct_platforms) >= 2 or len(distinct_sources) >= 2) and velocity >= 1.25
        ) or (
            lead.get("origin_type") == "community" and velocity >= 1.4 and total_eng >= 45
        ):
            # Cross-source convergence OR strong community discussion surge not yet in Tier-1 press -> LLM hoax gate
            emerging_candidates.append(
                {
                    "id": cluster_id,
                    "title": lead["title"],
                    "summary": lead["summary"],
                    "confidence": "POSSIBILITY",
                    "category": lead.get("category", "geopolitical"),
                    "severity": lead.get("severity", "medium"),
                    "niches": merged_niches,
                    "origin_type": lead.get("origin_type", "community"),
                    "velocity_multiplier": velocity,
                    "distinct_platforms": distinct_platforms,
                    "platform_count": len(distinct_sources),
                    "dark_signal_corroborated": dark_corroborated,
                    "corroborated_article_id": None,
                    "source_name": lead["source_name"] if len(distinct_sources) == 1 else f"{lead['source_name']} (+{len(distinct_sources)-1})",
                    "canonical_url": lead["canonical_url"],
                    "coordinates": lead.get("coordinates") or [86.35, 25.06],
                    "related_hotspot": lead.get("related_hotspot"),
                    "country_code": lead.get("country_code", "GLOBAL"),
                    "region": lead.get("region", "global"),
                    "first_seen_at": lead["published_at"],
                    "last_updated_at": now_iso,
                    "expires_at": (datetime.now(timezone.utc) + timedelta(days=3)).isoformat(),
                }
            )
        else:
            # Single-source chatter -> suppressed cleanly into backend audit log
            all_audit_rows.append(
                _make_exposure_row(
                    item_key=cluster_id,
                    title=lead["title"],
                    source_name=lead["source_name"],
                    origin_type=lead.get("origin_type", "community"),
                    niches=merged_niches,
                    status="suppressed_noise",
                    decision_reason=f"Single-source chatter without cross-platform convergence ({velocity}x velocity, {len(distinct_sources)} source).",
                    velocity_multiplier=velocity,
                    safe_reference_url=lead["canonical_url"],
                    now_iso=now_iso,
                )
            )

    # 4. Run LLM gate on emerging possibilities
    verdicts = _llm_gate_emerging_candidates(emerging_candidates)
    possibilities_count = 0
    for cand in emerging_candidates:
        if verdicts.get(cand["id"], True):
            trend_clusters.append(cand)
            possibilities_count += 1
            all_audit_rows.append(
                _make_exposure_row(
                    item_key=cand["id"],
                    title=cand["title"],
                    source_name=cand["source_name"],
                    origin_type=cand["origin_type"],
                    niches=cand["niches"],
                    status="shown_possibility",
                    decision_reason=f"Cross-source emerging convergence ({cand['platform_count']} sources across {','.join(cand['distinct_platforms'])}, {cand['velocity_multiplier']}x velocity).",
                    velocity_multiplier=cand["velocity_multiplier"],
                    safe_reference_url=cand["canonical_url"],
                    now_iso=now_iso,
                )
            )
        else:
            all_audit_rows.append(
                _make_exposure_row(
                    item_key=cand["id"],
                    title=cand["title"],
                    source_name=cand["source_name"],
                    origin_type=cand["origin_type"],
                    niches=cand["niches"],
                    status="blocked_offtopic",
                    decision_reason="LLM emerging-trend gate rejected candidate as non-real-world / meme / fiction.",
                    velocity_multiplier=cand["velocity_multiplier"],
                    safe_reference_url=cand["canonical_url"],
                    now_iso=now_iso,
                )
            )

    print(
        f"Collected {len(all_signals)} clean signals -> {len(trend_clusters)} vetted clusters "
        f"({possibilities_count} emerging possibilities), {len(all_audit_rows)} backend log entries."
    )

    # Strip local-only UI helper keys before upserting into public.trend_signals
    signal_db_rows = [
        {
            "id": s["id"],
            "platform": s["platform"],
            "origin_type": s["origin_type"],
            "source_name": s["source_name"],
            "source_handle": s["source_handle"],
            "title": s["title"],
            "summary": s["summary"],
            "canonical_url": s["canonical_url"],
            "published_at": s["published_at"],
            "ingested_at": s["ingested_at"],
            "niches": s["niches"],
            "entities": s["entities"],
            "engagement_score": s["engagement_score"],
            "is_obscene_text": s["is_obscene_text"],
            "related_hotspot": s["related_hotspot"],
            "country_code": s["country_code"],
            "region": s["region"],
        }
        for s in all_signals
    ]

    if SUPABASE_KEY and is_service_role_key(SUPABASE_KEY):
        print("[DB] Persisting trend signals, clusters, and private exposure audit log...")
        if signal_db_rows:
            upsert_supabase("trend_signals", signal_db_rows[:120], on_conflict="id")
        if trend_clusters:
            upsert_supabase("trend_clusters", trend_clusters[:60], on_conflict="id")
        if all_audit_rows:
            upsert_supabase("intel_exposure_log", all_audit_rows[:150], on_conflict="id")
        _patch_article_velocities(article_boosts)
        _prune_trend_tables()
        print("[DB] Trend persistence complete.")
    else:
        print("[INFO] Service Role Key not set locally; dry-run summary complete without DB write.")

    print(f"Trend pipeline finished in {time.time() - start_ts:.2f}s.")
    return {
        "signals": len(signal_db_rows),
        "clusters": len(trend_clusters),
        "possibilities": possibilities_count,
        "audit_rows": len(all_audit_rows),
    }


if __name__ == "__main__":
    run_trend_pipeline()
