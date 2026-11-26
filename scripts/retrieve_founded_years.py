import asyncio
import csv
import html
import json
import os
import re
import time
import urllib.parse
from collections import defaultdict

import httpx
import pandas as pd
import requests
from tqdm import tqdm

INPUT_CSV = "institution_classified_LAST.csv"
CACHE_CSV = "scripts/founded_years_retrieved_cache.csv"
USER_AGENT = "AcademicInstitutionsMap/1.0 (https://zabbonat.github.io/academic-institutions-map/; mailto:diletta.abbonato@unimib.it)"
BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

EST_RE = re.compile(r"'established':\s*(\d+)")
QID_RE = re.compile(r"\b(Q\d+)\b")
WIKI_URL_RE = re.compile(r"https?://([a-z\-]+)\.wikipedia\.org/wiki/([^#?\s'\"]+)", re.IGNORECASE)
ROR_WEBSITE_RE = re.compile(r"'type':\s*'website',\s*'value':\s*'([^']+)'")

# Clean HTML quickly without heavy DOM overhead on 15k pages
SCRIPT_STYLE_RE = re.compile(r"<(script|style|noscript|svg|footer)[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")
COPYRIGHT_LINE_RE = re.compile(
    r"(?:©|&copy;|copyright|all rights reserved|tutti i diritti riservati|alle rechte vorbehalten|tous droits réservés)",
    re.IGNORECASE,
)

# High-precision multilingual founding year patterns (group 1 = 4-digit year)
FOUNDED_PATTERNS = [
    # English
    re.compile(r"\b(?:founded|established|incorporated|chartered|inaugurated|constituted|instituted|originated)\s+(?:in\s+(?:the\s+year\s+)?|on\s+[A-Za-z]+\s+\d{1,2},?\s+|on\s+\d{1,2}\s+[A-Za-z]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"(?:^|[\s,(|•\-—])(?:Est\.|EST\.|Established)\s*:?\s*([12]\d{3})\b"),
    re.compile(r"\b(?:opened|created|launched|formed)\s+(?:its\s+doors\s+)?in\s+([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:dating|dates)\s+back\s+to\s+([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:year\s+of\s+(?:establishment|foundation|incorporation)|year\s+founded)\s*:?\s*([12]\d{3})\b", re.IGNORECASE),
    # German
    re.compile(r"\b(?:gegründet|gegruendet|errichtet|eröffnet|eroeffnet|gestiftet)\s+(?:im\s+Jahr(?:e)?\s+|anno\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b([12]\d{3})\s+(?:gegründet|gegruendet|eröffnet|errichtet)\b", re.IGNORECASE),
    re.compile(r"\bGründung(?:sjahr)?\s*:?\s*([12]\d{3})\b", re.IGNORECASE),
    # French
    re.compile(r"\b(?:fondé[es]?|créé[es]?|établi[es]?|inauguré[es]?)\s+(?:en\s+|dans\s+l['’]année\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:année\s+de\s+(?:fondation|création))\s*:?\s*([12]\d{3})\b", re.IGNORECASE),
    # Italian
    re.compile(r"\b(?:fondat[oaie]|istituit[oaie]|costituit[oaie]|inaugurat[oaie])\s+(?:nel\s+|nell['’]anno\s+|il\s+\d{1,2}\s+[a-zàèìòù]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\banno\s+di\s+(?:fondazione|costituzione|istituzione)\s*:?\s*([12]\d{3})\b", re.IGNORECASE),
    # Spanish & Portuguese
    re.compile(r"\b(?:fundad[oa]s?|establecid[oa]s?|cread[oa]s?|constitu[ií]d[oa]s?|inaugurad[oa]s?)\s+(?:en\s+|em\s+|en\s+el\s+año\s+|no\s+ano\s+de\s+|el\s+\d{1,2}\s+de\s+\w+\s+de\s+)?([12]\d{3})\b", re.IGNORECASE),
    # Dutch
    re.compile(r"\b(?:opgericht|gesticht)\s+(?:in\s+|in\s+het\s+jaar\s+)?([12]\d{3})\b", re.IGNORECASE),
    # Czech / Slovak / Polish
    re.compile(r"\b(?:založen[aoy]?|zřízen[aoy]?|ustanoven[aoy]?)\s+(?:v\s+roce\s+|roku\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:założon[ayoe]|utworzon[ayoe]|powołan[ayoe]|powstał[ao]?)\s+(?:w\s+roku\s+|w\s+)?([12]\d{3})\b", re.IGNORECASE),
    # Nordic (SE / NO / DK)
    re.compile(r"\b(?:grundad(?:es)?|etablerad(?:es)?|stiftad|opprettet|grunnlagt|etablert|stiftet|grundlagt)\s+(?:i\s+|år\s+)?([12]\d{3})\b", re.IGNORECASE),
    # Russian
    re.compile(r"\b(?:основан[аоы]?|создан[аоы]?|образован[аоы]?)\s+(?:в\s+)?([12]\d{3})\s*(?:г\.|году)?\b", re.IGNORECASE),
    # Chinese / Japanese / Korean
    re.compile(r"(?:始建于|创建于|创立于|成立于|建院于|建校于|創設于|創立於|設立於|成立於)\s*([12]\d{3})\s*年?"),
    re.compile(r"([12]\d{3})\s*年\s*(?:に|\d{1,2}月\s*(?:に)?)?(?:創設|創立|設立|開院|開学|建校|創建|開設)"),
    re.compile(r"(?:創立|設立|創設)\s*[：:]?\s*([12]\d{3})\s*年"),
    re.compile(r"([12]\d{3})\s*년\s*(?:\d{1,2}\s*월\s*)?(?:에\s*)?(?:설립|창립|개원|개교)"),
]

INFOBOX_KEY_RE = re.compile(
    r"\|\s*(?:established|founded|founded_date|formation|opened|inaugurated|created|"
    r"gründung|gründungsdatum|fondation|création|fondazione|istituzione|fundación|fundação|"
    r"opgericht|założenie|založení|설립|設立|創立)\s*=\s*([^\n|]{1,120})",
    re.IGNORECASE,
)
YEAR_4_RE = re.compile(r"\b(1\d{3}|20[0-2]\d|[5-9]\d{2})\b")

ABOUT_HREF_RE = re.compile(
    r'href=["\']([^"\'#]+?(?:about|history|our-history|who-we-are|chi-siamo|storia|'
    r'ueber-uns|uber-uns|geschichte|a-propos|histoire|historia|quem-somos|o-nas|overview|profile)[^"\'#]*)["\']',
    re.IGNORECASE,
)
SKIP_EXT_RE = re.compile(r"\.(?:pdf|zip|rar|gz|doc|docx|xls|xlsx|ppt|pptx|jpg|jpeg|png|gif|svg|mp4|mp3|xml|json)$", re.IGNORECASE)


def valid_year(y):
    return 500 <= y <= 2025


def extract_year_from_wikidata_claims(claims):
    if not isinstance(claims, dict):
        return None
    for prop in ("P571", "P1619"):
        snaks = claims.get(prop, [])
        years = []
        for stmt in snaks:
            mainsnak = stmt.get("mainsnak", {})
            if mainsnak.get("snaktype") != "value":
                continue
            val = mainsnak.get("datavalue", {}).get("value", {})
            if not isinstance(val, dict):
                continue
            prec = val.get("precision", 0)
            t_str = val.get("time", "")
            if prec >= 9 and isinstance(t_str, str) and t_str.startswith("+"):
                m = re.match(r"\+0*(\d{3,4})-", t_str)
                if m:
                    yr = int(m.group(1))
                    if valid_year(yr):
                        years.append(yr)
        if years:
            return min(years)
    return None


def extract_year_from_text(text):
    if not text:
        return None
    # Strip obvious copyright lines first
    cleaned_lines = []
    for line in text.splitlines():
        if len(line) < 160 and COPYRIGHT_LINE_RE.search(line):
            continue
        cleaned_lines.append(line)
    cleaned = "\n".join(cleaned_lines)

    candidates = []
    for pat in FOUNDED_PATTERNS:
        for m in pat.finditer(cleaned):
            yr = int(m.group(1))
            if 1000 <= yr <= 2025:
                # Guard against ISO 9001 / 14001 / 27001 false matches (none start with 1 or 20 except 14001 which is 5 digits)
                ctx_start = max(0, m.start() - 25)
                snippet = cleaned[ctx_start : m.end() + 15].lower()
                if "iso " in snippet or "cookie" in snippet:
                    continue
                candidates.append(yr)
    if candidates:
        # Earliest explicit founding mention on the page is typically the original founding year
        return min(candidates)
    return None


def html_to_clean_text(raw_html):
    no_scripts = SCRIPT_STYLE_RE.sub(" ", raw_html)
    # Preserve line breaks on block tags
    spaced = re.sub(r"</?(?:p|div|li|br|h[1-6]|tr|td|section|article|header)[^>]*>", "\n", no_scripts, flags=re.IGNORECASE)
    stripped = TAG_RE.sub(" ", spaced)
    unescaped = html.unescape(stripped)
    lines = [WS_RE.sub(" ", ln).strip() for ln in unescaped.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def find_about_url(raw_html, base_url):
    try:
        parsed_base = urllib.parse.urlparse(base_url)
        base_host = parsed_base.netloc.lower().lstrip("www.")
    except Exception:
        return None

    for m in ABOUT_HREF_RE.finditer(raw_html[:120000]):
        href = html.unescape(m.group(1).strip())
        if href.startswith(("mailto:", "javascript:", "tel:")):
            continue
        full = urllib.parse.urljoin(base_url, href)
        if SKIP_EXT_RE.search(full.split("?")[0]):
            continue
        p = urllib.parse.urlparse(full)
        host = p.netloc.lower().lstrip("www.")
        if p.scheme in ("http", "https") and (host == base_host or host.endswith("." + base_host)):
            if full.rstrip("/") != base_url.rstrip("/"):
                return full
    return None


def save_cache(found_dict):
    os.makedirs(os.path.dirname(CACHE_CSV), exist_ok=True)
    with open(CACHE_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "founded_year", "founded_year_source"])
        for k, (yr, src) in found_dict.items():
            w.writerow([k, yr, src])


def load_cache():
    res = {}
    if os.path.exists(CACHE_CSV):
        with open(CACHE_CSV, "r", encoding="utf-8") as f:
            r = csv.DictReader(f)
            for row in r:
                try:
                    res[row["id"]] = (int(row["founded_year"]), row["founded_year_source"])
                except Exception:
                    pass
    return res


def run_wikidata_stage(targets, found):
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})

    # 1A. Direct Q-ID lookup via wbgetentities (batches of 50)
    qid_to_ids = defaultdict(list)
    for item in targets:
        if item["id"] not in found and item["qid"]:
            qid_to_ids[item["qid"]].append(item["id"])

    qids = list(qid_to_ids.keys())
    print(f"[Stage 1A] Querying Wikidata wbgetentities for {len(qids)} Q-IDs...")
    for i in tqdm(range(0, len(qids), 50), desc="Wikidata Q-IDs"):
        batch = qids[i : i + 50]
        try:
            resp = session.get(
                "https://www.wikidata.org/w/api.php",
                params={
                    "action": "wbgetentities",
                    "ids": "|".join(batch),
                    "props": "claims",
                    "format": "json",
                },
                timeout=20,
            )
            if resp.status_code == 200:
                entities = resp.json().get("entities", {})
                for qid, ent in entities.items():
                    yr = extract_year_from_wikidata_claims(ent.get("claims", {}))
                    if yr:
                        for row_id in qid_to_ids[qid]:
                            found[row_id] = (yr, "wikidata")
        except Exception as e:
            print(f"  WARN wbgetentities batch {i}: {e}")
            time.sleep(1)

    print(f"  -> Found after Stage 1A: {len(found)}")

    # 1B. Wikidata SPARQL lookup by ROR ID (P6782) for remaining targets
    ror_to_ids = defaultdict(list)
    for item in targets:
        if item["id"] not in found and item["ror"]:
            ror_to_ids[item["ror"]].append(item["id"])

    rors = list(ror_to_ids.keys())
    print(f"[Stage 1B] Querying Wikidata SPARQL by ROR ID (P6782) for {len(rors)} institutions...")
    for i in tqdm(range(0, len(rors), 250), desc="Wikidata SPARQL ROR"):
        batch = rors[i : i + 250]
        values_str = " ".join(f'"{r}"' for r in batch)
        sparql = f"""
        SELECT ?ror ?time ?prec WHERE {{
          VALUES ?ror {{ {values_str} }}
          ?item wdt:P6782 ?ror .
          {{ ?item p:P571/psv:P571 [ wikibase:timeValue ?time ; wikibase:timePrecision ?prec ] . }}
          UNION
          {{ ?item p:P1619/psv:P1619 [ wikibase:timeValue ?time ; wikibase:timePrecision ?prec ] . }}
          FILTER(?prec >= 9)
        }}
        """
        try:
            resp = session.post(
                "https://query.wikidata.org/sparql",
                data={"query": sparql, "format": "json"},
                headers={"Accept": "application/sparql-results+json"},
                timeout=30,
            )
            if resp.status_code == 200:
                bindings = resp.json().get("results", {}).get("bindings", [])
                by_ror = defaultdict(list)
                for b in bindings:
                    r_val = b["ror"]["value"]
                    t_val = b["time"]["value"]
                    m = re.match(r"^\+?0*(\d{3,4})-", t_val)
                    if m:
                        yr = int(m.group(1))
                        if valid_year(yr):
                            by_ror[r_val].append(yr)
                for r_val, yrs in by_ror.items():
                    yr = min(yrs)
                    for row_id in ror_to_ids[r_val]:
                        found[row_id] = (yr, "wikidata")
            elif resp.status_code == 429:
                time.sleep(5)
        except Exception as e:
            print(f"  WARN SPARQL batch {i}: {e}")
            time.sleep(1)

    print(f"  -> Found after Stage 1B: {len(found)}")

    # 1C. Resolve remaining Wikipedia URLs -> Wikidata sitelinks -> P571
    by_lang = defaultdict(dict)
    for item in targets:
        if item["id"] not in found and item["wiki_lang"] and item["wiki_title"]:
            by_lang[item["wiki_lang"]][item["wiki_title"]] = item["id"]

    print(f"[Stage 1C] Resolving Wikipedia sitelinks on Wikidata across {len(by_lang)} languages...")
    for lang, title_map in by_lang.items():
        site = f"{lang.replace('-', '_')}wiki"
        titles = list(title_map.keys())
        for i in range(0, len(titles), 50):
            batch = titles[i : i + 50]
            try:
                resp = session.get(
                    "https://www.wikidata.org/w/api.php",
                    params={
                        "action": "wbgetentities",
                        "sites": site,
                        "titles": "|".join(batch),
                        "normalize": "1",
                        "props": "claims|sitelinks",
                        "format": "json",
                    },
                    timeout=20,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    norm_map = {n["to"]: n["from"] for n in data.get("normalized", [])}
                    for _, ent in data.get("entities", {}).items():
                        yr = extract_year_from_wikidata_claims(ent.get("claims", {}))
                        if not yr:
                            continue
                        sl = ent.get("sitelinks", {}).get(site, {}).get("title")
                        if sl:
                            orig = norm_map.get(sl, sl)
                            for cand_t in (sl, orig, sl.replace(" ", "_"), orig.replace(" ", "_")):
                                if cand_t in title_map:
                                    found[title_map[cand_t]] = (yr, "wikidata")
            except Exception:
                pass

    print(f"  -> Found after Stage 1C: {len(found)}")
    save_cache(found)


def parse_wiki_wikitext_and_extract(wikitext, extract_text):
    if wikitext:
        for m in INFOBOX_KEY_RE.finditer(wikitext):
            val = m.group(1)
            ym = YEAR_4_RE.search(val)
            if ym:
                yr = int(ym.group(1))
                if valid_year(yr):
                    return yr
    if extract_text:
        yr = extract_year_from_text(extract_text[:1200])
        if yr:
            return yr
    return None


def run_wikipedia_stage(targets, found):
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})

    # First check cached wikipedia_page text in CSV
    for item in targets:
        if item["id"] not in found and item["wiki_text"]:
            yr = extract_year_from_text(item["wiki_text"][:1500])
            if yr:
                found[item["id"]] = (yr, "wikipedia")

    # Fetch infobox + lead extract via MediaWiki API for remaining Wikipedia URLs
    by_lang = defaultdict(dict)
    for item in targets:
        if item["id"] not in found and item["wiki_lang"] and item["wiki_title"]:
            by_lang[item["wiki_lang"]][item["wiki_title"]] = item["id"]

    total_rem_wiki = sum(len(v) for v in by_lang.values())
    print(f"[Stage 2] Querying Wikipedia infoboxes/extracts for {total_rem_wiki} remaining articles...")
    for lang, title_map in by_lang.items():
        titles = list(title_map.keys())
        api_url = f"https://{lang}.wikipedia.org/w/api.php"
        for i in range(0, len(titles), 25):
            batch = titles[i : i + 25]
            try:
                resp = session.get(
                    api_url,
                    params={
                        "action": "query",
                        "prop": "revisions|extracts",
                        "rvprop": "content",
                        "rvsection": "0",
                        "rvslots": "main",
                        "exintro": "1",
                        "explaintext": "1",
                        "redirects": "1",
                        "titles": "|".join(batch),
                        "format": "json",
                    },
                    timeout=20,
                )
                if resp.status_code != 200:
                    continue
                q = resp.json().get("query", {})
                back_map = {}
                for n in q.get("normalized", []):
                    back_map[n["to"]] = n["from"]
                for r in q.get("redirects", []):
                    src = back_map.get(r["from"], r["from"])
                    back_map[r["to"]] = src

                for _, page in q.get("pages", {}).items():
                    title = page.get("title", "")
                    orig = back_map.get(title, title)
                    wikitext = ""
                    revs = page.get("revisions", [])
                    if revs:
                        wikitext = revs[0].get("slots", {}).get("main", {}).get("*", "") or revs[0].get("*", "")
                    extract_txt = page.get("extract", "")
                    yr = parse_wiki_wikitext_and_extract(wikitext, extract_txt)
                    if yr:
                        for k in (title, orig, title.replace(" ", "_"), orig.replace(" ", "_")):
                            if k in title_map:
                                found[title_map[k]] = (yr, "wikipedia")
            except Exception:
                pass

    print(f"  -> Found after Stage 2 (Wikipedia): {len(found)}")
    save_cache(found)


async def fetch_html_limited(client, url):
    try:
        async with client.stream("GET", url) as resp:
            if resp.status_code >= 400:
                return None, None
            ctype = resp.headers.get("content-type", "").lower()
            if ctype and ("html" not in ctype and "text" not in ctype and "xml" not in ctype):
                return None, None
            chunks = []
            size = 0
            async for chunk in resp.aiter_bytes():
                chunks.append(chunk)
                size += len(chunk)
                if size >= 220_000:
                    break
            raw_bytes = b"".join(chunks)
            enc = resp.encoding or "utf-8"
            try:
                text = raw_bytes.decode(enc, errors="replace")
            except LookupError:
                text = raw_bytes.decode("utf-8", errors="replace")
            return text, str(resp.url)
    except Exception:
        return None, None


async def run_homepage_stage(targets, found):
    todo = [item for item in targets if item["id"] not in found and item["homepage"]]
    print(f"[Stage 3] Scanning {len(todo)} official homepages (+ About/History pages) asynchronously...")
    if not todo:
        return

    sem = asyncio.Semaphore(100)
    limits = httpx.Limits(max_connections=120, max_keepalive_connections=40)
    timeout = httpx.Timeout(7.5, connect=4.0)

    processed = 0
    newly_found = 0
    pbar = tqdm(total=len(todo), desc="Homepages")

    async with httpx.AsyncClient(
        follow_redirects=True,
        verify=False,
        limits=limits,
        timeout=timeout,
        headers={"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9,it;q=0.8,de;q=0.7,fr;q=0.7"},
    ) as client:

        async def worker(item):
            nonlocal processed, newly_found
            url = item["homepage"].strip()
            if not url.startswith(("http://", "https://")):
                url = "http://" + url
            if SKIP_EXT_RE.search(url.split("?")[0]):
                pbar.update(1)
                return

            async with sem:
                try:
                    raw_html, final_url = await asyncio.wait_for(fetch_html_limited(client, url), timeout=10.0)
                except asyncio.TimeoutError:
                    raw_html, final_url = None, None
                yr = None
                if raw_html:
                    txt = html_to_clean_text(raw_html)
                    yr = extract_year_from_text(txt)
                    if not yr:
                        about_url = find_about_url(raw_html, final_url or url)
                        if about_url:
                            try:
                                about_html, _ = await asyncio.wait_for(fetch_html_limited(client, about_url), timeout=9.0)
                            except asyncio.TimeoutError:
                                about_html = None
                            if about_html:
                                yr = extract_year_from_text(html_to_clean_text(about_html))

                if yr:
                    found[item["id"]] = (yr, "homepage")
                    newly_found += 1

                processed += 1
                pbar.update(1)
                if processed % 1000 == 0:
                    pbar.set_postfix(found_homepages=newly_found, total_found=len(found))
                    save_cache(found)

        await asyncio.gather(*(worker(it) for it in todo))

    pbar.close()
    save_cache(found)
    print(f"  -> Found on homepages: {newly_found} (Total recovered across all stages: {len(found)})")


def update_master_csv(found):
    print(f"Updating {INPUT_CSV} with founded_year and founded_year_source...")
    temp_out = INPUT_CSV + ".tmp"
    first = True
    ror_count = 0
    rec_counts = defaultdict(int)

    for chunk in tqdm(pd.read_csv(INPUT_CSV, chunksize=10000, dtype=str, keep_default_na=False), total=12, desc="Writing CSV"):
        f_years = []
        f_sources = []
        for row_id, ror_info in zip(chunk["id"], chunk["ror_info"]):
            yr_str = ""
            src_str = ""
            if ror_info and "'established':" in ror_info:
                m = EST_RE.search(ror_info)
                if m:
                    yr = int(m.group(1))
                    if valid_year(yr):
                        yr_str = str(yr)
                        src_str = "ror"
                        ror_count += 1
            if not yr_str and row_id in found:
                yr, src = found[row_id]
                yr_str = str(yr)
                src_str = src
                rec_counts[src] += 1
            f_years.append(yr_str)
            f_sources.append(src_str)

        chunk["founded_year"] = f_years
        chunk["founded_year_source"] = f_sources
        chunk.to_csv(temp_out, mode="w" if first else "a", header=first, index=False)
        first = False

    os.replace(temp_out, INPUT_CSV)
    print(f"Updated {INPUT_CSV} successfully!")
    print(f"  ROR official: {ror_count}")
    for k, v in rec_counts.items():
        print(f"  Recovered via {k}: {v}")


def main():
    print("Loading undated institutions from", INPUT_CSV)
    usecols = ["id", "ror_id", "ror_info", "ids", "wikipedia_url", "wikipedia_page", "homepage_url"]
    df = pd.read_csv(INPUT_CSV, usecols=usecols, dtype=str, keep_default_na=False)

    targets = []
    for row in df.itertuples(index=False):
        ror_info = row.ror_info
        if ror_info and "'established':" in ror_info:
            m = EST_RE.search(ror_info)
            if m and valid_year(int(m.group(1))):
                continue

        # Clean ROR ID
        ror_clean = row.ror_id.split("/")[-1].strip() if row.ror_id else ""

        # Extract Wikidata Q-ID
        qid = None
        if ror_info and "wikidata" in ror_info.lower():
            # Find QID near wikidata external_id
            idx = ror_info.lower().find("wikidata")
            window = ror_info[max(0, idx - 160) : idx + 160]
            qm = QID_RE.search(window)
            if qm:
                qid = qm.group(1)
        if not qid and row.ids and "wikidata" in row.ids.lower():
            qm = QID_RE.search(row.ids)
            if qm:
                qid = qm.group(1)

        # Extract Wikipedia lang + title
        wiki_lang, wiki_title = None, None
        w_url = row.wikipedia_url
        if not w_url and ror_info and "wikipedia.org/wiki/" in ror_info:
            wm0 = WIKI_URL_RE.search(ror_info)
            if wm0:
                w_url = wm0.group(0)
        if w_url:
            wm = WIKI_URL_RE.search(w_url)
            if wm:
                wiki_lang = wm.group(1).lower()
                wiki_title = urllib.parse.unquote(wm.group(2)).strip()

        # Extract Homepage
        hp = row.homepage_url.strip()
        if not hp and ror_info and "'website'" in ror_info:
            hm = ROR_WEBSITE_RE.search(ror_info)
            if hm:
                hp = hm.group(1).strip()

        targets.append({
            "id": row.id,
            "ror": ror_clean,
            "qid": qid,
            "wiki_lang": wiki_lang,
            "wiki_title": wiki_title,
            "wiki_text": row.wikipedia_page if row.wikipedia_page else "",
            "homepage": hp,
        })

    print(f"Total institutions missing ROR established year: {len(targets)}")
    found = load_cache()
    if found:
        print(f"Loaded {len(found)} previously cached results from {CACHE_CSV}")

    run_wikidata_stage(targets, found)
    run_wikipedia_stage(targets, found)
    asyncio.run(run_homepage_stage(targets, found))
    update_master_csv(found)


if __name__ == "__main__":
    main()
