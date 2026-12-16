(function() {
    let countryChart = null;
    let typeChart = null;
    let ownershipChart = null;
    let profitChart = null;
    let worksTypeChart = null;
    let typeOwnershipChart = null;
    let historicalWavesChart = null;
    let disciplineChart = null;

    const ERAS = [
        { label: 'Pre-1800', min: 0, max: 1799 },
        { label: '1800–1849', min: 1800, max: 1849 },
        { label: '1850–1899', min: 1850, max: 1899 },
        { label: '1900–1944', min: 1900, max: 1944 },
        { label: '1945–1969', min: 1945, max: 1969 },
        { label: '1970–1989', min: 1970, max: 1989 },
        { label: '1990–2009', min: 1990, max: 2009 },
        { label: '2010–2025', min: 2010, max: 2030 }
    ];

    const CANONICAL_TYPES = [
        'University',
        'Research Institute',
        'Company',
        'Hospital',
        'Government Agency',
        'Association',
        'Funder',
        'Other'
    ];

    function getEraIndex(y) {
        if (!y) return -1;
        if (y < 1800) return 0;
        if (y < 1850) return 1;
        if (y < 1900) return 2;
        if (y < 1945) return 3;
        if (y < 1970) return 4;
        if (y < 1990) return 5;
        if (y < 2010) return 6;
        return 7;
    }

    function refreshIfActive() {
        const dashboardView = document.getElementById('dashboard-view');
        if (dashboardView && dashboardView.classList.contains('active')) {
            window.renderDashboard();
        }
    }

    window.addEventListener('filtersApplied', refreshIfActive);
    window.addEventListener('themeChanged', refreshIfActive);

    const CHART_JS_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';

    function formatCompact(num) {
        if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
        if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
        if (num >= 1e4) return (num / 1e3).toFixed(1) + 'K';
        return num.toLocaleString();
    }

    window.renderDashboard = async function() {
        const data = window.appState.currentFilteredData || window.appState.allData || [];

        const countryCounts = {};
        const typeCounts = {};
        const typeWorks = {};
        const ownCounts = {};
        const profCounts = {};
        const discCounts = {};
        const typeOwnMatrix = {}; // type -> { Public: 0, Private: 0, Hybrid: 0 }
        const eraTypeMatrix = {}; // type -> Array(ERAS.length)

        CANONICAL_TYPES.forEach(t => {
            typeOwnMatrix[t] = { Public: 0, Private: 0, Hybrid: 0 };
            eraTypeMatrix[t] = new Array(ERAS.length).fill(0);
        });

        let totalWorks = 0;
        let totalCitations = 0;
        let datedCount = 0;
        let maxH = 0;
        const hHist = new Int32Array(2500);

        for (let i = 0; i < data.length; i++) {
            const d = data[i];
            const w = d.w || 0;
            const cb = d.cb || 0;
            const h = d.h || 0;

            totalWorks += w;
            totalCitations += cb;
            if (d.y) {
                datedCount++;
                const eIdx = getEraIndex(d.y);
                if (eIdx >= 0 && d.t) {
                    if (!eraTypeMatrix[d.t]) eraTypeMatrix[d.t] = new Array(ERAS.length).fill(0);
                    eraTypeMatrix[d.t][eIdx]++;
                }
            }
            if (h > maxH) maxH = h;
            hHist[Math.min(hHist.length - 1, Math.max(0, h))]++;

            if (d.c) countryCounts[d.c] = (countryCounts[d.c] || 0) + 1;
            if (d.t) {
                typeCounts[d.t] = (typeCounts[d.t] || 0) + 1;
                typeWorks[d.t] = (typeWorks[d.t] || 0) + w;
                if (d.o) {
                    if (!typeOwnMatrix[d.t]) typeOwnMatrix[d.t] = { Public: 0, Private: 0, Hybrid: 0 };
                    typeOwnMatrix[d.t][d.o] = (typeOwnMatrix[d.t][d.o] || 0) + 1;
                }
            }
            if (d.o) ownCounts[d.o] = (ownCounts[d.o] || 0) + 1;
            if (d.p && d.p !== 'Unknown') {
                profCounts[d.p] = (profCounts[d.p] || 0) + 1;
            }
            if (d.f && Array.isArray(d.f)) {
                for (let j = 0; j < d.f.length; j++) {
                    const f = d.f[j];
                    discCounts[f] = (discCounts[f] || 0) + 1;
                }
            }
        }

        // Fast exact median h-index
        let medianH = 0;
        if (data.length > 0) {
            const target = Math.ceil(data.length / 2);
            let acc = 0;
            for (let h = 0; h < hHist.length; h++) {
                acc += hHist[h];
                if (acc >= target) {
                    medianH = h;
                    break;
                }
            }
        }

        // Update KPI cards
        const kpiInst = document.getElementById('kpi-institutions');
        const kpiCountriesSub = document.getElementById('kpi-countries-sub');
        const kpiWorks = document.getElementById('kpi-works');
        const kpiWorksSub = document.getElementById('kpi-works-sub');
        const kpiCitations = document.getElementById('kpi-citations');
        const kpiCppSub = document.getElementById('kpi-cpp-sub');
        const kpiH = document.getElementById('kpi-hindex');
        const kpiDatedSub = document.getElementById('kpi-dated-sub');

        const numCountries = Object.keys(countryCounts).length;
        if (kpiInst) kpiInst.textContent = data.length.toLocaleString();
        if (kpiCountriesSub) kpiCountriesSub.textContent = `Across ${numCountries.toLocaleString()} countries & territories`;
        if (kpiWorks) kpiWorks.textContent = formatCompact(totalWorks);
        if (kpiWorksSub) kpiWorksSub.textContent = `${totalWorks.toLocaleString()} indexed publications`;
        if (kpiCitations) kpiCitations.textContent = formatCompact(totalCitations);
        if (kpiCppSub) kpiCppSub.textContent = `${totalWorks > 0 ? (totalCitations / totalWorks).toFixed(1) : '0.0'} citations per work`;
        if (kpiH) kpiH.textContent = data.length > 0 ? `${medianH} / ${maxH}` : '0 / 0';
        if (kpiDatedSub) kpiDatedSub.textContent = `${datedCount.toLocaleString()} with known founding year`;

        await window.loadScriptOnce(CHART_JS_URL);

        // 1. Country Distribution (Top 15) -> Click filters by country & selects it in Country Snapshot picker
        const topCountries = Object.entries(countryCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15);

        renderBarChart('country-chart', countryChart,
            topCountries.map(c => c[0]),
            topCountries.map(c => c[1]),
            'Institutions',
            (chart) => countryChart = chart,
            null,
            null,
            (clickedCountry) => {
                const dashCountrySel = document.getElementById('dashboard-country-select');
                if (dashCountrySel) dashCountrySel.value = clickedCountry;
                if (window.setSingleCountryFilter) window.setSingleCountryFilter(clickedCountry, false);
            }
        );

        // 2. Type Distribution -> Click isolates/restores Type
        const typeEntries = Object.entries(typeCounts).sort((a, b) => b[1] - a[1]);
        const typeLabels = typeEntries.map(e => e[0]);
        const typeColors = typeLabels.map(t => window.getColorForType ? window.getColorForType(t) : '#4363d8');
        renderPieChart('type-chart', typeChart,
            typeLabels,
            typeEntries.map(e => e[1]),
            (chart) => typeChart = chart,
            typeColors,
            (clickedType) => {
                if (window.toggleSingleTypeFilter) window.toggleSingleTypeFilter(clickedType);
            }
        );

        // 3. Ownership Structure -> Click isolates/restores Ownership
        const ownColorMap = { 'Public': '#3b82f6', 'Private': '#ef4444', 'Hybrid': '#f59e0b' };
        const ownEntries = Object.entries(ownCounts).sort((a, b) => b[1] - a[1]);
        const ownLabels = ownEntries.map(e => e[0]);
        const ownColors = ownLabels.map((o, idx) => ownColorMap[o] || window.appState.colorPalette[idx % window.appState.colorPalette.length]);
        renderPieChart('ownership-chart', ownershipChart,
            ownLabels,
            ownEntries.map(e => e[1]),
            (chart) => ownershipChart = chart,
            ownColors,
            (clickedOwn) => {
                if (window.toggleSingleOwnershipFilter) window.toggleSingleOwnershipFilter(clickedOwn);
            }
        );

        // 4. Profit Status -> Click isolates/restores Profit Status
        if (document.getElementById('profit-chart')) {
            const profColorMap = { 'Nonprofit': '#10b981', 'For-Profit': '#f97316' };
            const profEntries = Object.entries(profCounts).sort((a, b) => b[1] - a[1]);
            const profLabels = profEntries.map(e => e[0]);
            const profColors = profLabels.map((p, idx) => profColorMap[p] || window.appState.colorPalette[idx % window.appState.colorPalette.length]);
            renderPieChart('profit-chart', profitChart,
                profLabels,
                profEntries.map(e => e[1]),
                (chart) => profitChart = chart,
                profColors,
                (clickedProf) => {
                    if (window.toggleSingleProfitFilter) window.toggleSingleProfitFilter(clickedProf);
                }
            );
        }

        // 5. Scholarly Works by Institution Type -> Click isolates/restores Type
        if (document.getElementById('works-type-chart')) {
            const worksTypeEntries = Object.entries(typeWorks).sort((a, b) => b[1] - a[1]);
            const wtLabels = worksTypeEntries.map(e => e[0]);
            const wtColors = wtLabels.map(t => window.getColorForType ? window.getColorForType(t) : '#3b82f6');
            renderBarChart('works-type-chart', worksTypeChart,
                wtLabels,
                worksTypeEntries.map(e => e[1]),
                'Total Works',
                (chart) => worksTypeChart = chart,
                wtColors,
                wtColors,
                (clickedType) => {
                    if (window.toggleSingleTypeFilter) window.toggleSingleTypeFilter(clickedType);
                }
            );
        }

        // 6. Institution Type x Ownership Stacked Matrix
        if (document.getElementById('type-ownership-chart')) {
            const activeTypeLabels = Object.keys(typeOwnMatrix)
                .filter(t => (typeCounts[t] || 0) > 0)
                .sort((a, b) => (typeCounts[b] || 0) - (typeCounts[a] || 0));
            renderTypeOwnershipChart(activeTypeLabels, typeOwnMatrix, typeCounts);
        }

        // 7. Historical Founding Waves by Institution Type
        if (document.getElementById('historical-waves-chart')) {
            renderHistoricalWavesChart(eraTypeMatrix, typeCounts);
        }

        // 8. Top 12 Research Disciplines -> Click isolates/clears Discipline
        if (document.getElementById('discipline-chart')) {
            const topDisciplines = Object.entries(discCounts)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 12);
            renderBarChart('discipline-chart', disciplineChart,
                topDisciplines.map(d => d[0]),
                topDisciplines.map(d => d[1]),
                'Institutions',
                (chart) => disciplineChart = chart,
                'rgba(16, 185, 129, 0.75)',
                'rgb(16, 185, 129)',
                (clickedField) => {
                    if (window.toggleDisciplineFilter) window.toggleDisciplineFilter(clickedField);
                }
            );
        }
    };

    function attachPointerOnHover(canvasEl) {
        return (event, elements) => {
            canvasEl.style.cursor = elements && elements.length > 0 ? 'pointer' : 'default';
        };
    }

    function renderTypeOwnershipChart(labels, matrix, typeCounts) {
        const el = document.getElementById('type-ownership-chart');
        if (!el) return;
        const ctx = el.getContext('2d');
        if (typeOwnershipChart) typeOwnershipChart.destroy();

        const isDark = document.body.classList.contains('dark-mode');
        const textColor = isDark ? '#e5e7eb' : '#374151';

        const ownDefs = [
            { key: 'Public', color: '#3b82f6' },
            { key: 'Private', color: '#ef4444' },
            { key: 'Hybrid', color: '#f59e0b' }
        ];

        const datasets = ownDefs.map(od => ({
            label: od.key,
            data: labels.map(t => (matrix[t] && matrix[t][od.key]) || 0),
            backgroundColor: od.color,
            borderRadius: 2
        }));

        typeOwnershipChart = new Chart(ctx, {
            type: 'bar',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: 'y',
                onHover: attachPointerOnHover(el),
                onClick: (evt, elements) => {
                    if (elements && elements.length > 0) {
                        const idx = elements[0].index;
                        const clickedType = labels[idx];
                        if (clickedType && window.toggleSingleTypeFilter) {
                            window.toggleSingleTypeFilter(clickedType);
                        }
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
                                const val = ctx.parsed.x || 0;
                                const tName = labels[ctx.dataIndex];
                                const tot = typeCounts[tName] || 0;
                                const pct = tot > 0 ? ((val / tot) * 100).toFixed(1) : '0.0';
                                return `${ctx.dataset.label}: ${val.toLocaleString()} (${pct}% of ${tName})`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: true,
                        ticks: { color: textColor, callback: v => typeof v === 'number' ? formatCompact(v) : v },
                        grid: { display: false }
                    },
                    y: {
                        stacked: true,
                        ticks: { color: textColor },
                        grid: { display: false }
                    }
                }
            }
        });
    }

    function renderHistoricalWavesChart(eraTypeMatrix, typeCounts) {
        const el = document.getElementById('historical-waves-chart');
        if (!el) return;
        const ctx = el.getContext('2d');
        if (historicalWavesChart) historicalWavesChart.destroy();

        const isDark = document.body.classList.contains('dark-mode');
        const textColor = isDark ? '#e5e7eb' : '#374151';

        const orderedTypes = Object.keys(eraTypeMatrix)
            .filter(t => (typeCounts[t] || 0) > 0)
            .sort((a, b) => (typeCounts[b] || 0) - (typeCounts[a] || 0));

        const datasets = orderedTypes.map(t => ({
            label: t,
            data: eraTypeMatrix[t],
            backgroundColor: window.getColorForType ? window.getColorForType(t) : '#4363d8',
            borderRadius: 2
        }));

        historicalWavesChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ERAS.map(e => e.label),
                datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                onHover: attachPointerOnHover(el),
                onClick: (evt, elements) => {
                    if (elements && elements.length > 0) {
                        const dsIdx = elements[0].datasetIndex;
                        const clickedType = orderedTypes[dsIdx];
                        if (clickedType && window.toggleSingleTypeFilter) {
                            window.toggleSingleTypeFilter(clickedType);
                        }
                    }
                },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: textColor, boxWidth: 11, font: { size: 10 } }
                    },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            label: (ctx) => {
                                const val = ctx.parsed.y || 0;
                                if (val === 0) return null;
                                return `${ctx.dataset.label}: ${val.toLocaleString()} founded`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: true,
                        ticks: { color: textColor, font: { size: 11 } },
                        grid: { display: false }
                    },
                    y: {
                        stacked: true,
                        ticks: { color: textColor, callback: v => typeof v === 'number' ? formatCompact(v) : v },
                        grid: { display: false }
                    }
                }
            }
        });
    }

    function renderBarChart(id, chartObj, labels, data, label, callback, bgColors, borderColors, onBarClick) {
        const el = document.getElementById(id);
        if (!el) return;
        const ctx = el.getContext('2d');
        if (chartObj) chartObj.destroy();

        const isDark = document.body.classList.contains('dark-mode');
        const textColor = isDark ? '#e5e7eb' : '#374151';

        const newChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: label,
                    data: data,
                    backgroundColor: bgColors || 'rgba(59, 130, 246, 0.72)',
                    borderColor: borderColors || (Array.isArray(bgColors) ? bgColors : 'rgb(59, 130, 246)'),
                    borderWidth: 1,
                    borderRadius: 3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: 'y',
                onHover: onBarClick ? attachPointerOnHover(el) : undefined,
                onClick: onBarClick ? (evt, elements) => {
                    if (elements && elements.length > 0) {
                        const clickedLabel = labels[elements[0].index];
                        if (clickedLabel) onBarClick(clickedLabel);
                    }
                } : undefined,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            label: (ctx) => `${ctx.dataset.label}: ${(ctx.parsed.x || 0).toLocaleString()}`
                        }
                    }
                },
                scales: {
                    x: {
                        ticks: {
                            color: textColor,
                            callback: (val) => typeof val === 'number' ? formatCompact(val) : val
                        },
                        grid: { display: false }
                    },
                    y: { ticks: { color: textColor }, grid: { display: false } }
                }
            }
        });
        callback(newChart);
    }

    function renderPieChart(id, chartObj, labels, data, callback, colors, onSliceClick) {
        const el = document.getElementById(id);
        if (!el) return;
        const ctx = el.getContext('2d');
        if (chartObj) chartObj.destroy();

        const isDark = document.body.classList.contains('dark-mode');
        const textColor = isDark ? '#e5e7eb' : '#374151';

        const newChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: data,
                    backgroundColor: colors || window.appState.colorPalette,
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                onHover: onSliceClick ? attachPointerOnHover(el) : undefined,
                onClick: onSliceClick ? (evt, elements) => {
                    if (elements && elements.length > 0) {
                        const clickedLabel = labels[elements[0].index];
                        if (clickedLabel) onSliceClick(clickedLabel);
                    }
                } : undefined,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: textColor, boxWidth: 12, font: { size: 10 } }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const val = ctx.parsed || 0;
                                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                                const pct = total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';
                                return `${ctx.label}: ${val.toLocaleString()} (${pct}%)`;
                            }
                        }
                    }
                }
            }
        });
        callback(newChart);
    }
})();
