(function() {
    let network = null;
    let currentNodesDataSet = null;
    let currentSeed = null;

    const container = document.getElementById('network-graph');
    const placeholder = document.querySelector('.network-placeholder');
    const helpText = document.getElementById('network-help-text');
    const searchInput = document.getElementById('network-search-input');
    const searchResults = document.getElementById('network-search-results');
    const clearBtn = document.getElementById('clear-network');
    const toolbar = document.getElementById('network-toolbar');
    const summaryText = document.getElementById('network-summary-text');
    const mapLineageBtn = document.getElementById('network-map-lineage-btn');

    const VIS_NETWORK_URL = 'https://unpkg.com/vis-network/standalone/umd/vis-network.min.js';

    window.addEventListener('themeChanged', () => {
        if (!currentNodesDataSet) return;
        const fontColor = document.body.classList.contains('dark-mode') ? '#ffffff' : '#111827';
        const updates = currentNodesDataSet.getIds().map(id => ({
            id,
            font: { color: fontColor }
        }));
        currentNodesDataSet.update(updates);
    });

    if (mapLineageBtn) {
        mapLineageBtn.onclick = () => {
            if (currentSeed && currentSeed.l && window.setLineageFilter) {
                window.setLineageFilter(currentSeed.l, currentSeed.n);
            }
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

            const nodes = [];
            const edges = [];
            const countriesInGraph = new Set();
            if (seed.c) countriesInGraph.add(seed.c);

            const fontColor = document.body.classList.contains('dark-mode') ? '#ffffff' : '#111827';

            // 1. Add Seed Node
            const seedColor = window.getColorForType ? window.getColorForType(seed.t) : '#97C2FC';
            nodes.push({
                id: seed.id,
                label: seed.n.length > 30 ? seed.n.substring(0, 27) + '...' : seed.n,
                title: `${seed.n} (${seed.t} • ${seed.c})`,
                color: { background: seedColor, border: '#2B7CE9' },
                font: { color: fontColor },
                value: Math.sqrt(seed.w || 1) * 2,
                size: 30,
                borderWidth: 3
            });

            // 2. Find Related Institutions (One-pass optimization)
            if (seed.l && Array.isArray(seed.l)) {
                const seedLineages = new Set(seed.l);
                const allInsts = window.appState.allData;

                for (let i = 0; i < allInsts.length; i++) {
                    const other = allInsts[i];
                    if (other.id === seed.id) continue;

                    if (other.l && Array.isArray(other.l)) {
                        let shared = false;
                        for (let j = 0; j < other.l.length; j++) {
                            if (seedLineages.has(other.l[j])) {
                                shared = true;
                                break;
                            }
                        }

                        if (shared) {
                            if (other.c) countriesInGraph.add(other.c);
                            const otherColor = window.getColorForType ? window.getColorForType(other.t) : '#97C2FC';
                            nodes.push({
                                id: other.id,
                                label: other.n.length > 22 ? other.n.substring(0, 19) + '...' : other.n,
                                title: `${other.n} (${other.t} • ${other.c})`,
                                color: { background: otherColor, border: '#2B7CE9' },
                                font: { color: fontColor },
                                value: Math.sqrt(other.w || 1)
                            });
                            edges.push({ from: seed.id, to: other.id });
                        }
                    }
                }
            }

            if (toolbar && summaryText) {
                const peerCount = nodes.length - 1;
                summaryText.textContent = peerCount > 0
                    ? `${peerCount.toLocaleString()} related institution${peerCount === 1 ? '' : 's'} across ${countriesInGraph.size} countr${countriesInGraph.size === 1 ? 'y' : 'ies'}`
                    : 'No shared lineage institutions recorded in OpenAlex for this seed';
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

    // Integrate with acronym-aware search for seed selection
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

    // Global listener to trigger from detail panel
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
        container.style.display = 'none';
        if (helpText) helpText.style.display = 'block';
        if (placeholder) placeholder.classList.remove('compact');
        if (toolbar) toolbar.classList.add('hidden');
        if (clearBtn) clearBtn.style.display = 'none';
        if (searchInput) searchInput.value = '';
    }

    if (clearBtn) {
        clearBtn.onclick = clearNetwork;
    }
})();
