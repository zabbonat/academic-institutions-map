import pandas as pd
import json
import ast
import os
import re
import argparse
import math
from collections import Counter
from tqdm import tqdm
from split_web_data import write_web_data

EST_RE = re.compile(r"'established':\s*(\d+)")
ROR_COUNTRY_RE = re.compile(r"'country_name':\s*'([^']+)'")

# Fallback ISO-3166-1 alpha-2 country names when geo.country is missing
ISO_COUNTRY_FALLBACK = {
    'AD': 'Andorra', 'AE': 'United Arab Emirates', 'AF': 'Afghanistan', 'AG': 'Antigua and Barbuda',
    'AL': 'Albania', 'AM': 'Armenia', 'AO': 'Angola', 'AR': 'Argentina', 'AT': 'Austria',
    'AU': 'Australia', 'AW': 'Aruba', 'AZ': 'Azerbaijan', 'BA': 'Bosnia and Herzegovina',
    'BB': 'Barbados', 'BD': 'Bangladesh', 'BE': 'Belgium', 'BF': 'Burkina Faso', 'BG': 'Bulgaria',
    'BH': 'Bahrain', 'BI': 'Burundi', 'BJ': 'Benin', 'BM': 'Bermuda', 'BN': 'Brunei',
    'BO': 'Bolivia', 'BR': 'Brazil', 'BS': 'The Bahamas', 'BT': 'Bhutan', 'BW': 'Botswana',
    'BY': 'Belarus', 'BZ': 'Belize', 'CA': 'Canada', 'CD': 'Democratic Republic of the Congo',
    'CF': 'Central African Republic', 'CG': 'Republic of the Congo', 'CH': 'Switzerland',
    'CI': 'Ivory Coast', 'CL': 'Chile', 'CM': 'Cameroon', 'CN': 'China', 'CO': 'Colombia',
    'CR': 'Costa Rica', 'CU': 'Cuba', 'CV': 'Cape Verde', 'CW': 'Curaçao', 'CY': 'Cyprus',
    'CZ': 'Czechia', 'DE': 'Germany', 'DJ': 'Djibouti', 'DK': 'Denmark', 'DM': 'Dominica',
    'DO': 'Dominican Republic', 'DZ': 'Algeria', 'EC': 'Ecuador', 'EE': 'Estonia', 'EG': 'Egypt',
    'ER': 'Eritrea', 'ES': 'Spain', 'ET': 'Ethiopia', 'FI': 'Finland', 'FJ': 'Fiji',
    'FM': 'Federated States of Micronesia', 'FO': 'Faroe Islands', 'FR': 'France', 'GA': 'Gabon',
    'GB': 'United Kingdom', 'GD': 'Grenada', 'GE': 'Georgia', 'GF': 'French Guiana', 'GH': 'Ghana',
    'GI': 'Gibraltar', 'GL': 'Greenland', 'GM': 'The Gambia', 'GN': 'Guinea', 'GP': 'Guadeloupe',
    'GQ': 'Equatorial Guinea', 'GR': 'Greece', 'GT': 'Guatemala', 'GU': 'Guam', 'GW': 'Guinea-Bissau',
    'GY': 'Guyana', 'HK': 'Hong Kong', 'HN': 'Honduras', 'HR': 'Croatia', 'HT': 'Haiti',
    'HU': 'Hungary', 'ID': 'Indonesia', 'IE': 'Ireland', 'IL': 'Israel', 'IN': 'India',
    'IQ': 'Iraq', 'IR': 'Iran', 'IS': 'Iceland', 'IT': 'Italy', 'JM': 'Jamaica', 'JO': 'Jordan',
    'JP': 'Japan', 'KE': 'Kenya', 'KG': 'Kyrgyzstan', 'KH': 'Cambodia', 'KN': 'Saint Kitts and Nevis',
    'KP': 'North Korea', 'KR': 'South Korea', 'KW': 'Kuwait', 'KY': 'Cayman Islands',
    'KZ': 'Kazakhstan', 'LA': 'Laos', 'LB': 'Lebanon', 'LC': 'Saint Lucia', 'LI': 'Liechtenstein',
    'LK': 'Sri Lanka', 'LR': 'Liberia', 'LS': 'Lesotho', 'LT': 'Lithuania', 'LU': 'Luxembourg',
    'LV': 'Latvia', 'LY': 'Libya', 'MA': 'Morocco', 'MC': 'Monaco', 'MD': 'Moldova',
    'ME': 'Montenegro', 'MG': 'Madagascar', 'MK': 'North Macedonia', 'ML': 'Mali', 'MM': 'Myanmar',
    'MN': 'Mongolia', 'MO': 'Macao', 'MQ': 'Martinique', 'MR': 'Mauritania', 'MT': 'Malta',
    'MU': 'Mauritius', 'MV': 'Maldives', 'MW': 'Malawi', 'MX': 'Mexico', 'MY': 'Malaysia',
    'MZ': 'Mozambique', 'NA': 'Namibia', 'NC': 'New Caledonia', 'NE': 'Niger', 'NG': 'Nigeria',
    'NI': 'Nicaragua', 'NL': 'Netherlands', 'NO': 'Norway', 'NP': 'Nepal', 'NU': 'Niue',
    'NZ': 'New Zealand', 'OM': 'Oman', 'PA': 'Panama', 'PE': 'Peru', 'PF': 'French Polynesia',
    'PG': 'Papua New Guinea', 'PH': 'Philippines', 'PK': 'Pakistan', 'PL': 'Poland',
    'PR': 'Puerto Rico', 'PS': 'Palestine', 'PT': 'Portugal', 'PW': 'Palau', 'PY': 'Paraguay',
    'QA': 'Qatar', 'RE': 'Réunion', 'RO': 'Romania', 'RS': 'Serbia', 'RU': 'Russia',
    'RW': 'Rwanda', 'SA': 'Saudi Arabia', 'SB': 'Solomon Islands', 'SC': 'Seychelles',
    'SD': 'Sudan', 'SE': 'Sweden', 'SG': 'Singapore', 'SI': 'Slovenia', 'SK': 'Slovakia',
    'SL': 'Sierra Leone', 'SM': 'San Marino', 'SN': 'Senegal', 'SO': 'Somalia', 'SR': 'Suriname',
    'SS': 'South Sudan', 'SV': 'El Salvador', 'SY': 'Syria', 'SZ': 'Eswatini', 'TD': 'Chad',
    'TG': 'Togo', 'TH': 'Thailand', 'TJ': 'Tajikistan', 'TL': 'Timor-Leste', 'TM': 'Turkmenistan',
    'TN': 'Tunisia', 'TO': 'Tonga', 'TR': 'Turkey', 'TT': 'Trinidad and Tobago', 'TW': 'Taiwan',
    'TZ': 'Tanzania', 'UA': 'Ukraine', 'UG': 'Uganda', 'US': 'United States', 'UY': 'Uruguay',
    'UZ': 'Uzbekistan', 'VA': 'Vatican City', 'VC': 'Saint Vincent and the Grenadines',
    'VE': 'Venezuela', 'VG': 'British Virgin Islands', 'VI': 'United States Virgin Islands',
    'VN': 'Vietnam', 'VU': 'Vanuatu', 'WS': 'Samoa', 'XK': 'Kosovo', 'YE': 'Yemen',
    'ZA': 'South Africa', 'ZM': 'Zambia', 'ZW': 'Zimbabwe'
}
NEEDED_COLS = {
    'ror_lat', 'ror_lng', 'institution_type_llm', 'ownership_llm', 'profit_status_llm',
    'ror_id', 'id', 'summary_stats', 'geo', 'country_code', 'topics',
    'lineage', 'display_name_acronyms', 'display_name_alternatives',
    'ror_names', 'display_name', 'works_count', 'cited_by_count',
    'homepage_url', 'wikipedia_url', 'ror_info', 'founded_year',
    'founded_year_ror', 'founded_year_llm'
}
ENRICH_COLS = {
    'id', 'ror_lat', 'ror_lng', 'summary_stats', 'geo', 'topics',
    'lineage', 'display_name_acronyms', 'display_name_alternatives',
    'ror_names', 'wikipedia_url', 'founded_year'
}


def safe_eval(val):
    if val is None:
        return None
    if isinstance(val, (list, dict, set)):
        return val
    if isinstance(val, str):
        if val == "" or val.lower() == 'nan':
            return None
        try:
            return ast.literal_eval(val)
        except (ValueError, SyntaxError):
            return val
    try:
        if pd.isna(val):
            return None
    except (ValueError, TypeError):
        return val
    return val


def clean_float(val):
    if pd.isna(val) or math.isnan(val) or math.isinf(val):
        return None
    return int(val) if val.is_integer() else round(val, 4)


def parse_valid_year(val):
    if val is None or pd.isna(val):
        return None
    s = str(val).strip()
    if not s or s.lower() == 'nan':
        return None
    try:
        yr = int(float(s))
        if 500 <= yr <= 2026:
            return yr
    except (ValueError, TypeError):
        pass
    return None


def process_data(input_file, catalog_file='institution_classified_LAST.csv'):
    print(f"Loading data from {input_file}...")
    if input_file.endswith('.parquet'):
        df = pd.read_parquet(input_file)
    else:
        df = pd.read_csv(input_file, usecols=lambda c: c in NEEDED_COLS, low_memory=False)
    print(f"Loaded {len(df)} records.")

    # If input_file is a compact classification table without coordinates/metadata, enrich from master catalog
    if 'ror_lat' not in df.columns or 'ror_lng' not in df.columns:
        print(f"Enriching coordinates and metadata from {catalog_file} by 'id'...")
        cat = pd.read_csv(catalog_file, usecols=lambda c: c in ENRICH_COLS, low_memory=False)
        overlap_drop = [c for c in cat.columns if c in df.columns and c != 'id']
        # Keep catalog's rich list-formatted lineage if input_file has semicolon strings or missing
        if 'lineage' in overlap_drop:
            overlap_drop.remove('lineage')
            df = df.rename(columns={'lineage': 'lineage_compact'})
        cat_clean = cat.drop(columns=overlap_drop)
        df = df.merge(cat_clean, on='id', how='left')

    df = df.dropna(subset=['ror_lat', 'ror_lng'])
    print(f"Records after dropping missing coordinates: {len(df)}")

    os.makedirs('docs/data', exist_ok=True)
    index_data = []

    TYPE_LABELS = {
        'university': 'University',
        'research_institute': 'Research Institute',
        'company': 'Company',
        'hospital': 'Hospital',
        'government_agency': 'Government Agency',
        'association': 'Association',
        'funder': 'Funder',
        'other': 'Other',
    }
    OWNERSHIP_LABELS = {
        'public': 'Public',
        'private': 'Private',
        'hybrid': 'Hybrid',
    }
    PROFIT_LABELS = {
        'nonprofit': 'Nonprofit',
        'forprofit': 'For-Profit',
    }

    # Pre-seed canonical integer mappings for space efficiency and deterministic UI order
    type_map = {label: i for i, label in enumerate(TYPE_LABELS.values())}
    own_map = {label: i for i, label in enumerate(OWNERSHIP_LABELS.values())}
    profit_map = {label: i for i, label in enumerate(PROFIT_LABELS.values())}
    country_map = {}
    skipped_taxonomy = 0

    def get_id(mapping, val):
        if not val:
            val = 'Unknown'
        if val not in mapping:
            mapping[val] = len(mapping)
        return mapping[val]

    # Build canonical country_code -> full country name lookup from dataset + ISO fallback
    code_votes = {}
    if 'geo' in df.columns:
        raw_codes = df['country_code'] if 'country_code' in df.columns else [None] * len(df)
        for g_raw, c_raw in zip(df['geo'], raw_codes):
            g_obj = safe_eval(g_raw)
            if isinstance(g_obj, dict):
                c_full = g_obj.get('country')
                c_code = c_raw if (c_raw is not None and not pd.isna(c_raw)) else g_obj.get('country_code')
                if c_full and c_code:
                    code_key = str(c_code).strip().upper()
                    full_str = str(c_full).strip()
                    if len(code_key) == 2 and len(full_str) > 2 and full_str.lower() != 'nan':
                        code_votes.setdefault(code_key, Counter())[full_str] += 1

    code_to_country = dict(ISO_COUNTRY_FALLBACK)
    for code_key, counter in code_votes.items():
        code_to_country[code_key] = counter.most_common(1)[0][0]

    def resolve_country_name(geo_dict, row_obj):
        candidate = geo_dict.get('country') if isinstance(geo_dict, dict) else None
        if candidate is not None and not pd.isna(candidate):
            cand_str = str(candidate).strip()
            if cand_str and cand_str.lower() != 'nan':
                if len(cand_str) == 2 and cand_str.upper() in code_to_country:
                    return code_to_country[cand_str.upper()]
                return cand_str

        raw_cc = row_obj.get('country_code')
        if (raw_cc is None or pd.isna(raw_cc)) and isinstance(geo_dict, dict):
            raw_cc = geo_dict.get('country_code')
        if raw_cc is not None and not pd.isna(raw_cc):
            cc_str = str(raw_cc).strip().upper()
            if cc_str and cc_str != 'NAN':
                if cc_str in code_to_country:
                    return code_to_country[cc_str]
                if len(cc_str) > 2:
                    return str(raw_cc).strip()

        ror_raw = row_obj.get('ror_info')
        if isinstance(ror_raw, str) and "'country_name':" in ror_raw:
            m_c = ROR_COUNTRY_RE.search(ror_raw)
            if m_c and m_c.group(1).strip():
                return m_c.group(1).strip()

        return 'Unknown'

    print("Processing records into optimized format...")
    for _, row in tqdm(df.iterrows(), total=len(df)):
        inst_type_llm = str(row.get('institution_type_llm', '')).strip().lower()
        own_llm = str(row.get('ownership_llm', '')).strip().lower()
        if inst_type_llm not in TYPE_LABELS or own_llm not in OWNERSHIP_LABELS:
            skipped_taxonomy += 1
            continue

        inst_type = TYPE_LABELS[inst_type_llm]
        own = OWNERSHIP_LABELS[own_llm]

        profit_raw = str(row.get('profit_status_llm', '')).strip().lower()
        profit_label = PROFIT_LABELS.get(profit_raw)

        ror_id = str(row.get('ror_id', ''))
        if not ror_id or pd.isna(ror_id) or ror_id == 'nan':
            ror_id = str(row.get('id', '')).split('/')[-1]
            if not ror_id or ror_id == 'nan':
                continue

        clean_id = ror_id.split('/')[-1]
        summary_stats = safe_eval(row.get('summary_stats'))
        if summary_stats is None:
            summary_stats = {}
        geo = safe_eval(row.get('geo'))
        if geo is None:
            geo = {}

        country_name = resolve_country_name(geo, row)

        # Extract unique field names from topics
        topics = safe_eval(row.get('topics'))
        field_names = set()
        if isinstance(topics, list):
            for t in topics:
                field_name = t.get('field', {}).get('display_name')
                if field_name:
                    field_names.add(field_name)

        # Extract lineage (supports Python list or semicolon-separated URLs)
        lineage = safe_eval(row.get('lineage'))
        if lineage is None and 'lineage_compact' in row:
            lineage = safe_eval(row.get('lineage_compact'))
        lineage_ids = []
        if isinstance(lineage, list):
            for l_url in lineage:
                if isinstance(l_url, str):
                    l_id = l_url.strip().split('/')[-1]
                    if l_id:
                        lineage_ids.append(l_id)
        elif isinstance(lineage, str):
            for part in lineage.split(';'):
                l_id = part.strip().split('/')[-1]
                if l_id:
                    lineage_ids.append(l_id)

        # Extract alternative names and acronyms
        alt_names = set()
        acronyms = safe_eval(row.get('display_name_acronyms'))
        if isinstance(acronyms, list):
            for ac in acronyms:
                if ac:
                    alt_names.add(str(ac))

        alts = safe_eval(row.get('display_name_alternatives'))
        if isinstance(alts, list):
            for alt in alts:
                if alt:
                    alt_names.add(str(alt))

        ror_names = safe_eval(row.get('ror_names'))
        if isinstance(ror_names, list):
            for rn in ror_names:
                if isinstance(rn, dict) and rn.get('value'):
                    val = str(rn.get('value'))
                    if val != str(row.get('display_name', '')):
                        alt_names.add(val)

        # Extract founding year: ROR -> verified internet retrieval -> DeepSeek founded_year_llm -> ror_info fallback
        founded_year = (
            parse_valid_year(row.get('founded_year_ror'))
            or parse_valid_year(row.get('founded_year'))
            or parse_valid_year(row.get('founded_year_llm'))
        )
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
            "p": profit_map[profit_label] if profit_label is not None else None,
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

        record = {k: v for k, v in record.items() if v is not None and v != '' and v != 'nan'}
        index_data.append(record)

    final_output = {
        "types": {v: k for k, v in type_map.items()},
        "ownerships": {v: k for k, v in own_map.items()},
        "profits": {v: k for k, v in profit_map.items()},
        "countries": {v: k for k, v in country_map.items()},
        "data": index_data
    }

    print("Saving docs/data/core.json and docs/data/extra.json...")
    write_web_data(final_output)

    print(f"Data prep complete! Kept: {len(index_data)}, Skipped (outside LLM taxonomy): {skipped_taxonomy}")
    print(f"Types ({len(type_map)}): {list(type_map.keys())}, Ownerships ({len(own_map)}): {list(own_map.keys())}, Profits ({len(profit_map)}): {list(profit_map.keys())}, Countries: {len(country_map)}")
    print("Data preparation complete!")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('input_file', type=str, default=r'Settembre_Eliana\institution_classification_deepseekv4pro_november2026_complete.csv', nargs='?')
    args = parser.parse_args()
    process_data(args.input_file)
