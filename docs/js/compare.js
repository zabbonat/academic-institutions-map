(function() {
    const floatBtn = document.getElementById('compare-float-btn');
    const compareModal = document.getElementById('compare-modal');
    const compareCount = document.getElementById('compare-count');
    const closeCompare = document.getElementById('close-compare');
    const compareView = document.getElementById('compare-content-view');
    const shareCompareBtn = document.getElementById('share-compare-btn');
    const exportCompareBtn = document.getElementById('export-compare-csv-btn');
    const clearCompareBtn = document.getElementById('clear-compare-btn');

    window.addEventListener('compareListUpdated', updateUI);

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

    if (exportCompareBtn) {
        exportCompareBtn.onclick = () => {
            const ids = window.appState.compareList;
            const data = ids.map(id => window.appState.dataById[id]).filter(Boolean);
            if (data.length === 0) return;

            const escCsv = (val) => {
                if (val == null) return '';
                const s = String(val);
                return (s.includes('"') || s.includes(',') || s.includes('\n'))
                    ? '"' + s.replace(/"/g, '""') + '"'
                    : s;
            };

            const headers = ['ror_id', 'name', 'type', 'ownership', 'profit_status', 'country', 'founded_year', 'works_count', 'citations_count', 'citations_per_work', 'h_index', 'disciplines', 'ror_url'];
            const rows = [headers.join(',')];
            data.forEach(d => {
                const w = d.w || 0;
                const cb = d.cb || 0;
                const cpp = w > 0 ? (cb / w).toFixed(2) : '0.00';
                rows.push([
                    escCsv(d.id),
                    escCsv(d.n),
                    escCsv(d.t),
                    escCsv(d.o),
                    escCsv(d.p && d.p !== 'Unknown' ? d.p : ''),
                    escCsv(d.c),
                    escCsv(d.y || ''),
                    w,
                    cb,
                    cpp,
                    d.h || 0,
                    escCsv(d.f ? d.f.join('; ') : ''),
                    escCsv(`https://ror.org/${d.id}`)
                ].join(','));
            });

            const blob = new Blob(['\uFEFF' + rows.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `institution_comparison_${data.length}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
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

    function renderComparison() {
        const esc = window.escapeHtml || (s => String(s ?? ''));
        const ids = window.appState.compareList;
        const data = ids.map(id => window.appState.dataById[id]).filter(Boolean);

        if (data.length === 0) {
            compareView.innerHTML = `
                <div style="grid-column: 1 / -1; text-align: center; padding: 40px;">
                    <p>No institutions selected for comparison.</p>
                    <button id="close-empty-compare" class="detail-btn" style="width:auto; margin: 20px auto;">Close</button>
                </div>`;
            const closeBtn = document.getElementById('close-empty-compare');
            if (closeBtn) closeBtn.onclick = () => compareModal.classList.add('hidden');
            return;
        }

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
            const sharedCount = getSharedLineageWithOthers(inst, data);

            html += `
                <div class="compare-col">
                    <div class="compare-item-header">
                        <h2 class="inst-name" style="font-size: 1.2rem;"><span class="color-dot" style="background:${color}; vertical-align: middle;"></span>${esc(inst.n)}</h2>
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
