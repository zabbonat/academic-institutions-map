import ast
import csv
import os
import re
import sys
import time
import warnings
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed

import pandas as pd
import requests
from ddgs import DDGS
from tqdm import tqdm

warnings.filterwarnings("ignore")

INPUT_CSV = "institution_classified_LAST.csv"
CACHE_CSV = "scripts/founded_years_websearch_cache.csv"
USER_AGENT = "AcademicInstitutionsMap/1.0 (https://zabbonat.github.io/academic-institutions-map/; mailto:diletta.abbonato@unimib.it)"

PAREN_COUNTRY_RE = re.compile(r"\s*\((?:United States|United Kingdom|Germany|France|Italy|Spain|China|Japan|Canada|Australia|Brazil|India|Switzerland|Netherlands|Sweden|Norway|Belgium|Austria|Poland|Czechia|Czech Republic|South Korea|Russia|Mexico|Portugal|Denmark|Finland|Ireland|Israel|Singapore|Taiwan|South Africa)\)\s*$", re.IGNORECASE)

STOPWORDS = {
    "the", "of", "and", "for", "in", "at", "on", "to", "by", "with",
    "de", "la", "le", "les", "des", "du", "d", "l", "et",
    "und", "für", "fur", "der", "die", "das", "von", "zu", "im", "am",
    "di", "del", "della", "dei", "degli", "delle", "da", "ed", "e",
    "el", "los", "las", "del", "y", "em", "do", "da", "dos", "das",
    "inc", "ltd", "llc", "gmbh", "corp", "corporation", "company", "co", "ag", "sa", "spa", "srl", "bv", "nv", "plc",
}

GENERIC_HEAD_WORDS = {
    "department", "division", "section", "unit", "center", "centre", "institute", "institut",
    "istituto", "laboratoire", "laboratory", "hospital", "clinic", "clinics", "school", "college",
    "faculty", "ministry", "agency", "bureau", "office", "foundation", "association", "society",
    "deleted", "unknown",
}

LOCAL_FOUNDED_KW = {
    "IT": "fondato OR fondata",
    "FR": "fondé OR créé",
    "DE": "gegründet",
    "AT": "gegründet",
    "ES": "fundado OR fundada",
    "MX": "fundado OR fundada",
    "AR": "fundado OR fundada",
    "CO": "fundado OR fundada",
    "CL": "fundado OR fundada",
    "PT": "fundado OR fundada",
    "BR": "fundado OR fundada",
    "NL": "opgericht",
    "PL": "założony OR powstał",
    "CZ": "založen OR založena",
}

SNIPPET_PATTERNS = [
    # Explicit English prose & structured directory fields (Wikipedia, LinkedIn, GuideStar, ProPublica, Bloomberg, Crunchbase)
    re.compile(r"\b(?:was\s+)?(?:founded|established|incorporated|chartered|inaugurated|constituted|instituted|originated)\s+(?:in\s+(?:the\s+year\s+)?|on\s+[A-Za-z]+\s+\d{1,2},?\s+|on\s+\d{1,2}\s+[A-Za-z]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:opened|created|formed)\s+(?:its\s+doors\s+)?(?:in|on\s+[A-Za-z]+\s+\d{1,2},?)\s+([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:Founded|Established|Incorporated|Year\s+Founded|Formation|Ruling\s+Year|Date\s+of\s+Incorporation)\s*[:·•,\-|]\s*(?:[A-Za-z]+\s+\d{1,2},?\s+|\d{1,2}\s+[A-Za-z]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"(?:^|[\s,(|•\-—])(?:Est\.|EST\.)\s*:?\s*([12]\d{3})\b"),
    re.compile(r"\b(?:dating|dates)\s+back\s+to\s+([12]\d{3})\b", re.IGNORECASE),
    # German
    re.compile(r"\b(?:gegründet|gegruendet|errichtet|eröffnet|eroeffnet|gestiftet)\s+(?:im\s+Jahr(?:e)?\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b([12]\d{3})\s+(?:gegründet|gegruendet|eröffnet|errichtet)\b", re.IGNORECASE),
    re.compile(r"\bGründung(?:sjahr)?\s*[:·•,\-|]?\s*([12]\d{3})\b", re.IGNORECASE),
    # French
    re.compile(r"\b(?:fondé[es]?|créé[es]?|établi[es]?|inauguré[es]?)\s+(?:en\s+|le\s+\d{1,2}\s+[a-zéû]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:Fondation|Création)\s*[:·•,\-|]\s*(?:\d{1,2}\s+[a-zéû]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    # Italian
    re.compile(r"\b(?:fondat[oaie]|istituit[oaie]|costituit[oaie]|inaugurat[oaie])\s+(?:nel\s+|nell['’]anno\s+|il\s+\d{1,2}\s+[a-zàèìòù]+\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:Fondazione|Costituzione|Anno\s+di\s+fondazione)\s*[:·•,\-|]\s*([12]\d{3})\b", re.IGNORECASE),
    # Spanish / Portuguese
    re.compile(r"\b(?:fundad[oa]s?|establecid[oa]s?|cread[oa]s?|constitu[ií]d[oa]s?|inaugurad[oa]s?)\s+(?:en\s+|em\s+|en\s+el\s+año\s+|no\s+ano\s+de\s+|el\s+\d{1,2}\s+de\s+\w+\s+de\s+)?([12]\d{3})\b", re.IGNORECASE),
    # Dutch / Polish / Czech / Nordic / CJK
    re.compile(r"\b(?:opgericht|gesticht)\s+(?:in\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:založen[aoy]?|zřízen[aoy]?)\s+(?:v\s+roce\s+|roku\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:założon[ayoe]|utworzon[ayoe]|powstał[ao]?)\s+(?:w\s+roku\s+|w\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"\b(?:grundad(?:es)?|etablerad(?:es)?|opprettet|grunnlagt|etablert|stiftet|grundlagt)\s+(?:i\s+)?([12]\d{3})\b", re.IGNORECASE),
    re.compile(r"(?:始建于|创建于|创立于|成立于|建院于|建校于|創立於|設立於|成立於)\s*([12]\d{3})\s*年?"),
    re.compile(r"([12]\d{3})\s*年\s*(?:に)?(?:創設|創立|設立|開院|開学|建校|成立)"),
]


def clean_inst_name(name):
    return PAREN_COUNTRY_RE.sub("", name).strip()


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
    return len(non_generic) == 1 and len(tokens) <= 2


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


def verify_and_extract(item, results):
    cname = item["cname"]
    cname_low = cname.lower()
    tokens = item["tokens"]
    generic = item["generic"]
    city_low = item["city"].lower() if item["city"] else ""
    country_low = item["country"].lower() if item["country"] else ""
    host = item["host"]
    alt_lows = item["alts"]

    for r in results:
        title = r.get("title", "") or ""
        body = r.get("body", "") or ""
        href = (r.get("href", "") or "").lower()
        title_low = title.lower()
        combined_low = f"{title_low} {body.lower()}"

        domain_match = bool(host and len(host) >= 5 and host in href)
        exact_name_in_title = cname_low in title_low or any(a in title_low for a in alt_lows)
        exact_name_in_text = cname_low in combined_low or any(a in combined_low for a in alt_lows)

        if generic:
            # For generic names (e.g. "Center for Cancer Research", "Neurological Surgery"),
            # require official domain match OR (exact name AND city/country match)!
            loc_ok = (city_low and city_low in combined_low) or (country_low and country_low in combined_low)
            if not (domain_match or (exact_name_in_text and loc_ok)):
                continue
        else:
            # For distinctive names (3+ distinctive tokens), require domain match, exact name, or >=80% distinctive tokens in title/snippet
            if not (domain_match or exact_name_in_text):
                if len(tokens) >= 3:
                    hits_title = sum(1 for t in tokens if t in title_low)
                    hits_all = sum(1 for t in tokens if t in combined_low)
                    if hits_title < max(2, int(len(tokens) * 0.75)) and hits_all < max(3, int(len(tokens) * 0.85)):
                        continue
                else:
                    continue

        yr = extract_snippet_year(f"{title} . {body}")
        if yr:
            return yr
    return None


def search_one(item):
    if "deleted institution" in item["cname"].lower():
        return None

    cname = item["cname"]
    city = item["city"]
    cc = item["cc"]
    kw = LOCAL_FOUNDED_KW.get(cc, "")

    # Build primary query: add city if the name is generic to disambiguate
    if item["generic"] and city:
        q1 = f'"{cname}" "{city}" founded'
    elif city and len(cname) < 22:
        q1 = f'"{cname}" {city} founded'
    else:
        q1 = f'"{cname}" founded'

    ddgs = DDGS()
    try:
        res = list(ddgs.text(q1, region="us-en", max_results=5))
    except Exception:
        res = []

    yr = verify_and_extract(item, res)
    if yr:
        return yr

    # Fallback query: try best alternative name (e.g. native name like "Ospedale San Raffaele" or "Universitätsspital Zürich") or local keyword
    second_q = None
    if item["best_alt"]:
        local_w = kw.split()[0] if kw else "founded"
        second_q = f'"{item["best_alt"]}" {local_w}'
    elif kw:
        second_q = f'"{cname}" {kw.split()[0]}'

    if second_q and second_q != q1:
        try:
            res2 = list(ddgs.text(second_q, region="us-en", max_results=4))
        except Exception:
            res2 = []
        yr = verify_and_extract(item, res2)
        if yr:
            return yr

    return None


def load_cache():
    res = {}
    if os.path.exists(CACHE_CSV):
        with open(CACHE_CSV, "r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                val = row["founded_year"]
                res[row["id"]] = int(val) if val else None
    return res


def save_cache(cache_dict):
    os.makedirs(os.path.dirname(CACHE_CSV), exist_ok=True)
    with open(CACHE_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "founded_year"])
        for k, v in cache_dict.items():
            w.writerow([k, v if v is not None else ""])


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
    for raw in (alts_str,):
        if raw and raw.startswith("["):
            try:
                arr = ast.literal_eval(raw)
                if isinstance(arr, list):
                    for a in arr:
                        if isinstance(a, str) and len(a.strip()) >= 6:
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
                        if len(val) >= 6 and "acronym" not in types:
                            alts.append(val)
        except Exception:
            pass
    return city, country, alts


def update_master_csv(recovered):
    print(f"Updating {INPUT_CSV} with {len(recovered)} newly found years (source='web_search')...")
    temp_out = INPUT_CSV + ".tmp"
    first = True
    added = 0
    for chunk in tqdm(pd.read_csv(INPUT_CSV, chunksize=10000, dtype=str, keep_default_na=False), total=12, desc="Writing CSV"):
        f_years = list(chunk["founded_year"])
        f_sources = list(chunk["founded_year_source"])
        for idx, row_id in enumerate(chunk["id"]):
            if not f_years[idx] and row_id in recovered and recovered[row_id]:
                f_years[idx] = str(recovered[row_id])
                f_sources[idx] = "web_search"
                added += 1
        chunk["founded_year"] = f_years
        chunk["founded_year_source"] = f_sources
        chunk.to_csv(temp_out, mode="w" if first else "a", header=first, index=False)
        first = False
    os.replace(temp_out, INPUT_CSV)
    print(f"Successfully wrote {added} additional web_search years to {INPUT_CSV}!")


def main():
    dry_limit = int(sys.argv[1]) if len(sys.argv) > 1 else 0

    usecols = [
        "id", "display_name", "country_code", "geo", "homepage_url",
        "display_name_alternatives", "ror_names", "founded_year"
    ]
    df = pd.read_csv(INPUT_CSV, usecols=usecols, dtype=str, keep_default_na=False)
    undated = df[df["founded_year"] == ""]
    print(f"Undated rows to search: {len(undated)}")

    if dry_limit > 0:
        undated = undated.head(dry_limit)

    items = []
    for row in undated.itertuples(index=False):
        cname = clean_inst_name(row.display_name)
        tokens = sig_tokens(cname)
        city, country, alts = parse_geo_and_alts(row.geo, row.display_name_alternatives, row.ror_names)
        cc = row.country_code.strip().upper()
        host = ""
        if row.homepage_url:
            host = row.homepage_url.split("//")[-1].split("/")[0].lower().lstrip("www.")
        clean_alts = [clean_inst_name(a) for a in alts if clean_inst_name(a).lower() != cname.lower()]
        best_alt = clean_alts[0] if clean_alts else ""
        items.append({
            "id": row.id,
            "cname": cname,
            "tokens": tokens,
            "generic": is_generic_name(cname, tokens),
            "city": city,
            "country": country,
            "cc": cc,
            "host": host,
            "alts": [a.lower() for a in clean_alts[:5]],
            "best_alt": best_alt,
        })

    if dry_limit > 0:
        with ThreadPoolExecutor(max_workers=8) as ex:
            for it, yr in zip(items, ex.map(search_one, items)):
                print(f"  {yr or '----'} | gen={int(it['generic'])} | {it['cname'][:42]:42s} | city={it['city']}")
        return

    cache = load_cache()
    todo = [it for it in items if it["id"] not in cache]
    already_hits = sum(1 for v in cache.values() if v is not None)
    print(f"Cached: {len(cache)} ({already_hits} hits), Remaining to query: {len(todo)}")

    if todo:
        hits = already_hits
        done = 0
        pbar = tqdm(total=len(todo), desc="Web Search")
        with ThreadPoolExecutor(max_workers=14) as ex:
            futures = {ex.submit(search_one, it): it["id"] for it in todo}
            for fut in as_completed(futures):
                rid = futures[fut]
                try:
                    yr = fut.result()
                except Exception:
                    yr = None
                cache[rid] = yr
                if yr is not None:
                    hits += 1
                done += 1
                pbar.update(1)
                if done % 400 == 0:
                    pbar.set_postfix(hits=hits, rate=f"{100*hits/(len(cache)):.1f}%")
                    save_cache(cache)
        pbar.close()
        save_cache(cache)

    recovered = {k: v for k, v in cache.items() if v is not None}
    print(f"Total recovered via web search: {len(recovered)} / {len(items)} ({100*len(recovered)/max(1,len(items)):.1f}%)")
    update_master_csv(recovered)


if __name__ == "__main__":
    main()
