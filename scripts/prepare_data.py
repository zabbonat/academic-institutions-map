import pandas as pd
import json
import ast
import os
import re
import argparse
import math
from tqdm import tqdm

EST_RE = re.compile(r"'established':\s*(\d+)")
NEEDED_COLS = {
    'ror_lat', 'ror_lng', 'institution_type_llm', 'ownership_llm',
    'ror_id', 'id', 'summary_stats', 'geo', 'country_code', 'topics',
    'lineage', 'display_name_acronyms', 'display_name_alternatives',
    'ror_names', 'display_name', 'works_count', 'cited_by_count',
    'homepage_url', 'wikipedia_url', 'ror_info', 'founded_year'
}

def safe_eval(val):
    if val is None:
        return None
    # If it's already a container, return it
    if isinstance(val, (list, dict, set)):
        return val
    # If it's a string, try to eval it
    if isinstance(val, str):
        if val == "" or val.lower() == 'nan':
            return None
        try:
            return ast.literal_eval(val)
        except (ValueError, SyntaxError):
            return val
    # For other types, check for NaN safely
    try:
        if pd.isna(val):
            return None
    except (ValueError, TypeError):
        # If pd.isna fails (e.g. on an array), it's probably not a scalar NaN
        return val
    return val

def clean_float(val):
    if pd.isna(val) or math.isnan(val) or math.isinf(val):
        return None
    return int(val) if val.is_integer() else round(val, 4)

def process_data(input_file):
    print(f"Loading data from {input_file}...")
    if input_file.endswith('.parquet'):
        df = pd.read_parquet(input_file)
    else:
        df = pd.read_csv(input_file, usecols=lambda c: c in NEEDED_COLS, low_memory=False)
    print(f"Loaded {len(df)} records.")

    df = df.dropna(subset=['ror_lat', 'ror_lng'])
    print(f"Records after dropping missing coordinates: {len(df)}")

    os.makedirs('docs/data', exist_ok=True)
    index_data = []

    # Enforce the strict LLM taxonomy (no fallback to legacy institution_type / ownership)
    TYPE_LABELS = {
        'university': 'University',
        'research_institute': 'Research Institute',
        'company': 'Company',
        'hospital': 'Hospital',
        'government_agency': 'Government Agency',
        'nonprofit': 'Nonprofit',
        'other': 'Other',
    }
    OWNERSHIP_LABELS = {
        'public': 'Public',
        'private': 'Private',
        'hybrid': 'Hybrid',
    }

    # Pre-seed canonical integer mappings for space efficiency and deterministic UI order
    type_map = {label: i for i, label in enumerate(TYPE_LABELS.values())}
    own_map = {label: i for i, label in enumerate(OWNERSHIP_LABELS.values())}
    country_map = {}
    skipped_taxonomy = 0

    def get_id(mapping, val):
        if not val:
            val = 'Unknown'
        if val not in mapping:
            mapping[val] = len(mapping)
        return mapping[val]

    print("Processing records into optimized format...")
    for _, row in tqdm(df.iterrows(), total=len(df)):
        inst_type_llm = str(row.get('institution_type_llm', '')).strip().lower()
        own_llm = str(row.get('ownership_llm', '')).strip().lower()
        if inst_type_llm not in TYPE_LABELS or own_llm not in OWNERSHIP_LABELS:
            skipped_taxonomy += 1
            continue

        inst_type = TYPE_LABELS[inst_type_llm]
        own = OWNERSHIP_LABELS[own_llm]

        ror_id = str(row.get('ror_id', ''))
        if not ror_id or pd.isna(ror_id) or ror_id == 'nan':
            ror_id = str(row.get('id', '')).split('/')[-1]
            if not ror_id or ror_id == 'nan':
                continue
            
        clean_id = ror_id.split('/')[-1]
        summary_stats = safe_eval(row.get('summary_stats'))
        if summary_stats is None: summary_stats = {}
        geo = safe_eval(row.get('geo'))
        if geo is None: geo = {}
        
        # Use full country name if available, fallback to code
        country_name = geo.get('country') or row.get('country_code') or 'Unknown'
        
        # Extract unique field names from topics
        topics = safe_eval(row.get('topics'))
        field_names = set()
        if isinstance(topics, list):
            for t in topics:
                field_name = t.get('field', {}).get('display_name')
                if field_name:
                    field_names.add(field_name)

        # Extract lineage (OpenAlex IDs)
        lineage = safe_eval(row.get('lineage'))
        lineage_ids = []
        if isinstance(lineage, list):
            for l_url in lineage:
                if isinstance(l_url, str):
                    l_id = l_url.split('/')[-1]
                    if l_id:
                        lineage_ids.append(l_id)

        # Extract alternative names and acronyms
        alt_names = set()
        acronyms = safe_eval(row.get('display_name_acronyms'))
        if isinstance(acronyms, list):
            for ac in acronyms:
                if ac: alt_names.add(str(ac))
        
        alts = safe_eval(row.get('display_name_alternatives'))
        if isinstance(alts, list):
            for alt in alts:
                if alt: alt_names.add(str(alt))
        
        # Also check ror_names if present (it's often more detailed)
        ror_names = safe_eval(row.get('ror_names'))
        if isinstance(ror_names, list):
            for rn in ror_names:
                if isinstance(rn, dict) and rn.get('value'):
                    # Don't add if it's the same as main display name
                    val = str(rn.get('value'))
                    if val != str(row.get('display_name', '')):
                        alt_names.add(val)

        # Extract founding year (authoritative founded_year column: ROR / Wikidata / Wikipedia / Homepage)
        founded_year = None
        f_col = row.get('founded_year')
        if pd.notna(f_col) and str(f_col).strip() != '':
            try:
                yr = int(float(f_col))
                if 500 <= yr <= 2026:
                    founded_year = yr
            except (ValueError, TypeError):
                pass
        if founded_year is None:
            ror_info_raw = row.get('ror_info')
            if isinstance(ror_info_raw, str) and "'established':" in ror_info_raw:
                m = EST_RE.search(ror_info_raw)
                if m:
                    yr = int(m.group(1))
                    if 500 <= yr <= 2026:
                        founded_year = yr

        record = {
            "id": clean_id,
            "n": str(row.get('display_name', '')),
            "a": sorted(list(alt_names)) if alt_names else None,
            "c": get_id(country_map, country_name),
            "t": type_map[inst_type],
            "o": own_map[own],
            "y": founded_year,
            "lat": clean_float(row.get('ror_lat')),
            "lng": clean_float(row.get('ror_lng')),
            "w": clean_float(row.get('works_count')),
            "cb": clean_float(row.get('cited_by_count')),
            "h": clean_float(summary_stats.get('h_index')),
            "u": str(row.get('homepage_url', '')) if pd.notna(row.get('homepage_url')) else None,
            "wiki": str(row.get('wikipedia_url', '')) if pd.notna(row.get('wikipedia_url')) else None,
            "f": sorted(field_names) if field_names else None,
            "l": lineage_ids if lineage_ids else None
        }
        
        # Remove nulls to save space
        record = {k: v for k, v in record.items() if v is not None and v != '' and v != 'nan'}
        index_data.append(record)

    # Wrap data with metadata (mappings)
    final_output = {
        "types": {v: k for k, v in type_map.items()},
        "ownerships": {v: k for k, v in own_map.items()},
        "countries": {v: k for k, v in country_map.items()},
        "data": index_data
    }

    print("Saving docs/data/index.json...")
    with open("docs/data/index.json", "w", encoding="utf-8") as f:
        json.dump(final_output, f, separators=(',', ':')) # minified
        
    print(f"Data prep complete! Kept: {len(index_data)}, Skipped (outside LLM taxonomy): {skipped_taxonomy}")
    print(f"Types ({len(type_map)}): {list(type_map.keys())}, Ownerships ({len(own_map)}): {list(own_map.keys())}, Countries: {len(country_map)}")
        
    print("Data preparation complete! Single optimized file created.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('input_file', type=str, default='institution_classified_LAST.csv', nargs='?')
    args = parser.parse_args()
    process_data(args.input_file)
