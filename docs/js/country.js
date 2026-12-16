(function() {
    let globalBenchmarks = null;
    let currentCountry = null;

    const modal = document.getElementById('country-modal');
    const modalSelect = document.getElementById('country-modal-select');
    const modalBody = document.getElementById('country-modal-body');
    const closeBtn = document.getElementById('close-country-modal');
    const filterMapBtn = document.getElementById('country-modal-filter-btn');
    const pngBtn = document.getElementById('country-modal-png-btn');

    const dashSelect = document.getElementById('dashboard-country-select');
    const dashOpenBtn = document.getElementById('open-country-snapshot-btn');

    function computeMixStats(records) {
        const total = records.length;
        const types = {};
        const ownerships = {};
        const profits = {};
        const disciplines = {};
        let works = 0;
        let citations = 0;
        let maxH = 0;
        let oldest = null;
        const hHist = new Int32Array(2500);

        for (let i = 0; i < total; i++) {
            const d = records[i];
            const w = d.w || 0;
            const cb = d.cb || 0;
            const h = d.h || 0;
            works += w;
            citations += cb;
            if (h > maxH) maxH = h;
            hHist[Math.min(hHist.length - 1, Math.max(0, h))]++;

            if (d.t) types[d.t] = (types[d.t] || 0) + 1;
            if (d.o) ownerships[d.o] = (ownerships[d.o] || 0) + 1;
            if (d.p && d.p !== 'Unknown') profits[d.p] = (profits[d.p] || 0) + 1;

            if (d.y && (!oldest || d.y < oldest.y || (d.y === oldest.y && (d.w || 0) > (oldest.w || 0)))) {
                oldest = d;
            }

            if (d.f && Array.isArray(d.f)) {
                for (let j = 0; j < d.f.length; j++) {
                    disciplines[d.f[j]] = (disciplines[d.f[j]] || 0) + 1;
                }
            }
        }

        let medianH = 0;
        if (total > 0) {
            const target = Math.ceil(total / 2);
            let acc = 0;
            for (let h = 0; h < hHist.length; h++) {
                acc += hHist[h];
                if (acc >= target) {
                    medianH = h;
                    break;
                }
            }
        }

        return {
            total,
            works,
            citations,
            cpp: works > 0 ? citations / works : 0,
            medianH,
            maxH,
            oldest,
            types,
            ownerships,
            profits,
            disciplines
        };
    }

    function formatCompact(num) {
        if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
        if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
        if (num >= 1e4) return (num / 1e3).toFixed(1) + 'K';
        return num.toLocaleString();
    }

    window.addEventListener('dataLoaded', () => {
        const all = window.appState.allData || [];
        globalBenchmarks = computeMixStats(all);

        const byCountryCounts = {};
        for (let i = 0; i < all.length; i++) {
            const c = all[i].c;
            if (c && c !== 'Unknown') {
                byCountryCounts[c] = (byCountryCounts[c] || 0) + 1;
            }
        }

        const sortedCountries = Object.entries(byCountryCounts).sort((a, b) => a[0].localeCompare(b[0]));

        if (dashSelect) {
            dashSelect.innerHTML = '<option value="">🏛️ Select Country Profile…</option>' +
                sortedCountries.map(([c, cnt]) => `<option value="${window.escapeHtml(c)}">${window.escapeHtml(c)} (${cnt.toLocaleString()})</option>`).join('');
        }

        if (modalSelect) {
            modalSelect.innerHTML = sortedCountries
                .map(([c, cnt]) => `<option value="${window.escapeHtml(c)}">${window.escapeHtml(c)} (${cnt.toLocaleString()})</option>`)
                .join('');
        }
    });

    if (dashOpenBtn && dashSelect) {
        dashOpenBtn.addEventListener('click', () => {
            const c = dashSelect.value || 'Italy';
            window.openCountryProfile(c);
        });
        dashSelect.addEventListener('change', () => {
            if (dashSelect.value) window.openCountryProfile(dashSelect.value);
        });
    }

    if (modalSelect) {
        modalSelect.addEventListener('change', () => {
            if (modalSelect.value) renderCountryProfile(modalSelect.value);
        });
    }

    if (closeBtn && modal) {
        closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.classList.add('hidden');
        });
    }

    if (filterMapBtn) {
        filterMapBtn.addEventListener('click', () => {
            if (!currentCountry) return;
            modal.classList.add('hidden');
            if (window.setSingleCountryFilter) {
                window.setSingleCountryFilter(currentCountry, true);
            }
        });
    }

    if (pngBtn) {
        pngBtn.addEventListener('click', () => {
            if (!currentCountry || !globalBenchmarks) return;
            exportCountryProfilePng(currentCountry);
        });
    }

    window.openCountryProfile = function(countryName) {
        if (!countryName || !modal) return;
        if (!globalBenchmarks && window.appState.allData.length > 0) {
            globalBenchmarks = computeMixStats(window.appState.allData);
        }
        renderCountryProfile(countryName);
        modal.classList.remove('hidden');
    };

    function buildMixComparisonHtml(title, localCounts, localTotal, globalCounts, globalTotal, colorFn) {
        const esc = window.escapeHtml || (s => String(s ?? ''));
        const allKeys = Array.from(new Set([...Object.keys(globalCounts), ...Object.keys(localCounts)]));
        allKeys.sort((a, b) => (localCounts[b] || 0) - (localCounts[a] || 0));

        const barSegments = allKeys
            .filter(k => (localCounts[k] || 0) > 0)
            .map(k => {
                const pct = localTotal > 0 ? ((localCounts[k] || 0) / localTotal) * 100 : 0;
                return `<div class="mix-bar-seg" style="width:${pct.toFixed(2)}%; background:${colorFn(k)}" title="${esc(k)}: ${pct.toFixed(1)}%"></div>`;
            }).join('');

        const rows = allKeys.slice(0, 6).map(k => {
            const cnt = localCounts[k] || 0;
            const localPct = localTotal > 0 ? (cnt / localTotal) * 100 : 0;
            const globalPct = globalTotal > 0 ? ((globalCounts[k] || 0) / globalTotal) * 100 : 0;
            const diff = localPct - globalPct;
            const diffSign = diff >= 0.05 ? '+' : '';
            const diffClass = Math.abs(diff) < 1.0 ? 'neutral' : (diff > 0 ? 'pos' : 'neg');
            return `
                <div class="mix-row">
                    <span class="mix-row-label"><span class="color-dot" style="background:${colorFn(k)}; width:9px; height:9px;"></span>${esc(k)}</span>
                    <span class="mix-row-vals">
                        <strong>${localPct.toFixed(1)}%</strong>
                        <span class="mix-vs-world ${diffClass}" title="Global average: ${globalPct.toFixed(1)}%">(${diffSign}${diff.toFixed(1)} pp vs world)</span>
                    </span>
                </div>
            `;
        }).join('');

        return `
            <div class="country-mix-card">
                <h4>${esc(title)}</h4>
                <div class="mix-stacked-bar">${barSegments}</div>
                <div class="mix-rows">${rows}</div>
            </div>
        `;
    }

    function renderCountryProfile(countryName) {
        const esc = window.escapeHtml || (s => String(s ?? ''));
        currentCountry = countryName;
        if (modalSelect && modalSelect.value !== countryName) {
            modalSelect.value = countryName;
        }

        const all = window.appState.allData || [];
        const countryRecords = all.filter(d => d.c === countryName);

        if (countryRecords.length === 0) {
            modalBody.innerHTML = `<div style="padding: 32px; text-align: center; color: var(--text-muted);">No institutions found for ${esc(countryName)}.</div>`;
            return;
        }

        const stats = computeMixStats(countryRecords);
        const globalShare = globalBenchmarks.total > 0 ? ((stats.total / globalBenchmarks.total) * 100).toFixed(2) : '0.00';

        const ownColors = { 'Public': '#3b82f6', 'Private': '#ef4444', 'Hybrid': '#f59e0b' };
        const profColors = { 'Nonprofit': '#10b981', 'For-Profit': '#f97316' };

        const top5Insts = [...countryRecords]
            .sort((a, b) => (b.w || 0) - (a.w || 0))
            .slice(0, 5);

        const top5Disciplines = Object.entries(stats.disciplines)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6);

        modalBody.innerHTML = `
            <div class="dashboard-kpis" style="margin-bottom: 18px;">
                <div class="kpi-card">
                    <div class="kpi-label">National Institutions</div>
                    <div class="kpi-value">${stats.total.toLocaleString()}</div>
                    <div class="kpi-sub">${globalShare}% of global dataset</div>
                </div>
                <div class="kpi-card">
                    <div class="kpi-label">Scholarly Works</div>
                    <div class="kpi-value">${formatCompact(stats.works)}</div>
                    <div class="kpi-sub">${stats.works.toLocaleString()} publications</div>
                </div>
                <div class="kpi-card">
                    <div class="kpi-label">Citations &amp; Impact</div>
                    <div class="kpi-value">${formatCompact(stats.citations)}</div>
                    <div class="kpi-sub">${stats.cpp.toFixed(1)} cites/work (World: ${globalBenchmarks.cpp.toFixed(1)})</div>
                </div>
                <div class="kpi-card">
                    <div class="kpi-label">Median / Max h-index</div>
                    <div class="kpi-value">${stats.medianH} / ${stats.maxH}</div>
                    <div class="kpi-sub">World median h-index: ${globalBenchmarks.medianH}</div>
                </div>
            </div>

            <div class="country-mix-grid">
                ${buildMixComparisonHtml('Institution Type Mix', stats.types, stats.total, globalBenchmarks.types, globalBenchmarks.total, t => window.getColorForType ? window.getColorForType(t) : '#4363d8')}
                ${buildMixComparisonHtml('Ownership Mix', stats.ownerships, stats.total, globalBenchmarks.ownerships, globalBenchmarks.total, o => ownColors[o] || '#6b7280')}
                ${buildMixComparisonHtml('Profit Status Mix', stats.profits, stats.total, globalBenchmarks.profits, globalBenchmarks.total, p => profColors[p] || '#6b7280')}
            </div>

            <div class="country-bottom-grid">
                <div class="country-mix-card">
                    <h4>Top 5 National Institutions (by Works)</h4>
                    <div class="country-top-list">
                        ${top5Insts.map((inst, idx) => {
                            const c = window.getColorForType ? window.getColorForType(inst.t) : '#4363d8';
                            const cpp = (inst.w || 0) > 0 ? ((inst.cb || 0) / inst.w).toFixed(1) : '0.0';
                            return `
                                <div class="country-inst-item" data-id="${esc(inst.id)}">
                                    <div class="country-inst-main">
                                        <span class="country-rank">${idx + 1}.</span>
                                        <span class="color-dot" style="background:${c}; width:9px; height:9px; flex-shrink:0;"></span>
                                        <span class="country-inst-name">${esc(inst.n)}</span>
                                    </div>
                                    <div class="country-inst-metrics">${(inst.w || 0).toLocaleString()} works • ${cpp} c/w • h=${inst.h || 0}</div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>

                <div class="country-mix-card">
                    <h4>Historical &amp; Disciplinary Highlights</h4>
                    ${stats.oldest ? `
                        <div class="country-oldest-box" data-id="${esc(stats.oldest.id)}">
                            <div class="kpi-label">Oldest Dated Institution</div>
                            <div style="font-weight: 600; margin-top: 2px; color: var(--primary-color);">${esc(stats.oldest.n)}</div>
                            <div class="kpi-sub">Founded ${stats.oldest.y} • ${esc(stats.oldest.t)} • ${esc(stats.oldest.o)}</div>
                        </div>
                    ` : ''}
                    <div class="kpi-label" style="margin: 12px 0 8px;">Dominant Research Disciplines</div>
                    <div class="tag-list">
                        ${top5Disciplines.map(([f, cnt]) => `
                            <span class="tag clickable country-disc-tag" data-field="${esc(f)}" title="Filter by ${esc(f)}">${esc(f)} (${cnt.toLocaleString()})</span>
                        `).join('')}
                    </div>
                </div>
            </div>
        `;

        modalBody.querySelectorAll('.country-inst-item, .country-oldest-box').forEach(el => {
            el.addEventListener('click', () => {
                const id = el.dataset.id;
                if (!id) return;
                modal.classList.add('hidden');
                if (window.flyToInstitution) window.flyToInstitution(id);
            });
        });

        modalBody.querySelectorAll('.country-disc-tag').forEach(tag => {
            tag.addEventListener('click', () => {
                const field = tag.dataset.field;
                modal.classList.add('hidden');
                if (window.setSingleCountryFilter) window.setSingleCountryFilter(countryName, false);
                if (window.filterByDiscipline) window.filterByDiscipline(field);
            });
        });
    }

    function exportCountryProfilePng(countryName) {
        const all = window.appState.allData || [];
        const countryRecords = all.filter(d => d.c === countryName);
        if (countryRecords.length === 0) return;

        const stats = computeMixStats(countryRecords);
        const isDark = document.body.classList.contains('dark-mode');
        const bg = isDark ? '#111827' : '#ffffff';
        const cardBg = isDark ? '#1f2937' : '#f9fafb';
        const text = isDark ? '#f3f4f6' : '#111827';
        const muted = isDark ? '#9ca3af' : '#6b7280';
        const border = isDark ? '#374151' : '#e5e7eb';

        const cnv = document.createElement('canvas');
        cnv.width = 1100;
        cnv.height = 620;
        const ctx = cnv.getContext('2d');

        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, cnv.width, cnv.height);

        // KPI Row
        const kpis = [
            ['Institutions', stats.total.toLocaleString(), `${((stats.total / globalBenchmarks.total) * 100).toFixed(2)}% of global total`],
            ['Scholarly Works', formatCompact(stats.works), `${stats.works.toLocaleString()} publications`],
            ['Total Citations', formatCompact(stats.citations), `${stats.cpp.toFixed(1)} cites/work (World ${globalBenchmarks.cpp.toFixed(1)})`],
            ['Median / Max h-index', `${stats.medianH} / ${stats.maxH}`, stats.oldest ? `Oldest founded: ${stats.oldest.y}` : `World median: ${globalBenchmarks.medianH}`]
        ];

        const boxW = 248;
        kpis.forEach((k, idx) => {
            const x = 24 + idx * (boxW + 20);
            ctx.fillStyle = cardBg;
            ctx.strokeStyle = border;
            ctx.lineWidth = 1;
            ctx.fillRect(x, 16, boxW, 92);
            ctx.strokeRect(x, 16, boxW, 92);

            ctx.fillStyle = muted;
            ctx.font = '600 11px Inter, sans-serif';
            ctx.fillText(k[0].toUpperCase(), x + 14, 38);

            ctx.fillStyle = '#3b82f6';
            ctx.font = '700 24px Inter, sans-serif';
            ctx.fillText(k[1], x + 14, 68);

            ctx.fillStyle = muted;
            ctx.font = '400 12px Inter, sans-serif';
            ctx.fillText(k[2], x + 14, 90);
        });

        // Draw 3 Mix sections
        const ownColors = { 'Public': '#3b82f6', 'Private': '#ef4444', 'Hybrid': '#f59e0b' };
        const profColors = { 'Nonprofit': '#10b981', 'For-Profit': '#f97316' };
        const mixCols = [
            ['Institution Type Mix', stats.types, globalBenchmarks.types, t => window.getColorForType ? window.getColorForType(t) : '#4363d8'],
            ['Ownership Structure', stats.ownerships, globalBenchmarks.ownerships, o => ownColors[o] || '#6b7280'],
            ['Profit Status', stats.profits, globalBenchmarks.profits, p => profColors[p] || '#6b7280']
        ];

        const colW = 334;
        mixCols.forEach(([title, localObj, globalObj, colorFn], idx) => {
            const x = 24 + idx * (colW + 25);
            const y = 128;
            ctx.fillStyle = cardBg;
            ctx.strokeStyle = border;
            ctx.fillRect(x, y, colW, 235);
            ctx.strokeRect(x, y, colW, 235);

            ctx.fillStyle = text;
            ctx.font = '700 14px Inter, sans-serif';
            ctx.fillText(title, x + 14, y + 24);

            const entries = Object.keys(globalObj).sort((a, b) => (localObj[b] || 0) - (localObj[a] || 0));
            let barX = x + 14;
            const barW = colW - 28;
            entries.forEach(k => {
                const wSeg = stats.total > 0 ? ((localObj[k] || 0) / stats.total) * barW : 0;
                if (wSeg > 0) {
                    ctx.fillStyle = colorFn(k);
                    ctx.fillRect(barX, y + 36, wSeg, 12);
                    barX += wSeg;
                }
            });

            entries.slice(0, 6).forEach((k, rIdx) => {
                const ry = y + 72 + rIdx * 26;
                const lPct = stats.total > 0 ? ((localObj[k] || 0) / stats.total) * 100 : 0;
                const gPct = globalBenchmarks.total > 0 ? ((globalObj[k] || 0) / globalBenchmarks.total) * 100 : 0;
                const diff = lPct - gPct;
                ctx.fillStyle = colorFn(k);
                ctx.beginPath();
                ctx.arc(x + 20, ry - 4, 4.5, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = text;
                ctx.font = '500 12px Inter, sans-serif';
                ctx.fillText(k, x + 32, ry);

                ctx.font = '700 12px Inter, sans-serif';
                const valTxt = `${lPct.toFixed(1)}% (${diff >= 0 ? '+' : ''}${diff.toFixed(1)} pp)`;
                const tw = ctx.measureText(valTxt).width;
                ctx.fillStyle = muted;
                ctx.fillText(valTxt, x + colW - 14 - tw, ry);
            });
        });

        // Top 5 Institutions at bottom
        ctx.fillStyle = cardBg;
        ctx.strokeStyle = border;
        ctx.fillRect(24, 382, 1052, 218);
        ctx.strokeRect(24, 382, 1052, 218);

        ctx.fillStyle = text;
        ctx.font = '700 14px Inter, sans-serif';
        ctx.fillText(`Top 5 Institutions in ${countryName} (by Works Count)`, 40, 408);

        const top5 = [...countryRecords].sort((a, b) => (b.w || 0) - (a.w || 0)).slice(0, 5);
        top5.forEach((inst, i) => {
            const ry = 438 + i * 31;
            ctx.fillStyle = window.getColorForType ? window.getColorForType(inst.t) : '#3b82f6';
            ctx.beginPath();
            ctx.arc(46, ry - 4, 5, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = text;
            ctx.font = '600 13px Inter, sans-serif';
            const label = `${i + 1}. ${inst.n.length > 62 ? inst.n.slice(0, 59) + '...' : inst.n}`;
            ctx.fillText(label, 60, ry);

            const cpp = (inst.w || 0) > 0 ? ((inst.cb || 0) / inst.w).toFixed(1) : '0.0';
            const meta = `${inst.t} • ${(inst.w || 0).toLocaleString()} works • ${cpp} cites/work • h-index ${inst.h || 0}`;
            ctx.fillStyle = muted;
            ctx.font = '500 12px Inter, sans-serif';
            const mw = ctx.measureText(meta).width;
            ctx.fillText(meta, 1060 - mw, ry);
        });

        const slug = countryName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (window.exportCanvasWithWatermark) {
            window.exportCanvasWithWatermark(
                cnv,
                `country_profile_${slug}.png`,
                `Country Research System Profile: ${countryName}`,
                `${stats.total.toLocaleString()} classified organizations compared against ${globalBenchmarks.total.toLocaleString()} global institutions`
            );
        }
    }
})();
