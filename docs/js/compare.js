(function() {
    const floatBtn = document.getElementById('compare-float-btn');
    const compareModal = document.getElementById('compare-modal');
    const compareCount = document.getElementById('compare-count');
    const closeCompare = document.getElementById('close-compare');
    const compareView = document.getElementById('compare-content-view');
    const shareCompareBtn = document.getElementById('share-compare-btn');
    const clearCompareBtn = document.getElementById('clear-compare-btn');
    const radarSection = document.getElementById('compare-radar-section');
    const radarWrap = document.getElementById('compare-radar-canvas-wrap');
    const toggleRadarBtn = document.getElementById('toggle-compare-radar-btn');

    const CHART_JS_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
    const SERIES_COLORS = [
        { stroke: '#3b82f6', fill: 'rgba(59, 130, 246, 0.18)' },
        { stroke: '#10b981', fill: 'rgba(16, 185, 129, 0.18)' },
        { stroke: '#f59e0b', fill: 'rgba(245, 158, 11, 0.18)' },
        { stroke: '#ec4899', fill: 'rgba(236, 72, 153, 0.18)' }
    ];

    let radarChart = null;
    let isRadarCollapsed = false;

    window.addEventListener('compareListUpdated', updateUI);
    window.addEventListener('themeChanged', () => {
        if (!compareModal.classList.contains('hidden')) {
            renderComparison();
        }
    });

    if (toggleRadarBtn && radarWrap) {
        toggleRadarBtn.onclick = () => {
            isRadarCollapsed = !isRadarCollapsed;
            radarWrap.classList.toggle('hidden', isRadarCollapsed);
            toggleRadarBtn.textContent = isRadarCollapsed ? 'Show Chart' : 'Hide Chart';
        };
    }

    window.openComparisonModal = function() {
        renderComparison();
        compareModal.classList.remove('hidden');
    };

    floatBtn.onclick = window.openComparisonModal;

    closeCompare.onclick = () => {
        compareModal.classList.add('hidden');
    };

    compareModal.addEventListener('click', (e) => {
        if (e.target === compareModal) compareModal.classList.add('hidden');
    });

    if (clearCompareBtn) {
        clearCompareBtn.onclick = () => {
            window.appState.compareList = [];
            window.dispatchEvent(new CustomEvent('compareListUpdated'));
        };
    }

    if (shareCompareBtn) {
        shareCompareBtn.onclick = () => {
            const ids = window.appState.compareList;
            if (!ids || ids.length === 0 || !window.copyTextToClipboard) return;
            const url = `${window.location.origin}${window.location.pathname}?compare=${ids.map(encodeURIComponent).join(',')}`;
            window.copyTextToClipboard(url).then(() => {
                const orig = shareCompareBtn.textContent;
                shareCompareBtn.textContent = '✓ Link Copied';
                setTimeout(() => {
                    shareCompareBtn.textContent = orig;
                }, 1600);
            });
        };
    }

    function updateUI() {
        const count = window.appState.compareList.length;
        compareCount.textContent = count;
        if (count > 0) {
            floatBtn.classList.remove('hidden');
            if (!compareModal.classList.contains('hidden')) {
                renderComparison();
            }
        } else {
            floatBtn.classList.add('hidden');
            compareModal.classList.add('hidden');
        }
    }

    function removeInstitution(id) {
        const list = window.appState.compareList;
        const idx = list.indexOf(id);
        if (idx > -1) {
            list.splice(idx, 1);
            window.dispatchEvent(new CustomEvent('compareListUpdated'));
        }
    }

    function getSharedLineageWithOthers(inst, allSelected) {
        if (!inst || !inst.l || allSelected.length < 2) return 0;
        const otherIds = new Set();
        allSelected.forEach(other => {
            if (other.id !== inst.id && other.l) {
                other.l.forEach(lid => otherIds.add(lid));
            }
        });
        return inst.l.filter(lid => otherIds.has(lid)).length;
    }

    async function renderRadar(data) {
        if (!radarSection) return;
        if (data.length < 2) {
            radarSection.classList.add('hidden');
            if (radarChart) {
                radarChart.destroy();
                radarChart = null;
            }
            return;
        }

        radarSection.classList.remove('hidden');
        await window.loadScriptOnce(CHART_JS_URL);

        const canvas = document.getElementById('compare-radar-chart');
        if (!canvas) return;
        if (radarChart) radarChart.destroy();

        const rawMetrics = data.map(d => {
            const w = d.w || 0;
            const cb = d.cb || 0;
            const cpp = w > 0 ? cb / w : 0;
            const h = d.h || 0;
            const fields = (d.f && d.f.length) || 0;
            return [w, cb, cpp, h, fields];
        });

        const maxes = [0, 1, 2, 3, 4].map(col => Math.max(1e-9, ...rawMetrics.map(m => m[col])));
        const axisLabels = ['Works', 'Citations', 'Citations / Work', 'h-index', 'Disciplines'];

        const isDark = document.body.classList.contains('dark-mode');
        const textColor = isDark ? '#e5e7eb' : '#374151';
        const gridColor = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.09)';

        const datasets = data.map((inst, idx) => {
            const c = SERIES_COLORS[idx % SERIES_COLORS.length];
            const raw = rawMetrics[idx];
            return {
                label: inst.n.length > 34 ? inst.n.slice(0, 31) + '…' : inst.n,
                data: raw.map((val, col) => Math.round((val / maxes[col]) * 100)),
                rawValues: raw,
                borderColor: c.stroke,
                backgroundColor: c.fill,
                pointBackgroundColor: c.stroke,
                borderWidth: 2,
                pointRadius: 3
            };
        });

        radarChart = new Chart(canvas.getContext('2d'), {
            type: 'radar',
            data: {
                labels: axisLabels,
                datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    r: {
                        min: 0,
                        max: 100,
                        ticks: { display: false, stepSize: 25 },
                        grid: { color: gridColor },
                        angleLines: { color: gridColor },
                        pointLabels: { color: textColor, font: { size: 11, weight: '600' } }
                    }
                },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: textColor, boxWidth: 12, font: { size: 11 } }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const raw = ctx.dataset.rawValues[ctx.dataIndex];
                                const formatted = ctx.dataIndex === 2
                                    ? raw.toFixed(1)
                                    : Math.round(raw).toLocaleString();
                                return `${ctx.dataset.label}: ${formatted} (${ctx.parsed.r}% of leader)`;
                            }
                        }
                    }
                }
            }
        });
    }

    function renderComparison() {
        const esc = window.escapeHtml || (s => String(s ?? ''));
        const ids = window.appState.compareList;
        const data = ids.map(id => window.appState.dataById[id]).filter(Boolean);

        if (data.length === 0) {
            if (radarSection) radarSection.classList.add('hidden');
            compareView.innerHTML = `
                <div style="grid-column: 1 / -1; text-align: center; padding: 40px;">
                    <p>No institutions selected for comparison.</p>
                    <button id="close-empty-compare" class="detail-btn" style="width:auto; margin: 20px auto;">Close</button>
                </div>`;
            const closeBtn = document.getElementById('close-empty-compare');
            if (closeBtn) closeBtn.onclick = () => compareModal.classList.add('hidden');
            return;
        }

        renderRadar(data);

        const multi = data.length > 1;
        const datedYears = data.map(d => d.y).filter(Boolean);
        const minFounded = datedYears.length > 1 ? Math.min(...datedYears) : null;
        const maxWorks = multi ? Math.max(...data.map(d => d.w || 0)) : -1;
        const maxCitations = multi ? Math.max(...data.map(d => d.cb || 0)) : -1;
        const maxH = multi ? Math.max(...data.map(d => d.h || 0)) : -1;
        const cpps = data.map(d => (d.w || 0) > 0 ? (d.cb || 0) / d.w : 0);
        const maxCpp = multi ? Math.max(...cpps) : -1;

        let html = '';

        data.forEach((inst, i) => {
            const w = inst.w || 0;
            const cb = inst.cb || 0;
            const h = inst.h || 0;
            const cpp = cpps[i];
            const color = window.getColorForType ? window.getColorForType(inst.t) : '#4363d8';
            const seriesStroke = SERIES_COLORS[i % SERIES_COLORS.length].stroke;
            const sharedCount = getSharedLineageWithOthers(inst, data);

            html += `
                <div class="compare-col" style="border-top: 3px solid ${seriesStroke}; padding-top: 12px; border-radius: 4px;">
                    <div class="compare-item-header">
                        <h2 class="inst-name" style="font-size: 1.15rem;"><span class="color-dot" style="background:${color}; vertical-align: middle;"></span>${esc(inst.n)}</h2>
                        <div class="inst-meta">${esc(inst.t)} • ${esc(inst.c)}</div>
                        <div style="display: flex; justify-content: center; gap: 8px; margin-top: 12px;">
                            <button type="button" class="view-on-map-compare mini-action-btn" data-id="${esc(inst.id)}" style="flex: initial;">🗺️ Map</button>
                            <button type="button" class="remove-from-compare mini-action-btn danger-outline" data-id="${esc(inst.id)}" style="flex: initial;">Remove</button>
                        </div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Institution Type</div>
                        <div class="compare-value">${esc(inst.t)}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Ownership &amp; Profit</div>
                        <div class="compare-value">${esc(inst.o)}${inst.p && inst.p !== 'Unknown' ? ' • ' + esc(inst.p) : ''}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Country</div>
                        <div class="compare-value">${esc(inst.c)}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Founded</div>
                        <div class="compare-value ${minFounded != null && inst.y === minFounded ? 'highlight' : ''}">${inst.y || '—'}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Works Count</div>
                        <div class="compare-value ${multi && maxWorks > 0 && w === maxWorks ? 'highlight' : ''}">${w.toLocaleString()}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Citations</div>
                        <div class="compare-value ${multi && maxCitations > 0 && cb === maxCitations ? 'highlight' : ''}">${cb.toLocaleString()}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Citations / Work</div>
                        <div class="compare-value ${multi && maxCpp > 0 && Math.abs(cpp - maxCpp) < 1e-6 ? 'highlight' : ''}">${cpp.toFixed(1)}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">h-index</div>
                        <div class="compare-value ${multi && maxH > 0 && h === maxH ? 'highlight' : ''}">${h}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Shared Lineage with Selection</div>
                        <div class="compare-value">${multi ? sharedCount + ' shared ID' + (sharedCount === 1 ? '' : 's') : 'Select another to check'}</div>
                    </div>

                    <div class="compare-row">
                        <div class="compare-label">Disciplines</div>
                        <div class="tag-list" style="margin-top: 8px;">
                            ${(inst.f || []).slice(0, 10).map(f => `<span class="tag">${esc(f)}</span>`).join('')}
                            ${inst.f && inst.f.length > 10 ? `<span class="tag">+${inst.f.length - 10}</span>` : ''}
                            ${(!inst.f || inst.f.length === 0) ? '<span class="inst-meta">—</span>' : ''}
                        </div>
                    </div>
                </div>
            `;
        });

        compareView.innerHTML = html;

        compareView.querySelectorAll('.remove-from-compare').forEach(btn => {
            btn.onclick = () => removeInstitution(btn.dataset.id);
        });

        compareView.querySelectorAll('.view-on-map-compare').forEach(btn => {
            btn.onclick = () => {
                compareModal.classList.add('hidden');
                if (window.flyToInstitution) window.flyToInstitution(btn.dataset.id);
            };
        });
    }
})();
