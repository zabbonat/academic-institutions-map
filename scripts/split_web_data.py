import json
import sys
from collections import Counter

# Writes the web map data in two columnar files:
#   docs/data/core.json  -> what the map, filters and charts need (loaded first)
#   docs/data/extra.json -> alternative names and links (loaded in background)
# Columnar layout drops the repeated JSON keys, fields and lineage ids become
# small integers. Lineage ids held by a single institution are dropped, since
# they never link two institutions.

CORE_COLS = ['id', 'n', 'c', 't', 'o', 'p', 'y', 'lat', 'lng', 'w', 'cb', 'h', 'f', 'l']
EXTRA_COLS = ['a', 'u', 'wiki']


def write_web_data(output, out_dir='docs/data'):
    records = output['data']

    field_names = sorted({f for r in records for f in (r.get('f') or [])})
    field_idx = {f: i for i, f in enumerate(field_names)}

    lineage_counts = Counter(x for r in records for x in (r.get('l') or []))
    shared_lineage = sorted(x for x, k in lineage_counts.items() if k > 1)
    lineage_idx = {x: i for i, x in enumerate(shared_lineage)}

    core = {col: [] for col in CORE_COLS}
    extra = {col: [] for col in EXTRA_COLS}
    for r in records:
        for col in ['id', 'n', 'c', 't', 'o', 'lat', 'lng']:
            core[col].append(r.get(col))
        core['p'].append(r.get('p'))
        core['y'].append(r.get('y') or 0)
        core['w'].append(r.get('w') or 0)
        core['cb'].append(r.get('cb') or 0)
        core['h'].append(r.get('h') or 0)
        f = [field_idx[x] for x in (r.get('f') or [])]
        core['f'].append(f if f else 0)
        l = [lineage_idx[x] for x in (r.get('l') or []) if x in lineage_idx]
        core['l'].append(l if l else 0)
        for col in EXTRA_COLS:
            extra[col].append(r.get(col))

    meta = {k: output[k] for k in ['types', 'ownerships', 'profits', 'countries']}
    core_out = {'count': len(records), **meta, 'fields': field_names, 'cols': core}
    extra_out = {'count': len(records), 'cols': extra}

    with open(f'{out_dir}/core.json', 'w', encoding='utf-8') as fh:
        json.dump(core_out, fh, separators=(',', ':'), ensure_ascii=False)
    with open(f'{out_dir}/extra.json', 'w', encoding='utf-8') as fh:
        json.dump(extra_out, fh, separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    # Convert an existing index.json in the old row format
    src = sys.argv[1] if len(sys.argv) > 1 else 'docs/data/index.json'
    with open(src, encoding='utf-8') as fh:
        write_web_data(json.load(fh))
