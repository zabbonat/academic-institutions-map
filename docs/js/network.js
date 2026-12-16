(function() {
    let network = null;
    let currentNodesDataSet = null;
    let currentSeed = null;
    let currentNetworkInsts = [];

    const container = document.getElementById('network-graph');
    const placeholder = document.querySelector('.network-placeholder');
    const helpText = document.getElementById('network-help-text');
    const searchInput = document.getElementById('network-search-input');
    const searchResults = document.getElementById('network-search-results');
    const clearBtn = document.getElementById('clear-network');
    const toolbar = document.getElementById('network-toolbar');
    const summaryText = document.getElementById('network-summary-text');
    const aggPills = document.getElementById('network-agg-pills');
    const colorModeSelect = document.getElementById('network-color-mode');
    const mapLineageBtn = document.getElementById('network-map-lineage-btn');
    const exportPngBtn = document.getElementById('network-export-png-btn');

    const VIS_NETWORK_URL = 'https://unpkg.com/vis-network/standalone/umd/vis-network.min.js';

    const OWN_COLORS = { 'Public': '#3b82f6', 'Private': '#ef4444', 'Hybrid': '#f59e0b' };
    const PROF_COLORS = { 'Nonprofit': '#10b981', 'For-Profit': '#f97316' };

    function formatCompact(num) {
        if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
        if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
        if (num >= 1e4) return (num / 1e3).toFixed(1) + 'K';
        return num.toLocaleString();
    }

    function getNodeColor(inst, mode, countryColorMap) {
        if (mode === 'ownership') {
            return OWN_COLORS[inst.o] || '#6b7280';
        }
        if (mode === 'profit') {
            return PROF_COLORS[inst.p] || '#6b7280';
        }
        if (mode === 'country') {
            return countryColorMap[inst.c] || '#6b7280';
        }
        return window.getColorForType ? window.getColorForType(inst.t) : '#4363d8';
    }

    function buildCountryColorMap(insts) {
        const counts = {};
        insts.forEach(d => {
            if (d.c) counts[d.c] = (counts[d.c] || 0) + 1;
        });
        const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        const palette = window.appState.colorPalette || ['#4363d8', '#3cb44b', '#f58231', '#e6194b', '#911eb4', '#008080'];
        const map = {};
        sorted.forEach(([c], idx) => {
            map[c] = palette[idx % palette.length];
        });
        return map;
    }

    function recolorNodes() {
        if (!currentNodesDataSet || currentNetworkInsts.length === 0) return;
        const mode = colorModeSelect ? colorModeSelect.value : 'type';
        const countryMap = mode === 'country' ? buildCountryColorMap(currentNetworkInsts) : {};
        const fontColor = document.body.classList.contains('dark-mode') ? '#ffffff' : '#111827';

        const updates = currentNetworkInsts.map(inst => ({
            id: inst.id,
            color: {
                background: getNodeColor(inst, mode, countryMap),
                border: inst.id === (currentSeed && currentSeed.id) ? '#1d4ed8' : '#2B7CE9'
            },
            font: { color: fontColor }
        }));
        currentNodesDataSet.update(updates);
    }

    window.addEventListener('themeChanged', recolorNodes);

    if (colorModeSelect) {
        colorModeSelect.addEventListener('change', recolorNodes);
    }

    if (mapLineageBtn) {
        mapLineageBtn.onclick = () => {
            if (currentSeed && currentSeed.l && window.setLineageFilter) {
                window.setLineageFilter(currentSeed.l, currentSeed.n);
            }
        };
    }

    if (exportPngBtn) {
        exportPngBtn.onclick = () => {
            const visCanvas = container ? container.querySelector('canvas') : null;
            if (!visCanvas || !currentSeed || !window.exportCanvasWithWatermark) return;
            const slug = currentSeed.n.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40);
            const peerCount = Math.max(0, currentNetworkInsts.length - 1);
            window.exportCanvasWithWatermark(
                visCanvas,
                `lineage_network_${slug}.png`,
                `Organizational Lineage Network: ${currentSeed.n}`,
                `${peerCount.toLocaleString()} connected institutions • Colored by ${colorModeSelect ? colorModeSelect.options[colorModeSelect.selectedIndex].text : 'Type'}`
            );
        };
    }

    window.renderNetwork = async function(seedId) {
        const allData = window.appState.dataById;
        const seed = allData[seedId];
        if (!seed) {
            console.error('Seed institution not found:', seedId);
            return;
        }
        currentSeed = seed;

        try {
            await window.loadScriptOnce(VIS_NETWORK_URL);
            if (helpText) helpText.style.display = 'none';
            if (placeholder) placeholder.classList.add('compact');
            if (clearBtn) clearBtn.style.display = 'block';
            if (searchInput && !searchInput.value) searchInput.value = seed.n;
            container.style.display = 'block';
            container.style.height = '100%';

            const networkInsts = [seed];
            const countriesInGraph = new Set();
            if (seed.c) countriesInGraph.add(seed.c);

            if (seed.l && Array.isArray(seed.l)) {
                const seedLineages = new Set(seed.l);
                const allInsts = window.appState.allData;

                for (let i = 0; i < allInsts.length; i++) {
                    const other = allInsts[i];
                    if (other.id === seed.id) continue;

                    if (other.l && Array.isArray(other.l)) {
                        for (let j = 0; j < other.l.length; j++) {
                            if (seedLineages.has(other.l[j])) {
                                networkInsts.push(other);
                                if (other.c) countriesInGraph.add(other.c);
                                break;
                            }
                        }
                    }
                }
            }

            currentNetworkInsts = networkInsts;
            const mode = colorModeSelect ? colorModeSelect.value : 'type';
            const countryMap = mode === 'country' ? buildCountryColorMap(networkInsts) : {};
            const fontColor = document.body.classList.contains('dark-mode') ? '#ffffff' : '#111827';

            let aggWorks = 0;
            let aggCitations = 0;
            const typeCounts = {};

            const nodes = [];
            const edges = [];

            for (let i = 0; i < networkInsts.length; i++) {
                const inst = networkInsts[i];
                const isSeed = i === 0;
                aggWorks += (inst.w || 0);
                aggCitations += (inst.cb || 0);
                if (inst.t) typeCounts[inst.t] = (typeCounts[inst.t] || 0) + 1;

                nodes.push({
                    id: inst.id,
                    label: isSeed
                        ? (inst.n.length > 30 ? inst.n.substring(0, 27) + '...' : inst.n)
                        : (inst.n.length > 22 ? inst.n.substring(0, 19) + '...' : inst.n),
                    title: `${inst.n}\n${inst.t} • ${inst.o} • ${inst.c}\nWorks: ${(inst.w || 0).toLocaleString()} • h-index: ${inst.h || 0}`,
                    color: {
                        background: getNodeColor(inst, mode, countryMap),
                        border: isSeed ? '#1d4ed8' : '#2B7CE9'
                    },
                    font: { color: fontColor },
                    value: isSeed ? Math.sqrt(inst.w || 1) * 2 : Math.sqrt(inst.w || 1),
                    size: isSeed ? 30 : undefined,
                    borderWidth: isSeed ? 3 : 1
                });

                if (!isSeed) {
                    edges.push({ from: seed.id, to: inst.id });
                }
            }

            if (toolbar && summaryText) {
                const esc = window.escapeHtml || (s => String(s ?? ''));
                const peerCount = nodes.length - 1;
                summaryText.textContent = peerCount > 0
                    ? `${peerCount.toLocaleString()} related institution${peerCount === 1 ? '' : 's'} across ${countriesInGraph.size} countr${countriesInGraph.size === 1 ? 'y' : 'ies'}`
                    : 'No shared lineage institutions recorded in OpenAlex for this seed';

                if (aggPills) {
                    if (peerCount > 0) {
                        const topTypes = Object.entries(typeCounts)
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 3)
                            .map(([t, cnt]) => `${cnt} ${t}${cnt > 1 ? 's' : ''}`)
                            .join(' · ');
                        aggPills.innerHTML = `
                            <span class="agg-pill">📚 ${formatCompact(aggWorks)} aggregate works</span>
                            <span class="agg-pill">❝ ${formatCompact(aggCitations)} citations</span>
                            <span class="agg-pill">${esc(topTypes)}</span>
                        `;
                    } else {
                        aggPills.innerHTML = '';
                    }
                }

                toolbar.classList.remove('hidden');
                if (mapLineageBtn) {
                    mapLineageBtn.style.display = peerCount > 0 ? 'inline-flex' : 'none';
                }
            }

            currentNodesDataSet = new vis.DataSet(nodes);
            const data = {
                nodes: currentNodesDataSet,
                edges: new vis.DataSet(edges)
            };

            const options = {
                nodes: {
                    shape: 'dot',
                    scaling: { label: { min: 8, max: 20 } },
                    font: { face: 'Inter' }
                },
                edges: {
                    color: { inherit: 'from', opacity: 0.5 },
                    smooth: { type: 'continuous' }
                },
                physics: {
                    enabled: true,
                    stabilization: { iterations: 150 },
                    barnesHut: { gravitationalConstant: -2000, springLength: 150 }
                },
                interaction: { hover: true, tooltipDelay: 200 }
            };

            if (network) network.destroy();
            network = new vis.Network(container, data, options);

            network.on('click', (params) => {
                if (params.nodes.length > 0) {
                    const nodeId = params.nodes[0];
                    if (window.showDetail) window.showDetail(nodeId);
                }
            });
        } catch (err) {
            console.error('Error rendering network:', err);
            const esc = window.escapeHtml || (s => String(s ?? ''));
            placeholder.style.display = 'block';
            if (summaryText && toolbar) {
                summaryText.innerHTML = `<span style="color:#ef4444">Error rendering network: ${esc(err.message)}</span>`;
                toolbar.classList.remove('hidden');
            }
        }
    };

    // Acronym-aware search for seed selection
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const query = e.target.value.trim();
            if (query.length < 2) {
                searchResults.classList.add('hidden');
                return;
            }

            const esc = window.escapeHtml || (s => String(s ?? ''));
            let matches = [];
            if (window.scanSearch) {
                matches = window.scanSearch(query, 10)
                    .map(id => window.appState.dataById[id])
                    .filter(Boolean);
            } else {
                const qLow = query.toLowerCase();
                matches = window.appState.allData
                    .filter(inst => inst.n.toLowerCase().includes(qLow))
                    .slice(0, 10);
            }

            if (matches.length > 0) {
                searchResults.innerHTML = matches.map(m => `
                    <div class="search-result-item" data-id="${esc(m.id)}">
                        <div class="search-result-name">${esc(m.n)}</div>
                        <div class="search-result-meta">${esc(m.t)} • ${esc(m.c)}</div>
                    </div>
                `).join('');
                searchResults.classList.remove('hidden');

                searchResults.querySelectorAll('.search-result-item').forEach(item => {
                    item.onclick = () => {
                        const id = item.dataset.id;
                        const selected = window.appState.dataById[id];
                        if (selected) searchInput.value = selected.n;
                        searchResults.classList.add('hidden');
                        window.renderNetwork(id);
                    };
                });
            } else {
                searchResults.innerHTML = '<div class="search-result-item"><span class="search-result-meta">No matches found</span></div>';
                searchResults.classList.remove('hidden');
            }
        });

        document.addEventListener('click', (e) => {
            if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
                searchResults.classList.add('hidden');
            }
        });
    }

    window.showNetwork = function(id) {
        if (window.switchToView) {
            window.switchToView('network');
        } else {
            const networkTab = document.querySelector('.nav-tab[data-view="network"]');
            if (networkTab) networkTab.click();
        }
        window.renderNetwork(id);
    };

    function clearNetwork() {
        if (network) {
            network.destroy();
            network = null;
        }
        currentNodesDataSet = null;
        currentSeed = null;
        currentNetworkInsts = [];
        container.style.display = 'none';
        if (helpText) helpText.style.display = 'block';
        if (placeholder) placeholder.classList.remove('compact');
        if (toolbar) toolbar.classList.add('hidden');
        if (aggPills) aggPills.innerHTML = '';
        if (clearBtn) clearBtn.style.display = 'none';
        if (searchInput) searchInput.value = '';
    }

    if (clearBtn) {
        clearBtn.onclick = clearNetwork;
    }
})();
