# Academic Institutions Map

**Live Web Application:** [https://zabbonat.github.io/academic-institutions-map/](https://zabbonat.github.io/academic-institutions-map/)

An interactive, zero-backend scientometric platform for exploring **117,852 academic and research organizations** across **231 countries and territories**, enriched with [OpenAlex](https://openalex.org/) bibliometric indicators, [ROR](https://ror.org/) identifiers, and a three-dimensional organizational classification (*Abbonato & Diodati, 2026*).

---

## Organizational Taxonomy

Each institution is classified along three complementary dimensions:

| Dimension | Categories |
| :--- | :--- |
| **Institution Type (8)** | `University`, `Research Institute`, `Company`, `Hospital`, `Government Agency`, `Association`, `Funder`, `Other` |
| **Ownership Structure (3)** | `Public`, `Private`, `Hybrid` |
| **Profit Status (2)** | `Nonprofit`, `For-Profit` |

---

## Key Features

### Four Interactive Analytical Views
- **🗺️ Global Map, Heatmap & Viewport Area Filter**: Fullscreen Leaflet map powered by viewport-culled **Supercluster** indexing for sub-100ms filtering across 117k+ coordinates, overlapping-marker jittering, publication-weighted **Heatmap** overlay, and a real-time **📍 Area Filter** that dynamically recalculates counts, Top 50 rankings, and Dashboard analytics for the currently zoomed map bounds.
- **📊 Interactive Analytics Dashboard**: Real-time summary **KPI cards** (*Filtered Institutions*, *Total Scholarly Works*, *Total Citations & Citations/Work*, *Median / Max h-index*) alongside **8 Click-to-Filter Chart.js visualizations** (*Top 15 Countries*, *Institution Types*, *Ownership Structure*, *Profit Status*, *Scholarly Works by Institution Type*, *Institution Type × Ownership Matrix*, *Historical Founding Waves by Institution Type*, and *Top 12 Research Disciplines*).
- **🕸️ Lineage Network Graph**: Interactive `vis-network` graph exploring parent/child and shared-lineage relationships (e.g., *CNRS*, *CNR*, *Max Planck Society*, *Helmholtz*), with acronym-aware seed search, **aggregate network research output pills**, dynamic node coloring (*Type*, *Ownership*, *Profit Status*, *Country*), and one-click **Map Lineage** projection onto the world map.
- **⏳ Temporal Overview (712–2025)**: Hardware-accelerated HTML5 Canvas timeline animating the historical diffusion of **102,642 dated institutions**, complete with an interactive founding-density sparkline, adaptive century-to-year playback stepping, live type breakdown, and notable newly founded institutions.

### Researcher Tools & Filtering
- **🏛️ Country Research System Profiles**: Dedicated national snapshot modal comparing any country's organizational mix (*Institution Type*, *Ownership*, *Profit Status*) and citation impact against global benchmarks, highlighting the oldest recorded institution, dominant disciplines, and top 5 national organizations.
- **Multi-Dimensional Filtering**: Filter simultaneously by *Institution Type* (with quick *All / None* toggles), *Ownership*, *Profit Status*, *Research Discipline* (26 OpenAlex fields, also clickable directly from institution profiles), *Country*, *Works Count* (logarithmic dual-range slider), *Minimum h-index*, *Founded Year* range, *Visible Map Area*, and *Organizational Lineage*.
- **Multi-Institution Comparison with Radar Profile (up to 4)**: Compare up to 4 institutions side-by-side with a normalized **5-axis Chart.js Radar Profile**, automatic highlighting of leading bibliometric indicators, shared-lineage detection, and shareable links.
- **⚡ Similar Institutions Recommender**: Every institution profile automatically computes and ranks the **5 most similar peer organizations** (worldwide or within the same country) by taxonomy, disciplinary Jaccard overlap, and output scale, with one-click side-by-side pairing.
- **📸 Slide- & Paper-Ready PNG Export**: Export high-resolution PNG figures from any Dashboard chart, Country Research Profile, Comparison Radar, Lineage Network, or Temporal Diffusion view with automatic academic source attribution (*D. Abbonato & E. Diodati, 2026*).
- **Dataset Download (*In progress*)**: Public raw dataset export is currently disabled (*In progress*) while the working paper is finalized.
- **Shareable Deep-Links**: Direct URL parameters for opening specific institutions (`?inst=02feahw73`), multi-institution comparisons (`?compare=02feahw73,042nb2s44`), or analytical views (`?view=dashboard`, `?view=network&inst=02feahw73`, `?view=temporal`).
- **Full-Text & Acronym Search**: Background Web Worker powered by **FlexSearch** on desktop (indexing canonical names, acronyms, and international variants) with a memory-efficient ranked name/acronym scanner on mobile devices.
- **Responsive Mobile UI & Dark Mode**: Slide-over filter drawer, bottom-sheet institution profiles, touch-friendly controls, and persistent dark mode across maps, charts, and network graphs.

---

## Architecture & Performance

The application runs **100% client-side** on GitHub Pages (`/docs`) with no server dependencies:
- **Two-Stage Columnar Data Loading**: `scripts/split_web_data.py` splits the dataset into:
  - `docs/data/core.json` (~3.8 MB gzipped): columnar arrays and integer lookup tables needed immediately for the map, filters, timeline, and charts.
  - `docs/data/extra.json`: alternative names, acronyms, official homepages, and Wikipedia URLs loaded asynchronously in the background.
- **On-Demand Library Loading**: `Chart.js` and `vis-network` are fetched lazily only when the user opens the *Dashboard* or *Network* tabs, keeping initial page load fast on mobile connections.

### URL Parameters Reference

| Parameter | Example | Behavior |
| :--- | :--- | :--- |
| `?inst=<ror_id>` | `?inst=02feahw73` | Flies to the institution on the map and opens its profile |
| `?compare=<id1>,<id2>,...` | `?compare=02feahw73,042nb2s44` | Opens the side-by-side comparison modal (up to 4 ROR IDs) |
| `?view=<tab>` | `?view=dashboard` | Opens `map`, `dashboard`, `network`, or `temporal` directly |

---

## Regenerating the Web Data

To rebuild `docs/data/core.json` and `docs/data/extra.json` from an updated classification table:

1. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
2. Run the preparation script:
   ```bash
   python scripts/prepare_data.py path/to/your/institution_classified.csv
   ```

---

## Data Sources

- **[OpenAlex](https://openalex.org/)**: Open catalog of global scholarly works, citations, topics, and institutional lineages.
- **[ROR (Research Organization Registry)](https://ror.org/)**: Community-led registry of persistent open identifiers and geolocation metadata for research organizations.

---

## Citation

If you use this platform, taxonomy, or dataset in your research, please cite:

> Abbonato, D., & Diodati, E. (2026). *Identifying research institutes in bibliometric data: A classification by organisational type and ownership*. Working paper.

```bibtex
@unpublished{abbonato2026identifying,
  author = {Abbonato, Diletta and Diodati, Eliana},
  title  = {Identifying research institutes in bibliometric data: A classification by organisational type and ownership},
  note   = {Working paper},
  year   = {2026}
}
```

---

## License

MIT License.
