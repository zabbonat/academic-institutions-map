# Academic Institutions Map

A static website for visualizing and exploring ~110,000 academic institutions worldwide, enriched with OpenAlex and ROR metadata.

## Features
- Interactive fullscreen Leaflet map with clustered markers.
- Entirely client-side, zero backend required.
- Fast, full-text search powered by FlexSearch (a lighter name search on phones).
- Detailed institution profiles with charts (Chart.js) and key metrics (works count, citations, h-index).
- Filter by institution type, country, and minimum works count.

## Data Sources
- **[OpenAlex](https://openalex.org/)**: Open catalog of the global research system.
- **[ROR (Research Organization Registry)](https://ror.org/)**: Community-led registry of open identifiers for research organizations.

## Regenerating the Data
The website relies on pre-processed JSON files generated from a source pandas DataFrame.

1. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
2. Run the preparation script:
   ```bash
   python scripts/prepare_data.py path/to/your/institution_classified.csv
   ```
   This writes two files into `docs/data/`: `core.json` (what the map, filters and charts need, loaded first) and `extra.json` (alternative names and links, loaded in the background).

## Citation
If you use this classification or dataset in your research, please cite:

> Abbonato, D., & Diodati, E. (2026). *Identifying research institutes in bibliometric data: A classification by organisational type and ownership*. Working paper.

```bibtex
@unpublished{abbonato2026identifying,
  author = {Abbonato, Diletta and Diodati, Eliana},
  title  = {Identifying research institutes in bibliometric data: A classification by organisational type and ownership},
  note   = {Working paper},
  year   = {2026}
}
```

## License
MIT License.
