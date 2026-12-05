(function() {
    let countryChart = null;
    let typeChart = null;
    let ownershipChart = null;
    let profitChart = null;

    window.addEventListener('filtersApplied', () => {
        const dashboardView = document.getElementById('dashboard-view');
        if (dashboardView && dashboardView.classList.contains('active')) {
            window.renderDashboard();
        }
    });

    const CHART_JS_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';

    window.renderDashboard = async function() {
        const data = window.appState.currentFilteredData || window.appState.allData;
        if (!data || data.length === 0) return;
        await window.loadScriptOnce(CHART_JS_URL);

        // 1. Country Distribution
        const countryCounts = {};
        data.forEach(d => {
            countryCounts[d.c] = (countryCounts[d.c] || 0) + 1;
        });
        const topCountries = Object.entries(countryCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15);

        renderBarChart('country-chart', countryChart, 
            topCountries.map(c => c[0]), 
            topCountries.map(c => c[1]), 
            'Institutions per Country', 
            (chart) => countryChart = chart
        );

        // 2. Type Distribution
        const typeCounts = {};
        data.forEach(d => {
            typeCounts[d.t] = (typeCounts[d.t] || 0) + 1;
        });
        const typeLabels = Object.keys(typeCounts);
        const typeColors = typeLabels.map(t => window.getColorForType ? window.getColorForType(t) : '#4363d8');
        renderPieChart('type-chart', typeChart, 
            typeLabels, 
            Object.values(typeCounts), 
            (chart) => typeChart = chart,
            typeColors
        );

        // 3. Ownership Structure
        const ownCounts = {};
        data.forEach(d => {
            ownCounts[d.o] = (ownCounts[d.o] || 0) + 1;
        });
        const ownColorMap = { 'Public': '#3b82f6', 'Private': '#ef4444', 'Hybrid': '#f59e0b' };
        const ownLabels = Object.keys(ownCounts);
        const ownColors = ownLabels.map((o, idx) => ownColorMap[o] || window.appState.colorPalette[idx % window.appState.colorPalette.length]);
        renderPieChart('ownership-chart', ownershipChart, 
            ownLabels, 
            Object.values(ownCounts), 
            (chart) => ownershipChart = chart,
            ownColors
        );

        // 4. Profit Status
        const profitEl = document.getElementById('profit-chart');
        if (profitEl) {
            const profCounts = {};
            data.forEach(d => {
                if (d.p && d.p !== 'Unknown') {
                    profCounts[d.p] = (profCounts[d.p] || 0) + 1;
                }
            });
            const profColorMap = { 'Nonprofit': '#10b981', 'For-Profit': '#f97316' };
            const profLabels = Object.keys(profCounts);
            const profColors = profLabels.map((p, idx) => profColorMap[p] || window.appState.colorPalette[idx % window.appState.colorPalette.length]);
            renderPieChart('profit-chart', profitChart,
                profLabels,
                Object.values(profCounts),
                (chart) => profitChart = chart,
                profColors
            );
        }
    };

    function renderBarChart(id, chartObj, labels, data, label, callback) {
        const ctx = document.getElementById(id).getContext('2d');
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
                    backgroundColor: 'rgba(59, 130, 246, 0.7)',
                    borderColor: 'rgb(59, 130, 246)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: 'y',
                plugins: {
                    legend: { display: false },
                    tooltip: { mode: 'index', intersect: false }
                },
                scales: {
                    x: { ticks: { color: textColor }, grid: { display: false } },
                    y: { ticks: { color: textColor }, grid: { display: false } }
                }
            }
        });
        callback(newChart);
    }

    function renderPieChart(id, chartObj, labels, data, callback, colors) {
        const ctx = document.getElementById(id).getContext('2d');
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
                    }
                }
            }
        });
        callback(newChart);
    }
})();
