(function() {
    let temporalMap = null;
    let canvas = null;
    let ctx = null;

    let datedPoints = [];
    let undatedPoints = [];
    let minYear = 712;
    let maxYear = 2025;
    let currentYear = 712;
    let highlightFromYear = 712;

    let isPlaying = false;
    let playTimer = null;
    let hasAutoPlayedOnce = false;
    let lastVisibleCutoff = 0;

    // UI Elements
    const viewEl = document.getElementById('temporal-view');
    const yearDisplay = document.getElementById('temporal-year-display');
    const stepBadge = document.getElementById('temporal-step-badge');
    const cumCountEl = document.getElementById('temporal-cum-count');
    const totalDatedEl = document.getElementById('temporal-total-dated');
    const unknownCountEl = document.getElementById('temporal-unknown-count');
    const includeUnknownCb = document.getElementById('temporal-include-unknown');
    const breakdownEl = document.getElementById('temporal-type-breakdown');
    const notableEl = document.getElementById('temporal-notable');
    const playBtn = document.getElementById('temporal-play-btn');
    const restartBtn = document.getElementById('temporal-restart-btn');
    const yearSlider = document.getElementById('temporal-year-slider');
    const yearInput = document.getElementById('temporal-year-input');
    const speedSelect = document.getElementById('temporal-speed-select');
    const minYearLabel = document.getElementById('temporal-min-year-label');
    const midYearLabel = document.getElementById('temporal-mid-year-label');
    const maxYearLabel = document.getElementById('temporal-max-year-label');
    const sparklineCanvas = document.getElementById('temporal-sparkline');
    const tooltipEl = document.getElementById('temporal-hover-tooltip');
    const exportTemporalPngBtn = document.getElementById('temporal-export-png-btn');

    function resolveType(rawT) {
        if (typeof rawT === 'number') {
            return (window.appState.typeMap && window.appState.typeMap[rawT]) || 'Other';
        }
        return rawT || 'Other';
    }

    function resolveCountry(rawC) {
        if (typeof rawC === 'number') {
            return (window.appState.countryMap && window.appState.countryMap[rawC]) || '';
        }
        return rawC || '';
    }

    function projectMercator(lat, lng) {
        const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
        const mx = (lng + 180) / 360;
        const sinLat = Math.sin((clampedLat * Math.PI) / 180);
        const my = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
        return { mx, my };
    }

    function initTemporalMap() {
        if (temporalMap) return;

        temporalMap = L.map('temporal-map', {
            zoomControl: false,
            maxBounds: [
                [-90, -180],
                [90, 180]
            ],
            maxBoundsViscosity: 1.0,
            minZoom: 2
        }).setView([25, 10], 2);

        L.control.zoom({ position: 'topright' }).addTo(temporalMap);

        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxNativeZoom: 19,
            maxZoom: 20,
            noWrap: true
        }).addTo(temporalMap);

        // Create high-performance Canvas overlay inside #temporal-map
        const mapContainer = document.getElementById('temporal-map');
        canvas = document.createElement('canvas');
        canvas.className = 'temporal-canvas-overlay';
        mapContainer.appendChild(canvas);
        ctx = canvas.getContext('2d');

        resizeCanvas();

        temporalMap.on('move zoom zoomanim viewreset resize', () => {
            resizeCanvas();
            drawFrame();
        });

        temporalMap.on('mousemove', handleMapHover);
        temporalMap.on('mouseout', () => {
            if (tooltipEl) tooltipEl.classList.add('hidden');
            document.getElementById('temporal-map').style.cursor = '';
        });
        temporalMap.on('click', handleMapClick);

        window.addEventListener('resize', () => {
            if (viewEl && viewEl.classList.contains('active')) {
                resizeCanvas();
                drawSparkline();
                drawFrame();
            }
        });
    }

    function resizeCanvas() {
        if (!canvas || !temporalMap) return;
        const size = temporalMap.getSize();
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(size.x * dpr) || canvas.height !== Math.round(size.y * dpr)) {
            canvas.width = Math.round(size.x * dpr);
            canvas.height = Math.round(size.y * dpr);
            canvas.style.width = `${size.x}px`;
            canvas.style.height = `${size.y}px`;
        }
    }

    function rebuildDataset(preserveYear) {
        const source = window.appState.currentFilteredData || window.appState.allData || [];
        datedPoints = [];
        undatedPoints = [];

        for (let i = 0; i < source.length; i++) {
            const inst = source[i];
            if (inst.lat == null || inst.lng == null) continue;
            const { mx, my } = projectMercator(inst.lat, inst.lng);
            const pt = {
                id: inst.id,
                n: inst.n,
                t: resolveType(inst.t),
                c: resolveCountry(inst.c),
                y: inst.y || null,
                w: inst.w || 0,
                lat: inst.lat,
                lng: inst.lng,
                mx,
                my
            };
            if (pt.y) {
                datedPoints.push(pt);
            } else {
                undatedPoints.push(pt);
            }
        }

        datedPoints.sort((a, b) => a.y - b.y || b.w - a.w);

        if (datedPoints.length > 0) {
            minYear = datedPoints[0].y;
            maxYear = datedPoints[datedPoints.length - 1].y;
        } else {
            minYear = 1900;
            maxYear = 2025;
        }

        if (!preserveYear || currentYear < minYear || currentYear > maxYear) {
            currentYear = minYear;
            highlightFromYear = minYear;
        }

        if (yearSlider) {
            yearSlider.min = minYear;
            yearSlider.max = maxYear;
            yearSlider.value = currentYear;
        }
        if (yearInput) {
            yearInput.min = minYear;
            yearInput.max = maxYear;
            yearInput.value = currentYear;
        }
        if (minYearLabel) minYearLabel.textContent = minYear;
        if (midYearLabel) midYearLabel.textContent = Math.round((minYear + maxYear) / 2);
        if (maxYearLabel) maxYearLabel.textContent = maxYear;
        if (totalDatedEl) totalDatedEl.textContent = datedPoints.length.toLocaleString();
        if (unknownCountEl) unknownCountEl.textContent = undatedPoints.length.toLocaleString();

        if (viewEl && viewEl.classList.contains('active')) {
            updateStatsAndDraw();
        }
    }

    // Binary search: index of first element with y > targetYear
    function upperBoundYear(targetYear) {
        let lo = 0;
        let hi = datedPoints.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (datedPoints[mid].y <= targetYear) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    // Binary search: index of first element with y >= targetYear
    function lowerBoundYear(targetYear) {
        let lo = 0;
        let hi = datedPoints.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (datedPoints[mid].y < targetYear) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    function drawFrame() {
        if (!ctx || !temporalMap || !canvas) return;

        const dpr = window.devicePixelRatio || 1;
        const width = canvas.width / dpr;
        const height = canvas.height / dpr;

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const zoom = temporalMap.getZoom();
        const worldSize = 256 * Math.pow(2, zoom);
        const topLeft = temporalMap.latLngToContainerPoint([85.0511287798066, -180]);
        const offsetX = topLeft.x;
        const offsetY = topLeft.y;

        const baseRadius = zoom <= 3 ? 2.1 : zoom <= 5 ? 2.8 : zoom <= 8 ? 3.8 : 5.0;

        // Optional undated layer
        if (includeUnknownCb && includeUnknownCb.checked && undatedPoints.length > 0) {
            ctx.fillStyle = 'rgba(156, 163, 175, 0.35)';
            ctx.beginPath();
            const r = Math.max(1.5, baseRadius - 0.5);
            for (let i = 0; i < undatedPoints.length; i++) {
                const p = undatedPoints[i];
                const px = p.mx * worldSize + offsetX;
                const py = p.my * worldSize + offsetY;
                if (px < -6 || px > width + 6 || py < -6 || py > height + 6) continue;
                ctx.moveTo(px + r, py);
                ctx.arc(px, py, r, 0, Math.PI * 2);
            }
            ctx.fill();
        }

        const cutoff = upperBoundYear(currentYear);
        lastVisibleCutoff = cutoff;
        const newStart = lowerBoundYear(highlightFromYear);

        // Group older visible points by type for batched rendering
        const byType = {};
        for (let i = 0; i < cutoff; i++) {
            const p = datedPoints[i];
            if (!byType[p.t]) byType[p.t] = [];
            byType[p.t].push(p);
        }

        ctx.globalAlpha = 0.82;
        const types = Object.keys(byType);
        for (let tIdx = 0; tIdx < types.length; tIdx++) {
            const tName = types[tIdx];
            const pts = byType[tName];
            const color = window.getColorForType ? window.getColorForType(tName) : '#4363d8';
            ctx.fillStyle = color;
            ctx.beginPath();
            for (let i = 0; i < pts.length; i++) {
                const p = pts[i];
                const px = p.mx * worldSize + offsetX;
                const py = p.my * worldSize + offsetY;
                if (px < -6 || px > width + 6 || py < -6 || py > height + 6) continue;
                ctx.moveTo(px + baseRadius, py);
                ctx.arc(px, py, baseRadius, 0, Math.PI * 2);
            }
            ctx.fill();
        }

        // Highlight newly founded institutions in the current step window
        if (cutoff > newStart) {
            ctx.globalAlpha = 1.0;
            const hiRadius = baseRadius + 2.4;
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = document.body.classList.contains('dark-mode') ? '#ffffff' : '#111827';
            for (let i = newStart; i < cutoff; i++) {
                const p = datedPoints[i];
                const px = p.mx * worldSize + offsetX;
                const py = p.my * worldSize + offsetY;
                if (px < -10 || px > width + 10 || py < -10 || py > height + 10) continue;
                const color = window.getColorForType ? window.getColorForType(p.t) : '#4363d8';
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(px, py, hiRadius, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
        }

        ctx.restore();
    }

    function drawSparkline() {
        if (!sparklineCanvas) return;
        const rect = sparklineCanvas.parentElement.getBoundingClientRect();
        const width = Math.max(120, Math.floor(rect.width));
        const height = 28;
        const dpr = window.devicePixelRatio || 1;
        sparklineCanvas.width = width * dpr;
        sparklineCanvas.height = height * dpr;
        sparklineCanvas.style.width = `${width}px`;
        sparklineCanvas.style.height = `${height}px`;

        const sCtx = sparklineCanvas.getContext('2d');
        sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sCtx.clearRect(0, 0, width, height);

        if (datedPoints.length === 0 || maxYear <= minYear) return;

        const bins = 60;
        const counts = new Array(bins).fill(0);
        const span = maxYear - minYear + 1;

        for (let i = 0; i < datedPoints.length; i++) {
            const idx = Math.min(bins - 1, Math.floor(((datedPoints[i].y - minYear) / span) * bins));
            counts[idx]++;
        }

        // Use square-root scaling so pre-20th century waves remain visible next to modern peak
        const maxCount = Math.max(1, ...counts);
        const sqrtMax = Math.sqrt(maxCount);
        const barW = width / bins;
        const isDark = document.body.classList.contains('dark-mode');
        const inactiveColor = isDark ? '#374151' : '#e5e7eb';
        const activeColor = '#3b82f6';

        for (let b = 0; b < bins; b++) {
            if (counts[b] === 0) continue;
            const binStartYear = minYear + (b / bins) * span;
            const h = Math.max(2, (Math.sqrt(counts[b]) / sqrtMax) * (height - 2));
            sCtx.fillStyle = binStartYear <= currentYear ? activeColor : inactiveColor;
            sCtx.fillRect(b * barW + 0.5, height - h, Math.max(1, barW - 1), h);
        }
    }

    function updateStatsAndDraw() {
        const cutoff = upperBoundYear(currentYear);
        const newStart = lowerBoundYear(highlightFromYear);
        const stepAdded = Math.max(0, cutoff - newStart);

        if (yearDisplay) yearDisplay.textContent = datedPoints.length > 0 ? currentYear : '—';
        if (cumCountEl) cumCountEl.textContent = cutoff.toLocaleString();

        if (stepBadge) {
            if (stepAdded > 0) {
                const label = highlightFromYear < currentYear
                    ? `+${stepAdded.toLocaleString()} (${highlightFromYear}–${currentYear})`
                    : `+${stepAdded.toLocaleString()} in ${currentYear}`;
                stepBadge.textContent = label;
                stepBadge.classList.remove('hidden');
            } else {
                stepBadge.classList.add('hidden');
            }
        }

        // Type breakdown up to currentYear
        if (breakdownEl) {
            const counts = {};
            for (let i = 0; i < cutoff; i++) {
                const t = datedPoints[i].t;
                counts[t] = (counts[t] || 0) + 1;
            }
            const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
            breakdownEl.innerHTML = entries.map(([t, cnt]) => {
                const color = window.getColorForType ? window.getColorForType(t) : '#4363d8';
                return `
                    <div class="temporal-type-row">
                        <span class="temporal-type-name"><span class="color-dot" style="background:${color}"></span>${t}</span>
                        <span class="temporal-type-val">${cnt.toLocaleString()}</span>
                    </div>
                `;
            }).join('');
        }

        // Notable newly founded institutions in current step (or latest founded up to currentYear)
        if (notableEl) {
            let candidates = [];
            if (cutoff > newStart) {
                candidates = datedPoints.slice(newStart, cutoff);
            } else if (cutoff > 0) {
                const latestYr = datedPoints[cutoff - 1].y;
                const latestStart = lowerBoundYear(latestYr);
                candidates = datedPoints.slice(latestStart, cutoff);
            }

            if (candidates.length > 0) {
                const esc = window.escapeHtml || (s => String(s ?? ''));
                const top = [...candidates].sort((a, b) => b.w - a.w).slice(0, 2);
                notableEl.innerHTML = `
                    <div class="temporal-notable-title">Notable founded (${top[0].y}${top.length > 1 && top[1].y !== top[0].y ? '–' + top[1].y : ''})</div>
                    ${top.map(inst => `
                        <div class="temporal-notable-item" data-id="${esc(inst.id)}" data-lat="${inst.lat}" data-lng="${inst.lng}">
                            <span class="temporal-notable-name">${esc(inst.n)}</span>
                            <span class="temporal-notable-yr">${inst.y}</span>
                        </div>
                    `).join('')}
                `;
                notableEl.querySelectorAll('.temporal-notable-item').forEach(el => {
                    el.onclick = () => {
                        const id = el.dataset.id;
                        const lat = parseFloat(el.dataset.lat);
                        const lng = parseFloat(el.dataset.lng);
                        if (temporalMap && !isNaN(lat) && !isNaN(lng)) {
                            temporalMap.flyTo([lat, lng], Math.max(temporalMap.getZoom(), 6), { duration: 1.0 });
                        }
                        if (window.showDetail) window.showDetail(id);
                    };
                });
            } else {
                notableEl.innerHTML = '';
            }
        }

        drawSparkline();
        drawFrame();
    }

    function setYear(newYear, prevYearForHighlight) {
        const clamped = Math.max(minYear, Math.min(maxYear, Math.round(newYear)));
        highlightFromYear = prevYearForHighlight != null ? Math.min(clamped, prevYearForHighlight) : clamped;
        currentYear = clamped;
        if (yearSlider) yearSlider.value = clamped;
        if (yearInput) yearInput.value = clamped;
        updateStatsAndDraw();
    }

    function computeNextYear() {
        const mode = speedSelect ? speedSelect.value : 'adaptive';
        if (mode !== 'adaptive') {
            const step = parseInt(mode, 10) || 1;
            return Math.min(maxYear, currentYear + step);
        }

        // Adaptive stepping: skip empty medieval centuries gracefully, slow down in modern era
        const nextIdx = upperBoundYear(currentYear);
        if (nextIdx < datedPoints.length) {
            const nextDataYear = datedPoints[nextIdx].y;
            if (nextDataYear - currentYear > 25) {
                return Math.min(maxYear, nextDataYear);
            }
        }

        let step = 1;
        if (currentYear < 1500) step = 10;
        else if (currentYear < 1800) step = 5;
        else if (currentYear < 1945) step = 2;
        else step = 1;

        return Math.min(maxYear, currentYear + step);
    }

    function startPlayback() {
        if (datedPoints.length === 0) return;
        if (currentYear >= maxYear) {
            currentYear = minYear;
            highlightFromYear = minYear;
            updateStatsAndDraw();
        }
        isPlaying = true;
        if (playBtn) playBtn.textContent = '⏸';

        if (playTimer) clearInterval(playTimer);
        playTimer = setInterval(() => {
            if (currentYear >= maxYear) {
                pausePlayback();
                return;
            }
            const prev = currentYear + 1;
            const next = computeNextYear();
            setYear(next, prev);
            if (currentYear >= maxYear) {
                pausePlayback();
            }
        }, 110);
    }

    function pausePlayback() {
        isPlaying = false;
        if (playBtn) playBtn.textContent = '▶';
        if (playTimer) {
            clearInterval(playTimer);
            playTimer = null;
        }
    }

    function findNearestVisiblePoint(containerPoint) {
        if (!temporalMap || lastVisibleCutoff === 0) return null;
        const zoom = temporalMap.getZoom();
        const worldSize = 256 * Math.pow(2, zoom);
        const topLeft = temporalMap.latLngToContainerPoint([85.0511287798066, -180]);
        const offsetX = topLeft.x;
        const offsetY = topLeft.y;

        const maxDistSq = 64; // 8px hit radius
        let best = null;
        let bestDistSq = maxDistSq;

        // Scan backwards so more recently founded / top-drawn points take priority on exact overlap
        for (let i = lastVisibleCutoff - 1; i >= 0; i--) {
            const p = datedPoints[i];
            const dx = (p.mx * worldSize + offsetX) - containerPoint.x;
            if (dx > 8 || dx < -8) continue;
            const dy = (p.my * worldSize + offsetY) - containerPoint.y;
            if (dy > 8 || dy < -8) continue;
            const dSq = dx * dx + dy * dy;
            if (dSq <= bestDistSq) {
                bestDistSq = dSq;
                best = p;
            }
        }
        return best;
    }

    function handleMapHover(e) {
        const hit = findNearestVisiblePoint(e.containerPoint);
        const mapDiv = document.getElementById('temporal-map');
        if (hit && tooltipEl) {
            const esc = window.escapeHtml || (s => String(s ?? ''));
            mapDiv.style.cursor = 'pointer';
            tooltipEl.innerHTML = `
                <div style="font-weight:600">${esc(hit.n)}</div>
                <div style="font-size:0.72rem; color:var(--text-muted)">Founded ${hit.y} • ${esc(hit.t)}${hit.c ? ' • ' + esc(hit.c) : ''}</div>
            `;
            tooltipEl.style.left = `${e.containerPoint.x + 14}px`;
            tooltipEl.style.top = `${e.containerPoint.y + 14}px`;
            tooltipEl.classList.remove('hidden');
        } else if (tooltipEl) {
            mapDiv.style.cursor = '';
            tooltipEl.classList.add('hidden');
        }
    }

    function handleMapClick(e) {
        const hit = findNearestVisiblePoint(e.containerPoint);
        if (hit && window.showDetail) {
            window.showDetail(hit.id);
        }
    }

    // Wire up UI controls
    if (playBtn) {
        playBtn.addEventListener('click', () => {
            if (isPlaying) pausePlayback();
            else startPlayback();
        });
    }

    if (restartBtn) {
        restartBtn.addEventListener('click', () => {
            pausePlayback();
            setYear(minYear, minYear);
            startPlayback();
        });
    }

    if (yearSlider) {
        yearSlider.addEventListener('input', (e) => {
            pausePlayback();
            const yr = parseInt(e.target.value, 10);
            if (!isNaN(yr)) setYear(yr, yr);
        });
    }

    if (yearInput) {
        yearInput.addEventListener('change', (e) => {
            pausePlayback();
            const yr = parseInt(e.target.value, 10);
            if (!isNaN(yr)) setYear(yr, yr);
        });
    }

    if (includeUnknownCb) {
        includeUnknownCb.addEventListener('change', () => {
            drawFrame();
        });
    }

    if (exportTemporalPngBtn) {
        exportTemporalPngBtn.addEventListener('click', () => {
            if (!window.exportCanvasWithWatermark || datedPoints.length === 0) return;
            const isDark = document.body.classList.contains('dark-mode');
            const out = document.createElement('canvas');
            out.width = 1100;
            out.height = 560;
            const oCtx = out.getContext('2d');

            oCtx.fillStyle = isDark ? '#0f172a' : '#f1f5f9';
            oCtx.fillRect(0, 0, out.width, out.height);

            // Subtle graticule lines
            oCtx.strokeStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
            oCtx.lineWidth = 1;
            for (let g = 1; g < 6; g++) {
                const gx = (out.width / 6) * g;
                const gy = (470 / 4) * (g % 4);
                oCtx.beginPath(); oCtx.moveTo(gx, 0); oCtx.lineTo(gx, 470); oCtx.stroke();
                if (g < 4) { oCtx.beginPath(); oCtx.moveTo(0, gy); oCtx.lineTo(out.width, gy); oCtx.stroke(); }
            }

            const mapW = out.width;
            const mapH = 470;
            const cutoff = upperBoundYear(currentYear);

            // Plot all visible dated points up to currentYear using Mercator normalized coordinates
            const byType = {};
            for (let i = 0; i < cutoff; i++) {
                const p = datedPoints[i];
                if (!byType[p.t]) byType[p.t] = [];
                byType[p.t].push(p);
            }

            oCtx.globalAlpha = 0.82;
            Object.keys(byType).forEach(tName => {
                const pts = byType[tName];
                oCtx.fillStyle = window.getColorForType ? window.getColorForType(tName) : '#4363d8';
                oCtx.beginPath();
                for (let i = 0; i < pts.length; i++) {
                    const px = pts[i].mx * mapW;
                    const py = Math.min(mapH - 4, Math.max(4, pts[i].my * mapW * 0.62 - 55));
                    oCtx.moveTo(px + 2.2, py);
                    oCtx.arc(px, py, 2.2, 0, Math.PI * 2);
                }
                oCtx.fill();
            });
            oCtx.globalAlpha = 1.0;

            // Bottom sparkline & legend strip
            oCtx.fillStyle = isDark ? '#1e293b' : '#ffffff';
            oCtx.fillRect(0, 470, out.width, 90);

            if (sparklineCanvas) {
                oCtx.drawImage(sparklineCanvas, 24, 488, 420, 44);
            }
            oCtx.fillStyle = isDark ? '#9ca3af' : '#6b7280';
            oCtx.font = '600 11px Inter, sans-serif';
            oCtx.fillText(`Founding Density (${minYear}–${currentYear})`, 24, 548);

            const sortedTypes = Object.entries(byType).sort((a, b) => b[1].length - a[1].length);
            let lx = 480;
            let ly = 504;
            sortedTypes.forEach(([tName, arr], idx) => {
                if (idx === 4) { lx = 480; ly = 534; }
                oCtx.fillStyle = window.getColorForType ? window.getColorForType(tName) : '#4363d8';
                oCtx.beginPath();
                oCtx.arc(lx, ly - 4, 5, 0, Math.PI * 2);
                oCtx.fill();
                oCtx.fillStyle = isDark ? '#f3f4f6' : '#111827';
                oCtx.font = '500 12px Inter, sans-serif';
                const txt = `${tName}: ${arr.length.toLocaleString()}`;
                oCtx.fillText(txt, lx + 10, ly);
                lx += Math.max(145, oCtx.measureText(txt).width + 28);
            });

            window.exportCanvasWithWatermark(
                out,
                `temporal_diffusion_${currentYear}.png`,
                `Global Diffusion of Research Organizations up to ${currentYear}`,
                `${cutoff.toLocaleString()} of ${datedPoints.length.toLocaleString()} dated institutions founded between ${minYear} and ${currentYear}`
            );
        });
    }

    // Listen to filter and theme changes
    window.addEventListener('filtersApplied', () => {
        rebuildDataset(hasAutoPlayedOnce);
    });

    window.addEventListener('themeChanged', () => {
        if (viewEl && viewEl.classList.contains('active')) {
            drawSparkline();
            drawFrame();
        }
    });

    // Global hooks for ui.js
    window.pauseTemporalPlayback = pausePlayback;

    window.invalidateTemporalMap = function() {
        if (temporalMap) {
            temporalMap.invalidateSize();
            resizeCanvas();
            drawSparkline();
            drawFrame();
        }
    };

    window.activateTemporalView = function() {
        initTemporalMap();
        setTimeout(() => {
            temporalMap.invalidateSize();
            resizeCanvas();
            rebuildDataset(hasAutoPlayedOnce);
            if (!hasAutoPlayedOnce && datedPoints.length > 0) {
                hasAutoPlayedOnce = true;
                setYear(minYear, minYear);
                setTimeout(() => {
                    if (viewEl && viewEl.classList.contains('active')) {
                        startPlayback();
                    }
                }, 400);
            }
        }, 50);
    };
})();
