import ast
import csv
import os
import random
import re
import time
import urllib.parse
import warnings
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed

import pandas as pd
import requests
from ddgs import DDGS
from tqdm import tqdm

warnings.filterwarnings("ignore")

INPUT_CSV = "institution_classified_LAST.csv"
CACHE_CSV = "scripts/founded_years_phase2b_cache.csv"
USER_AGENT = "AcademicInstitutionsMap/1.0 (https://zabbonat.github.io/academic-institutions-map/; mailto:diletta.abbonato@unimib.it)"

WIKI_URL_RE = re.compile(r"https?://([a-z\-]+)\.wikipedia\.org/wiki/([^#?\s'\"]+)", re.IGNORECASE)
REF_TAG_RE = re.compile(r"<ref[^>]*>.*?</ref>|<ref[^/>]*/>", re.IGNORECASE | re.DOTALL)
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
YEAR_4_RE = re.compile(r"\b(1[0-9]{3}|20[0-2][0-9]|[5-9][0-9]{2})\b")

# Wikipedia category patterns (apply strictly to the subject of the article)
CAT_YEAR_PATTERNS = [
    re.compile(r"(?:established|founded|created|formed|opened|disestablished)\s+in\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\b(\d{4})\s+establishments\b", re.IGNORECASE),
    re.compile(r"\bGegründet\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bfondé[es]?\s+en\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bcréé[es]?\s+en\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bfondat[oaie]\s+nel\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bcostituit[oaie]\s+nel\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bfundad[oa]s?\s+en\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bfundad[oa]s?\s+em\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\bopgericht\s+in\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"(\d{4})年設立|(\d{4})年創立|(\d{4})年成立|(\d{4})年建立"),
]

INFOBOX_KEY_RE = re.compile(
    r"^\s*\|\s*(?:established|established_date|founded|founded_date|formation|formed|formed1|"
    r"opened|inaugurated|created|chartered|date|"
    r"gründung|gründungsdatum|fondation|création|fondazione|istituzione|costituzione|"
    r"fundación|fundação|opgericht|założenie|založení|创办时间|成立时间|創立|設立)\s*=\s*(.+)$",
    re.IGNORECASE | re.MULTILINE,
)

# Passive-voice / subject-oriented founding prose (avoids active "X founded Y in YYYY")
PASSIVE_PROSE_PATTERNS = [
    re.compile(r"\b(?:was|were|is)\s+(?:originally\s+|first\s+|formally\s+|officially\s+)?(?:founded|established|incorporated|chartered|inaugurated|constituted|instituted|created|formed|opened)\s+(?:in\s+(?:the\s+year\s+)?|on\s+[A-Za-z]+\s+\d{1,2},?\s+|on\s+\d{1,2}\s+[A-Za-z]+\s+|as\s+[^.,;]{3,60}?\s+in\s+)([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"(?:^|[.!?]\s+)(?:Founded|Established|Incorporated|Chartered|Opened|Created|Formed)\s+(?:in\s+|on\s+[A-Za-z]+\s+\d{1,2},?\s+)([12]\d{3})\b"),
    re.compile(r"\b(?:origins?\s+(?:date|go)\s+back\s+to|dates?\s+back\s+to|traces?\s+its\s+(?:roots|origins|history)\s+(?:back\s+)?to)\s+([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:fu|venne|è\s+stat[oa])\s+(?:fondat[oa]|istituit[oa]|costituit[oa]|inaugurat[oa])\s+(?:nel\s+|il\s+\d{1,2}\s+[a-zàèìòù]+\s+)([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:fondat[oaie]|istituit[oaie]|costituit[oaie])\s+nel\s+([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:a\s+été\s+|est\s+|fut\s+)?(?:fondé[es]?|créé[es]?|inauguré[es]?)\s+(?:en\s+|le\s+\d{1,2}\s+[a-zéû]+\s+)([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\bwurde\s+(?:im\s+Jahr(?:e)?\s+)?([12]\d{3})\s+(?:[^\n.]{0,40}?\s+)?(?:gegründet|errichtet|eröffnet)\b", re.IGNORECASE),
    re.compile(r"\b(?:gegründet|errichtet|eröffnet)\s+(?:wurde\s+[^\n.]{0,30}?\s+)?(?:im\s+Jahr(?:e)?\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:fue\s+|foi\s+)?(?:fundad[oa]s?|cread[oa]s?|establecid[oa]s?|inaugurad[oa]s?)\s+(?:en\s+|em\s+|el\s+\d{1,2}\s+de\s+\w+\s+de\s+)([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"(?:始建于|创建于|创立于|成立于|建院于|建校于|創立於|設立於|成立於)\s*([12]\d{3})\s*年?"),
    re.compile(r"([12]\d{3})\s*年\s*(?:に|\d{1,2}月\s*(?:に)?)?(?:創設|創立|設立|開院|開学|建校|成立)"),
]

SNIPPET_PATTERNS = PASSIVE_PROSE_PATTERNS + [
    re.compile(r"\b(?:founded|established|incorporated|chartered|opened)\s+in\s+([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:Founded|Established|Incorporated|Year\s+Founded|Formation|Ruling\s+Year|Date\s+of\s+Incorporation)\s*[:·•,\-|]\s*(?:[A-Za-z]+\s+\d{1,2},?\s+|\d{1,2}\s+[A-Za-z]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"(?:^|[\s,(|•\-—])(?:Est\.|EST\.)\s*:?\s*([12]\d{3})\b"),
]

CC_TO_LANG = {
    "IT": "it", "FR": "fr", "DE": "de", "AT": "de", "CH": "de",
    "ES": "es", "MX": "es", "CU": "es", "AR": "es", "CO": "es", "CL": "es", "PE": "es",
    "PT": "pt", "BR": "pt", "NL": "nl", "BE": "fr", "PL": "pl", "CZ": "cs",
    "CN": "zh", "TW": "zh", "JP": "ja", "RU": "ru", "SE": "sv", "NO": "no", "DK": "da", "KR": "ko",
}

LOCAL_FOUNDED_KW = {
    "IT": "fondato", "FR": "fondé", "DE": "gegründet", "AT": "gegründet",
    "ES": "fundado", "MX": "fundado", "CU": "fundada", "AR": "fundada",
    "PT": "fundado", "BR": "fundado", "NL": "opgericht", "PL": "założony", "CZ": "založen",
}

# Wikidata P31 classes that must NEVER match an academic/research/medical/company/government institution
FORBIDDEN_P31 = {
    "Q5",         # human
    "Q928830",    # metro station
    "Q55488",     # railway station
    "Q719456",    # tram stop
    "Q34442",     # road
    "Q79007",     # street
    "Q11862829",  # academic discipline
    "Q4936952",   # anatomical structure
    "Q12136",     # disease
    "Q30612",     # clinical trial
    "Q5633421",   # scientific journal
    "Q732577",    # publication
    "Q16521",     # taxon
    "Q4167410",   # Wikimedia disambiguation page
    "Q13406463",  # Wikimedia list article
}

SHARED_PORTAL_DOMAINS = {
    "cnrs.fr", "inserm.fr", "csiro.au", "nih.gov", "nhs.uk", "cdc.gov", "usda.gov",
    "europa.eu", "gov.uk", "gouv.fr", "admin.ch", "mpg.de", "fraunhofer.de", "helmholtz.de",
    "ird.fr", "inrae.fr", "cea.fr", "conicet.gov.ar", "csic.es", "cnr.it",
}

PAREN_COUNTRY_RE = re.compile(r"\s*\([^)]+\)\s*$")
STOPWORDS = {
    "the", "of", "and", "for", "in", "at", "on", "to", "by", "with",
    "de", "la", "le", "les", "des", "du", "et", "und", "für", "fur", "der", "die", "das", "von",
    "di", "del", "della", "dei", "degli", "delle", "da", "ed", "el", "los", "las", "em", "do", "dos", "das",
    "inc", "ltd", "llc", "gmbh", "corp", "corporation", "company", "co", "ag", "sa", "spa", "srl", "bv", "plc",
}
GENERIC_HEAD_WORDS = {
    "department", "division", "section", "unit", "center", "centre", "institute", "institut",
    "istituto", "laboratoire", "laboratory", "hospital", "clinic", "clinics", "school", "college",
    "faculty", "ministry", "agency", "bureau", "office", "foundation", "association", "society",
    "general", "memorial", "presbyterian", "methodist", "saint", "st", "university", "national",
    "regional", "central", "research", "science", "sciences", "technology", "medical", "health",
    "deleted", "unknown",
}


def valid_year(y):
    return 500 <= y <= 2025


def clean_inst_name(name):
    return PAREN_COUNTRY_RE.sub("", name).strip()


def norm_title(s):
    s = re.sub(r"[,\-–—'’.\"()]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def sig_tokens(name):
    toks = [t.lower() for t in re.findall(r"[A-Za-zÀ-ÿ0-9]{3,}", name)]
    flt = [t for t in toks if t not in STOPWORDS]
    return flt if flt else toks


def is_generic_name(cname, tokens):
    low = cname.lower()
    if "deleted institution" in low or len(cname) < 5:
        return True
    non_generic = [t for t in tokens if t not in GENERIC_HEAD_WORDS]
    if len(non_generic) == 0:
        return True
    if len(tokens) == 1:
        return len(cname) < 7
    return len(non_generic) <= 1 and len(tokens) <= 3


def extract_year_from_wiki_page(categories, wikitext, full_extract):
    # 1. Categories (most reliable, strictly about the article subject)
    if categories:
        cat_years = []
        for c in categories:
            c_title = c.get("title", "") if isinstance(c, dict) else str(c)
            if "disestablished" in c_title.lower():
                continue
            for pat in CAT_YEAR_PATTERNS:
                m = pat.search(c_title)
                if m:
                    yr_str = next((g for g in m.groups() if g), None)
                    if yr_str:
                        yr = int(yr_str)
                        if valid_year(yr):
                            cat_years.append(yr)
        if cat_years:
            return min(cat_years)

    # 2. Infobox (with <ref> and comments stripped)
    if wikitext:
        clean_wt = HTML_COMMENT_RE.sub("", REF_TAG_RE.sub("", wikitext[:15000]))
        for m in INFOBOX_KEY_RE.finditer(clean_wt):
            val = m.group(1)[:140]
            ym = YEAR_4_RE.search(val)
            if ym:
                yr = int(ym.group(1))
                if valid_year(yr):
                    return yr

    # 3. Passive founding prose in lead + History section
    if full_extract:
        # Prioritize lead (first 1500 chars) + any History section
        sections = [full_extract[:1800]]
        hist_m = re.search(
            r"==\s*(?:History|Storia|Histoire|Geschichte|Historia|História|Geschiedenis|Historie)\s*==(.{1,4000})",
            full_extract,
            re.IGNORECASE | re.DOTALL,
        )
        if hist_m:
            sections.append(hist_m.group(1))

        for sec in sections:
            years = []
            for pat in PASSIVE_PROSE_PATTERNS:
                for m in pat.finditer(sec):
                    yr = int(m.group(1))
                    if valid_year(yr):
                        years.append(yr)
            if years:
                return min(years)

    return None


def run_phase1_linked_wikipedia(df_undated, found):
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})

    by_lang = defaultdict(dict)
    for row in df_undated.itertuples(index=False):
        if row.id in found:
            continue
        w_url = row.wikipedia_url
        if not w_url and row.ror_info and "wikipedia.org/wiki/" in row.ror_info:
            m0 = WIKI_URL_RE.search(row.ror_info)
            if m0:
                w_url = m0.group(0)
        if w_url:
            m = WIKI_URL_RE.search(w_url)
            if m:
                lang = m.group(1).lower()
                title = urllib.parse.unquote(m.group(2)).replace("_", " ").strip()
                by_lang[lang][title] = row.id

    total_linked = sum(len(v) for v in by_lang.values())
    print(f"[Phase 1] Deep-scanning {total_linked} linked Wikipedia articles (categories + full infobox + History section)...")

    p1_hits = 0
    for lang, title_map in by_lang.items():
        titles = list(title_map.keys())
        api_url = f"https://{lang}.wikipedia.org/w/api.php"
        for i in tqdm(range(0, len(titles), 15), desc=f"Wiki {lang}"):
            batch = titles[i : i + 15]
            try:
                resp = session.get(
                    api_url,
                    params={
                        "action": "query",
                        "prop": "categories|revisions|extracts",
                        "cllimit": "max",
                        "rvprop": "content",
                        "rvsection": "0",
                        "rvslots": "main",
                        "explaintext": "1",
                        "redirects": "1",
                        "titles": "|".join(batch),
                        "format": "json",
                    },
                    timeout=25,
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
                    if "missing" in page:
                        continue
                    title = page.get("title", "")
                    orig = back_map.get(title, title)
                    cats = page.get("categories", [])
                    revs = page.get("revisions", [])
                    wt = (revs[0].get("slots", {}).get("main", {}).get("*", "") if revs else "") or ""
                    ext = page.get("extract", "") or ""
                    yr = extract_year_from_wiki_page(cats, wt, ext)
                    if yr:
                        for cand in (title, orig):
                            if cand in title_map and title_map[cand] not in found:
                                found[title_map[cand]] = (yr, "wikipedia")
                                p1_hits += 1
            except Exception as e:
                print(f"  WARN Phase 1 batch ({lang}): {e}")

    print(f"  -> Phase 1 recovered {p1_hits} additional Wikipedia founding years!")


def parse_wikidata_claims_and_check(ent, item_host):
    claims = ent.get("claims", {})
    if not isinstance(claims, dict):
        return False, False, None

    # Check P31 forbidden types
    for st in claims.get("P31", []):
        qid = st.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id")
        if qid in FORBIDDEN_P31:
            return True, False, None

    # Check P856 official website match
    wd_domain_match = False
    if item_host and item_host not in SHARED_PORTAL_DOMAINS:
        for st in claims.get("P856", []):
            u = st.get("mainsnak", {}).get("datavalue", {}).get("value", "")
            if isinstance(u, str) and item_host in u.lower():
                wd_domain_match = True
                break

    # Extract P571 / P1619 year
    yr = None
    for prop in ("P571", "P1619"):
        yrs = []
        for st in claims.get(prop, []):
            ms = st.get("mainsnak", {})
            if ms.get("snaktype") != "value":
                continue
            v = ms.get("datavalue", {}).get("value", {})
            if isinstance(v, dict) and v.get("precision", 0) >= 9 and str(v.get("time", "")).startswith("+"):
                m = re.match(r"\+0*(\d{3,4})-", v["time"])
                if m and valid_year(int(m.group(1))):
                    yrs.append(int(m.group(1)))
        if yrs:
            yr = min(yrs)
            break

    return False, wd_domain_match, yr


def discover_via_wikimedia(item, session):
    if "deleted institution" in item["cname"].lower():
        return None, None

    langs = []
    if item["cc"] in CC_TO_LANG:
        langs.append(CC_TO_LANG[item["cc"]])
    if "en" not in langs:
        langs.append("en")

    cand_names = [item["cname"]]
    if item["best_alt"] and item["best_alt"].lower() != item["cname"].lower():
        cand_names.append(item["best_alt"])

    valid_norm_names = {norm_title(item["cname"])} | {norm_title(a) for a in item["raw_alts"]}
    host = item["host"]
    usable_host = host if (host and len(host) >= 5 and not any(host == sp or host.endswith("." + sp) for sp in SHARED_PORTAL_DOMAINS)) else ""

    for lang in langs:
        api = f"https://{lang}.wikipedia.org/w/api.php"
        for q_name in cand_names[:2]:
            try:
                sr = session.get(
                    api,
                    params={"action": "query", "list": "search", "srsearch": f'"{q_name}"', "srlimit": 3, "format": "json"},
                    timeout=12,
                ).json().get("query", {}).get("search", [])
            except Exception:
                continue
            if not sr:
                continue

            for cand_sr in sr[:2]:
                cand_title = cand_sr["title"]
                try:
                    pg_resp = session.get(
                        api,
                        params={
                            "action": "query",
                            "prop": "pageprops|categories|extlinks|revisions|extracts",
                            "cllimit": "max",
                            "ellimit": "50",
                            "rvprop": "content",
                            "rvsection": "0",
                            "rvslots": "main",
                            "explaintext": "1",
                            "redirects": "1",
                            "titles": cand_title,
                            "format": "json",
                        },
                        timeout=15,
                    ).json().get("query", {}).get("pages", {})
                except Exception:
                    continue

                for _, page in pg_resp.items():
                    if "missing" in page:
                        continue
                    resolved_title = page.get("title", "")
                    ext = page.get("extract", "") or ""
                    extlinks = [el.get("*", "").lower() for el in page.get("extlinks", []) if isinstance(el, dict)]
                    qid = page.get("pageprops", {}).get("wikibase_item")

                    is_forbidden, wd_dom_match, wd_yr = False, False, None
                    if qid:
                        try:
                            wd_ent = session.get(
                                "https://www.wikidata.org/w/api.php",
                                params={"action": "wbgetentities", "ids": qid, "props": "claims", "format": "json"},
                                timeout=12,
                            ).json().get("entities", {}).get(qid, {})
                            is_forbidden, wd_dom_match, wd_yr = parse_wikidata_claims_and_check(wd_ent, usable_host)
                        except Exception:
                            pass
                    if is_forbidden:
                        continue

                    wiki_dom_match = wd_dom_match or (usable_host and any(usable_host in u for u in extlinks))
                    title_exact = norm_title(resolved_title) in valid_norm_names or norm_title(cand_title) in valid_norm_names

                    # Location verification in lead text / title
                    lead_low = (resolved_title + " " + ext[:1200]).lower()
                    city_low = item["city"].lower()
                    country_low = item["country"].lower()
                    loc_match = (city_low and len(city_low) >= 3 and city_low in lead_low) or (
                        not item["generic"] and country_low and country_low in lead_low
                    )

                    verified = False
                    if wiki_dom_match:
                        verified = True
                    elif title_exact and loc_match:
                        # Extra guard for generic names: city MUST appear!
                        if item["generic"]:
                            verified = bool(city_low and len(city_low) >= 3 and city_low in lead_low)
                        else:
                            verified = True

                    if not verified:
                        continue

                    if wd_yr:
                        return wd_yr, "wikidata"

                    cats = page.get("categories", [])
                    revs = page.get("revisions", [])
                    wt = (revs[0].get("slots", {}).get("main", {}).get("*", "") if revs else "") or ""
                    p_yr = extract_year_from_wiki_page(cats, wt, ext)
                    if p_yr:
                        return p_yr, "wikipedia"
    return None, None


def extract_snippet_year(text):
    for pat in SNIPPET_PATTERNS:
        for m in pat.finditer(text):
            yr = int(m.group(1))
            if 700 <= yr <= 2025:
                ctx = text[max(0, m.start() - 25) : m.end() + 15].lower()
                if "iso " in ctx or "cookie" in ctx:
                    continue
                return yr
    return None


def polite_ddg_search_one(item):
    if "deleted institution" in item["cname"].lower():
        return None

    # Polite anti-ban jitter (with 2 workers => ~1.5-2.0 req/sec total)
    time.sleep(random.uniform(0.65, 1.25))

    cname = item["cname"]
    city = item["city"]
    kw = LOCAL_FOUNDED_KW.get(item["cc"], "founded")

    if item["generic"] and city:
        q = f'"{cname}" "{city}" founded'
    elif item["cc"] in LOCAL_FOUNDED_KW and item["best_alt"]:
        q = f'"{item["best_alt"]}" {kw}'
    elif city and len(cname) < 24:
        q = f'"{cname}" {city} founded'
    else:
        q = f'"{cname}" {kw}'

    results = []
    for attempt in range(2):
        try:
            results = list(DDGS().text(q, region="us-en", max_results=5))
            break
        except Exception:
            if attempt == 0:
                time.sleep(random.uniform(6.0, 11.0))

    if not results:
        return None

    cname_low = cname.lower()
    alt_lows = item["alts"]
    tokens = item["tokens"]
    host = item["host"]
    usable_host = host if (host and len(host) >= 5 and not any(host == sp or host.endswith("." + sp) for sp in SHARED_PORTAL_DOMAINS)) else ""
    city_low = city.lower() if city else ""
    country_low = item["country"].lower() if item["country"] else ""

    for r in results:
        title = r.get("title", "") or ""
        body = r.get("body", "") or ""
        href = (r.get("href", "") or "").lower()
        title_low = title.lower()
        comb_low = f"{title_low} {body.lower()}"

        dom_ok = bool(usable_host and usable_host in href)
        exact_ok = cname_low in comb_low or any(a in comb_low for a in alt_lows)

        if item["generic"]:
            loc_ok = (city_low and city_low in comb_low) or (usable_host and dom_ok)
            if not (dom_ok or (exact_ok and loc_ok)):
                continue
        else:
            if not (dom_ok or exact_ok):
                if len(tokens) >= 3:
                    hits = sum(1 for t in tokens if t in comb_low)
                    if hits < max(3, int(len(tokens) * 0.85)):
                        continue
                else:
                    continue
            # Even for non-generic names, if city and country are known and a different famous city's hospital could collide, require country/city/domain when <=2 non-generic tokens
            non_gen = [t for t in tokens if t not in GENERIC_HEAD_WORDS]
            if len(non_gen) <= 1 and not dom_ok:
                if city_low and city_low not in comb_low and country_low and country_low not in comb_low:
                    continue

        yr = extract_snippet_year(f"{title} . {body}")
        if yr:
            return yr
    return None


def parse_geo_and_alts(geo_str, alts_str, ror_names_str):
    city, country = "", ""
    if geo_str and "{" in geo_str:
        try:
            g = ast.literal_eval(geo_str)
            if isinstance(g, dict):
                city = str(g.get("city") or "").strip()
                country = str(g.get("country") or "").strip()
        except Exception:
            pass

    alts = []
    if alts_str and alts_str.startswith("["):
        try:
            arr = ast.literal_eval(alts_str)
            if isinstance(arr, list):
                for a in arr:
                    if isinstance(a, str) and len(a.strip()) >= 5:
                        alts.append(a.strip())
        except Exception:
            pass
    if ror_names_str and ror_names_str.startswith("["):
        try:
            arr = ast.literal_eval(ror_names_str)
            if isinstance(arr, list):
                for rn in arr:
                    if isinstance(rn, dict):
                        val = str(rn.get("value") or "").strip()
                        types = rn.get("types") or []
                        if len(val) >= 5 and "acronym" not in types:
                            alts.append(val)
        except Exception:
            pass
    return city, country, alts


def load_cache():
    res = {}
    if os.path.exists(CACHE_CSV):
        with open(CACHE_CSV, "r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                yr = row["founded_year"]
                src = row["founded_year_source"]
                res[row["id"]] = (int(yr), src) if yr else (None, "")
    return res


def save_cache(cache_dict):
    os.makedirs(os.path.dirname(CACHE_CSV), exist_ok=True)
    with open(CACHE_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "founded_year", "founded_year_source"])
        for k, (yr, src) in cache_dict.items():
            w.writerow([k, yr if yr is not None else "", src])


def update_master_csv(found):
    valid_found = {k: v for k, v in found.items() if v[0] is not None}
    print(f"Updating {INPUT_CSV} with {len(valid_found)} newly recovered years...")
    temp_out = INPUT_CSV + ".tmp"
    first = True
    by_src = defaultdict(int)

    for chunk in tqdm(pd.read_csv(INPUT_CSV, chunksize=10000, dtype=str, keep_default_na=False), total=12, desc="Writing CSV"):
        f_years = list(chunk["founded_year"])
        f_sources = list(chunk["founded_year_source"])
        for idx, row_id in enumerate(chunk["id"]):
            if not f_years[idx] and row_id in valid_found:
                yr, src = valid_found[row_id]
                f_years[idx] = str(yr)
                f_sources[idx] = src
                by_src[src] += 1
        chunk["founded_year"] = f_years
        chunk["founded_year_source"] = f_sources
        chunk.to_csv(temp_out, mode="w" if first else "a", header=first, index=False)
        first = False

    os.replace(temp_out, INPUT_CSV)
    print(f"Successfully updated {INPUT_CSV}! Breakdown of newly added:")
    for s, c in by_src.items():
        print(f"  + {s}: {c}")


def main():
    usecols = [
        "id", "display_name", "country_code", "geo", "works_count",
        "homepage_url", "wikipedia_url", "ror_info",
        "display_name_alternatives", "ror_names", "founded_year"
    ]
    df = pd.read_csv(INPUT_CSV, usecols=usecols, dtype=str, keep_default_na=False)
    undated = df[df["founded_year"] == ""].copy()
    undated["w"] = pd.to_numeric(undated["works_count"], errors="coerce").fillna(0).astype(int)
    undated = undated.sort_values("w", ascending=False)
    print(f"Total currently undated: {len(undated)}")

    cache = load_cache()
    found = {k: v for k, v in cache.items() if v[0] is not None}

    # PHASE 1: Deep scan of all 866 linked Wikipedia articles
    run_phase1_linked_wikipedia(undated, found)
    for k, v in found.items():
        cache[k] = v
    save_cache(cache)

    # Prepare items with works >= 100 for Phase 2B
    sub100 = undated[undated["w"] >= 100]
    print(f"[Phase 2B] Target institutions with works_count >= 100: {len(sub100)}")

    items_2b = []
    for row in sub100.itertuples(index=False):
        if row.id in found or row.id in cache:
            continue
        cname = clean_inst_name(row.display_name)
        tokens = sig_tokens(cname)
        city, country, alts = parse_geo_and_alts(row.geo, row.display_name_alternatives, row.ror_names)
        host = row.homepage_url.split("//")[-1].split("/")[0].lower().lstrip("www.") if row.homepage_url else ""
        clean_alts = [clean_inst_name(a) for a in alts if clean_inst_name(a).lower() != cname.lower()]
        items_2b.append({
            "id": row.id,
            "cname": cname,
            "tokens": tokens,
            "generic": is_generic_name(cname, tokens),
            "city": city,
            "country": country,
            "cc": row.country_code.strip().upper(),
            "host": host,
            "raw_alts": clean_alts[:6],
            "alts": [a.lower() for a in clean_alts[:6]],
            "best_alt": clean_alts[0] if clean_alts else "",
        })

    print(f"[Phase 2B-1] Domain/Location-verified Wikimedia discovery on {len(items_2b)} institutions (no IP block)...")
    wm_hits = 0
    remaining_for_ddg = []

    def wm_worker(it):
        s = requests.Session()
        s.headers.update({"User-Agent": USER_AGENT})
        return it, discover_via_wikimedia(it, s)

    with ThreadPoolExecutor(max_workers=6) as ex:
        for idx, (it, (yr, src)) in enumerate(tqdm(ex.map(wm_worker, items_2b), total=len(items_2b), desc="Wikimedia Discovery"), 1):
            if yr:
                found[it["id"]] = (yr, src)
                cache[it["id"]] = (yr, src)
                wm_hits += 1
            else:
                remaining_for_ddg.append(it)
            if idx % 300 == 0:
                save_cache(cache)

    save_cache(cache)
    print(f"  -> Phase 2B-1 (Wikimedia verified discovery) found: {wm_hits}! Remaining for polite Web Search: {len(remaining_for_ddg)}")

    # PHASE 2B-2: Polite 2-worker anti-block web search on remaining works >= 100
    print(f"[Phase 2B-2] Running polite anti-block web search (2 workers + jitter) on {len(remaining_for_ddg)} institutions...")
    ddg_hits = 0
    pbar = tqdm(total=len(remaining_for_ddg), desc="Polite Web Search")
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures = {ex.submit(polite_ddg_search_one, it): it["id"] for it in remaining_for_ddg}
        done = 0
        for fut in as_completed(futures):
            rid = futures[fut]
            try:
                yr = fut.result()
            except Exception:
                yr = None
            if yr:
                found[rid] = (yr, "web_search")
                cache[rid] = (yr, "web_search")
                ddg_hits += 1
            else:
                cache[rid] = (None, "")
            done += 1
            pbar.update(1)
            if done % 100 == 0:
                pbar.set_postfix(ddg_hits=ddg_hits, total_new=len(found))
                save_cache(cache)
    pbar.close()
    save_cache(cache)

    print(f"  -> Phase 2B-2 (Polite Web Search) found: {ddg_hits}!")
    print(f"Total newly recovered across Phase 1 + Phase 2B: {len(found)}")
    update_master_csv(found)


if __name__ == "__main__":
    main()
