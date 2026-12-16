let currentDetailId = null;
let similarScopeSameCountry = false;
const MAX_COMPARE_ITEMS = 4;

function syncInstUrlParam(ror_id) {
    try {
        const url = new URL(window.location.href);
        if (ror_id) {
            url.searchParams.set('inst', ror_id);
        } else {
            url.searchParams.delete('inst');
            url.searchParams.delete('ror');
        }
        window.history.replaceState(null, '', url.toString());
    } catch (e) {
        // Ignore history errors in restricted contexts
    }
}

window.showDetail = function(ror_id) {
    currentDetailId = ror_id;
    const panel = document.getElementById('detail-panel');
    const content = document.getElementById('detail-content');

    const data = window.appState.dataById[ror_id];

    if (!data) {
        panel.classList.remove('hidden');
        content.innerHTML = `<div class="detail-loader">Error: Institution not found.</div>`;
        return;
    }

    panel.classList.remove('hidden');
    syncInstUrlParam(ror_id);
    renderDetailContent(data);
};

// Links and alternative names arrive after the map: refresh an open panel
window.addEventListener('extrasLoaded', () => {
    if (currentDetailId && !document.getElementById('detail-panel').classList.contains('hidden')) {
        const data = window.appState.dataById[currentDetailId];
        if (data) renderDetailContent(data);
    }
});

window.addEventListener('compareListUpdated', () => {
    if (currentDetailId && !document.getElementById('detail-panel').classList.contains('hidden')) {
        const data = window.appState.dataById[currentDetailId];
        if (data) renderDetailContent(data);
    }
});

document.getElementById('close-detail').addEventListener('click', () => {
    document.getElementById('detail-panel').classList.add('hidden');
    currentDetailId = null;
    syncInstUrlParam(null);
});

function safeExternalUrl(url) {
    if (!url || typeof url !== 'string') return null;
    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function flashCopiedButton(btn, label) {
    const orig = btn.textContent;
    btn.textContent = label || '✓ Copied';
    btn.classList.add('copied');
    setTimeout(() => {
        btn.textContent = orig;
        btn.classList.remove('copied');
    }, 1600);
}

// Fast single-pass peer recommender based on organizational taxonomy, disciplinary Jaccard overlap, and output scale
function findSimilarInstitutions(target, sameCountryOnly, limit) {
    const all = window.appState.allData || [];
    const targetFields = new Set(target.f || []);
    const targetFieldCount = targetFields.size;
    const targetLogW = Math.log10((target.w || 0) + 10);
    const targetLogH = Math.log10((target.h || 0) + 5);

    const best = []; // Fixed small top-k buffer

    for (let i = 0; i < all.length; i++) {
        const cand = all[i];
        if (cand.id === target.id) continue;
        if (sameCountryOnly && cand.c !== target.c) continue;

        let score = 0;
        if (cand.t === target.t) score += 40;
        if (cand.o === target.o) score += 20;
        if (cand.p && target.p && cand.p === target.p) score += 12;

        // Quick pre-check: skip low-taxonomy matches if buffer is full
        if (best.length >= limit && score + 28 <= best[best.length - 1].score) continue;

        if (targetFieldCount > 0 && cand.f && cand.f.length > 0) {
            let inter = 0;
            for (let j = 0; j < cand.f.length; j++) {
                if (targetFields.has(cand.f[j])) inter++;
            }
            if (inter > 0) {
                const union = targetFieldCount + cand.f.length - inter;
                score += (inter / union) * 28;
            }
        } else if (targetFieldCount === 0 && (!cand.f || cand.f.length === 0)) {
            score += 10;
        }

        const dW = Math.abs(Math.log10((cand.w || 0) + 10) - targetLogW);
        const dH = Math.abs(Math.log10((cand.h || 0) + 5) - targetLogH);
        score -= (dW * 6.5 + dH * 6.5);

        if (best.length < limit) {
            best.push({ inst: cand, score });
            best.sort((a, b) => b.score - a.score);
        } else if (score > best[best.length - 1].score) {
            best[best.length - 1] = { inst: cand, score };
            best.sort((a, b) => b.score - a.score);
        }
    }

    return best.map(item => ({
        inst: item.inst,
        matchPct: Math.max(40, Math.min(99, Math.round(item.score)))
    }));
}

function renderDetailContent(data) {
    const content = document.getElementById('detail-content');
    const esc = window.escapeHtml || (s => String(s ?? ''));
    const typeColor = window.getColorForType ? window.getColorForType(data.t) : '#4363d8';

    let html = '';

    // Header
    html += '<div class="inst-header">';
    html += `<h2 class="inst-name"><span class="color-dot" style="background:${typeColor}; vertical-align: middle;"></span>${esc(data.n)}</h2>`;

    if (data.a && Array.isArray(data.a) && data.a.length > 0) {
        html += `<div class="inst-alt-names">Also known as: ${esc(data.a.join(', '))}</div>`;
    }

    const profitPart = data.p && data.p !== 'Unknown' ? ` • ${esc(data.p)}` : '';
    const foundedPart = data.y ? ` • Founded ${esc(data.y)}` : '';
    const countryPart = data.c && data.c !== 'Unknown'
        ? `<button type="button" id="detail-country-profile-btn" class="inline-country-btn" title="Open Country Research Profile for ${esc(data.c)}">${esc(data.c)} 🏛️</button>`
        : 'Unknown';
    html += `<div class="inst-meta">${esc(data.t || 'Unknown')} • ${esc(data.o || 'Unknown')}${profitPart} • ${countryPart}${foundedPart}</div>`;

    html += `
        <div class="detail-id-row">
            <span class="ror-badge">ROR: ${esc(data.id)}</span>
            <button type="button" id="copy-ror-btn" class="detail-chip-btn" title="Copy ROR URL">Copy ROR</button>
            <button type="button" id="share-inst-btn" class="detail-chip-btn" title="Copy direct link to this institution">🔗 Share Link</button>
        </div>
    `;
    html += '</div>';

    // Show "Locate on Map" when detail is opened from Network or Temporal view
    const mapView = document.getElementById('map-view');
    const isOnMap = mapView && mapView.classList.contains('active');
    if (!isOnMap && data._pt) {
        html += `
            <button type="button" id="locate-on-map-btn" class="detail-btn">
                <span>🗺️</span> Locate on Main Map
            </button>
        `;
    }

    // Lineage Buttons (Only show if there are actual other institutions in the network)
    const counts = window.appState.lineageCounts || {};
    const hasPeers = data.l && Array.isArray(data.l) && data.l.some(lid => (counts[lid] || 0) > 1);

    if (hasPeers) {
        html += `
            <div class="detail-btn-row">
                <button type="button" id="show-lineage-btn" class="detail-btn" title="Explore interactive lineage network graph">
                    <span>🕸️</span> Lineage Graph
                </button>
                <button type="button" id="map-lineage-btn" class="detail-btn" title="Filter world map to related institutions">
                    <span>🗺️</span> Map Lineage
                </button>
            </div>
        `;
    }

    const compareCount = window.appState.compareList.length;
    const isInCompare = window.appState.compareList.includes(data.id);
    const compareCountSuffix = compareCount > 0 ? ` (${compareCount}/${MAX_COMPARE_ITEMS})` : '';
    html += `
        <button type="button" id="compare-btn" class="detail-btn ${isInCompare ? 'active' : ''}">
            <span>⚖️</span> ${isInCompare ? 'Remove from Compare' : 'Add to Compare'}${compareCountSuffix}
        </button>
    `;

    // Stats (2x2 grid: Works, Citations, h-index, Citations/Work)
    const w = data.w || 0;
    const cb = data.cb || 0;
    const cpp = w > 0 ? (cb / w).toFixed(1) : '0.0';
    html += `
        <div class="stat-grid">
            <div class="stat-box">
                <div class="stat-value">${w.toLocaleString()}</div>
                <div class="stat-label">Works</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">${cb.toLocaleString()}</div>
                <div class="stat-label">Citations</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">${data.h || 0}</div>
                <div class="stat-label">h-index</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">${cpp}</div>
                <div class="stat-label">Citations / Work</div>
            </div>
        </div>
    `;

    // Disciplines (clickable to filter)
    if (data.f && Array.isArray(data.f) && data.f.length > 0) {
        html += `<h3 class="section-title">Disciplines</h3>`;
        html += '<div class="tag-list">';
        data.f.forEach(field => {
            html += `<span class="tag clickable" data-field="${esc(field)}" title="Filter map by ${esc(field)}">${esc(field)}</span>`;
        });
        html += '</div>';
    }

    // Links
    const homepageUrl = safeExternalUrl(data.u);
    const wikiUrl = safeExternalUrl(data.wiki);
    html += `<h3 class="section-title">External Profiles</h3>`;
    html += '<ul class="links-list">';
    if (homepageUrl) html += `<li><a href="${esc(homepageUrl)}" target="_blank" rel="noopener noreferrer">Official Homepage ↗</a></li>`;
    if (wikiUrl) html += `<li><a href="${esc(wikiUrl)}" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a></li>`;
    if (!window.appState.extrasLoaded) html += `<li class="links-loading">Loading homepage and Wikipedia links…</li>`;
    html += `<li><a href="https://ror.org/${encodeURIComponent(data.id)}" target="_blank" rel="noopener noreferrer">ROR Registry (ror.org/${esc(data.id)}) ↗</a></li>`;
    html += `<li><a href="https://openalex.org/institutions/ror:${encodeURIComponent(data.id)}" target="_blank" rel="noopener noreferrer">OpenAlex Profile ↗</a></li>`;
    html += '</ul>';

    // Similar Institutions (#7)
    const similarPeers = findSimilarInstitutions(data, similarScopeSameCountry, 5);
    html += `
        <div class="similar-header-row">
            <h3 class="section-title" style="margin: 0; border: none; padding: 0;">Similar Institutions</h3>
            <div class="similar-scope-toggle">
                <button type="button" class="scope-pill ${!similarScopeSameCountry ? 'active' : ''}" data-scope="world">🌍 World</button>
                <button type="button" class="scope-pill ${similarScopeSameCountry ? 'active' : ''}" data-scope="country">🏳️ Same Country</button>
            </div>
        </div>
        <div class="similar-list">
            ${similarPeers.length === 0 ? `<div class="inst-meta">No matching peers found in this scope.</div>` : similarPeers.map(({ inst, matchPct }) => {
                const pColor = window.getColorForType ? window.getColorForType(inst.t) : '#4363d8';
                const peerInCompare = window.appState.compareList.includes(inst.id);
                return `
                    <div class="similar-item">
                        <div class="similar-item-main" data-id="${esc(inst.id)}">
                            <div class="similar-item-title">
                                <span class="color-dot" style="background:${pColor}; width:8px; height:8px; flex-shrink:0;"></span>
                                <span class="similar-name">${esc(inst.n)}</span>
                            </div>
                            <div class="similar-meta">${esc(inst.c)} • ${(inst.w || 0).toLocaleString()} works • h=${inst.h || 0} • <span class="match-pct">${matchPct}% match</span></div>
                        </div>
                        <button type="button" class="similar-compare-btn ${peerInCompare ? 'active' : ''}" data-peer-id="${esc(inst.id)}" title="Compare side-by-side with ${esc(data.n)}">⚖️</button>
                    </div>
                `;
            }).join('')}
        </div>
    `;

    content.innerHTML = html;

    // Country Profile trigger
    const countryProfileBtn = document.getElementById('detail-country-profile-btn');
    if (countryProfileBtn) {
        countryProfileBtn.onclick = () => {
            if (window.openCountryProfile) window.openCountryProfile(data.c);
        };
    }

    // Copy ROR button
    const copyRorBtn = document.getElementById('copy-ror-btn');
    if (copyRorBtn && window.copyTextToClipboard) {
        copyRorBtn.onclick = () => {
            window.copyTextToClipboard(`https://ror.org/${data.id}`).then(() => {
                flashCopiedButton(copyRorBtn, '✓ ROR Copied');
            });
        };
    }

    // Share Link button
    const shareBtn = document.getElementById('share-inst-btn');
    if (shareBtn && window.copyTextToClipboard) {
        shareBtn.onclick = () => {
            const shareUrl = `${window.location.origin}${window.location.pathname}?inst=${encodeURIComponent(data.id)}`;
            window.copyTextToClipboard(shareUrl).then(() => {
                flashCopiedButton(shareBtn, '✓ Link Copied');
            });
        };
    }

    // Locate on Map button
    const locateBtn = document.getElementById('locate-on-map-btn');
    if (locateBtn) {
        locateBtn.onclick = () => {
            if (window.flyToInstitution) window.flyToInstitution(data.id);
        };
    }

    // Lineage Graph & Map Lineage buttons
    const lineageBtn = document.getElementById('show-lineage-btn');
    if (lineageBtn) {
        lineageBtn.onclick = () => {
            if (window.showNetwork) window.showNetwork(data.id);
        };
    }

    const mapLineageBtn = document.getElementById('map-lineage-btn');
    if (mapLineageBtn) {
        mapLineageBtn.onclick = () => {
            if (window.setLineageFilter) {
                window.setLineageFilter(data.l, data.n);
                if (window.innerWidth <= 768) {
                    const sb = document.getElementById('sidebar');
                    if (sb) sb.classList.remove('open');
                    document.getElementById('detail-panel').classList.add('hidden');
                }
            }
        };
    }

    // Clickable discipline tags
    content.querySelectorAll('.tag.clickable[data-field]').forEach(tag => {
        tag.onclick = () => {
            const field = tag.dataset.field;
            if (window.filterByDiscipline) {
                window.filterByDiscipline(field);
                if (window.innerWidth <= 768) {
                    document.getElementById('detail-panel').classList.add('hidden');
                }
            }
        };
    });

    // Similar Institutions scope toggle, click-to-fly, and 1-click pair comparison
    content.querySelectorAll('.scope-pill').forEach(pill => {
        pill.onclick = () => {
            similarScopeSameCountry = pill.dataset.scope === 'country';
            renderDetailContent(data);
        };
    });

    content.querySelectorAll('.similar-item-main[data-id]').forEach(item => {
        item.onclick = () => {
            const peerId = item.dataset.id;
            if (window.flyToInstitution) window.flyToInstitution(peerId);
        };
    });

    content.querySelectorAll('.similar-compare-btn[data-peer-id]').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const peerId = btn.dataset.peerId;
            const list = window.appState.compareList;

            // Ensure current institution is in compare list too when pairing
            if (!list.includes(data.id) && list.length < MAX_COMPARE_ITEMS) {
                list.push(data.id);
            }

            const peerIdx = list.indexOf(peerId);
            if (peerIdx > -1) {
                list.splice(peerIdx, 1);
            } else {
                if (list.length >= MAX_COMPARE_ITEMS) {
                    alert(`You can compare up to ${MAX_COMPARE_ITEMS} institutions at once.`);
                    return;
                }
                list.push(peerId);
            }
            renderDetailContent(data);
            window.dispatchEvent(new CustomEvent('compareListUpdated'));
        };
    });

    // Compare button (up to 4 institutions)
    const compareBtn = document.getElementById('compare-btn');
    if (compareBtn) {
        compareBtn.onclick = () => {
            const list = window.appState.compareList;
            const idx = list.indexOf(data.id);
            if (idx > -1) {
                list.splice(idx, 1);
            } else {
                if (list.length >= MAX_COMPARE_ITEMS) {
                    alert(`You can compare up to ${MAX_COMPARE_ITEMS} institutions at once. Remove one from the comparison panel first.`);
                    return;
                }
                list.push(data.id);
            }
            renderDetailContent(data);
            window.dispatchEvent(new CustomEvent('compareListUpdated'));
        };
    }
}
