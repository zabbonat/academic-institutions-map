(function() {
    let countryChart = null;
    let typeChart = null;
    let ownershipChart = null;
    let profitChart = null;
    let worksTypeChart = null;
    let disciplineChart = null;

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
            if (d.y) datedCount++;
            if (h > maxH) maxH = h;
            hHist[Math.min(hHist.length - 1, Math.max(0, h))]++;

            if (d.c) countryCounts[d.c] = (countryCounts[d.c] || 0) + 1;
            if (d.t) {
                typeCounts[d.t] = (typeCounts[d.t] || 0) + 1;
                typeWorks[d.t] = (typeWorks[d.t] || 0) + w;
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

        // Fast exact median h-index from histogram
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

        // 1. Country Distribution (Top 15)
        const topCountries = Object.entries(countryCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15);

        renderBarChart('country-chart', countryChart,
            topCountries.map(c => c[0]),
            topCountries.map(c => c[1]),
            'Institutions',
            (chart) => countryChart = chart
        );

        // 2. Type Distribution
        const typeEntries = Object.entries(typeCounts).sort((a, b) => b[1] - a[1]);
        const typeLabels = typeEntries.map(e => e[0]);
        const typeColors = typeLabels.map(t => window.getColorForType ? window.getColorForType(t) : '#4363d8');
        renderPieChart('type-chart', typeChart,
            typeLabels,
            typeEntries.map(e => e[1]),
            (chart) => typeChart = chart,
            typeColors
        );

        // 3. Ownership Structure
        const ownColorMap = { 'Public': '#3b82f6', 'Private': '#ef4444', 'Hybrid': '#f59e0b' };
        const ownEntries = Object.entries(ownCounts).sort((a, b) => b[1] - a[1]);
        const ownLabels = ownEntries.map(e => e[0]);
        const ownColors = ownLabels.map((o, idx) => ownColorMap[o] || window.appState.colorPalette[idx % window.appState.colorPalette.length]);
        renderPieChart('ownership-chart', ownershipChart,
            ownLabels,
            ownEntries.map(e => e[1]),
            (chart) => ownershipChart = chart,
            ownColors
        );

        // 4. Profit Status
        if (document.getElementById('profit-chart')) {
            const profColorMap = { 'Nonprofit': '#10b981', 'For-Profit': '#f97316' };
            const profEntries = Object.entries(profCounts).sort((a, b) => b[1] - a[1]);
            const profLabels = profEntries.map(e => e[0]);
            const profColors = profLabels.map((p, idx) => profColorMap[p] || window.appState.colorPalette[idx % window.appState.colorPalette.length]);
            renderPieChart('profit-chart', profitChart,
                profLabels,
                profEntries.map(e => e[1]),
                (chart) => profitChart = chart,
                profColors
            );
        }

        // 5. Scholarly Works by Institution Type
        if (document.getElementById('works-type-chart')) {
            const worksTypeEntries = Object.entries(typeWorks).sort((a, b) => b[1] - a[1]);
            const wtLabels = worksTypeEntries.map(e => e[0]);
            const wtColors = wtLabels.map(t => window.getColorForType ? window.getColorForType(t) : '#3b82f6');
            renderBarChart('works-type-chart', worksTypeChart,
                wtLabels,
                worksTypeEntries.map(e => e[1]),
                'Total Works',
                (chart) => worksTypeChart = chart,
                wtColors
            );
        }

        // 6. Top 12 Research Disciplines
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
                'rgb(16, 185, 129)'
            );
        }
    };

    function renderBarChart(id, chartObj, labels, data, label, callback, bgColors, borderColors) {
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

    function renderPieChart(id, chartObj, labels, data, callback, colors) {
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
