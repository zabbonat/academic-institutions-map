(function() {
    const sidebar = document.getElementById('sidebar');
    const collapseBtn = document.getElementById('collapse-sidebar');
    const expandBtn = document.getElementById('expand-sidebar');
    const navTabs = document.querySelectorAll('.nav-tab');
    const viewContainers = document.querySelectorAll('.view-container');

    // Sidebar Toggle
    collapseBtn.onclick = () => {
        sidebar.classList.add('collapsed');
        expandBtn.classList.remove('hidden');
        // Trigger map resize after transition
        setTimeout(() => {
            window.appState.map.invalidateSize();
            if (window.invalidateTemporalMap) window.invalidateTemporalMap();
        }, 300);
    };

    expandBtn.onclick = () => {
        sidebar.classList.remove('collapsed');
        expandBtn.classList.add('hidden');
        setTimeout(() => {
            window.appState.map.invalidateSize();
            if (window.invalidateTemporalMap) window.invalidateTemporalMap();
        }, 300);
    };

    // View Switching
    navTabs.forEach(tab => {
        tab.onclick = () => {
            const targetView = tab.dataset.view;
            
            navTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            viewContainers.forEach(vc => {
                if (vc.id === `${targetView}-view`) {
                    vc.classList.remove('hidden');
                    vc.classList.add('active');
                } else {
                    vc.classList.add('hidden');
                    vc.classList.remove('active');
                }
            });

            if (targetView !== 'temporal' && window.pauseTemporalPlayback) {
                window.pauseTemporalPlayback();
            }

            if (targetView === 'map') {
                window.appState.map.invalidateSize();
            } else if (targetView === 'dashboard') {
                if (window.renderDashboard) window.renderDashboard();
            } else if (targetView === 'temporal') {
                if (window.activateTemporalView) window.activateTemporalView();
            }
        };
    });

    // Heatmap Toggle
    const heatmapToggle = document.getElementById('heatmap-toggle');
    let heatmapLayer = null;

    heatmapToggle.onchange = (e) => {
        const active = e.target.checked;
        if (active) {
            window.appState.clusterGroup.remove();
            renderHeatmap();
        } else {
            if (heatmapLayer) heatmapLayer.remove();
            window.appState.map.addLayer(window.appState.clusterGroup);
        }
    };

    window.addEventListener('filtersApplied', () => {
        if (heatmapToggle.checked) {
            renderHeatmap();
        }
    });

    function renderHeatmap() {
        if (heatmapLayer) heatmapLayer.remove();
        
        const data = window.appState.currentFilteredData || window.appState.allData;
        const points = data
            .filter(d => d.lat && d.lng)
            .map(d => [d.lat, d.lng, Math.sqrt(d.w || 1) / 10]); // Weight by works

        heatmapLayer = L.heatLayer(points, {
            radius: 20,
            blur: 15,
            maxZoom: 10,
            max: 1.0
        }).addTo(window.appState.map);
    }

    // Citation Modal
    const citeModal = document.getElementById('cite-modal');
    const openCiteBtn = document.getElementById('open-cite-btn');
    const sidebarCiteBtn = document.getElementById('sidebar-cite-btn');
    const closeCiteBtn = document.getElementById('close-cite');
    const downloadBibBtn = document.getElementById('download-bib-btn');

    function openCiteModal() {
        if (citeModal) citeModal.classList.remove('hidden');
    }

    function closeCiteModal() {
        if (citeModal) citeModal.classList.add('hidden');
    }

    if (openCiteBtn) openCiteBtn.addEventListener('click', openCiteModal);
    if (sidebarCiteBtn) sidebarCiteBtn.addEventListener('click', openCiteModal);
    if (closeCiteBtn) closeCiteBtn.addEventListener('click', closeCiteModal);

    if (citeModal) {
        citeModal.addEventListener('click', (e) => {
            if (e.target === citeModal) closeCiteModal();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && citeModal && !citeModal.classList.contains('hidden')) {
            closeCiteModal();
        }
    });

    function copyTextWithFallback(text) {
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text);
        }
        return new Promise((resolve, reject) => {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            try {
                document.execCommand('copy');
                resolve();
            } catch (err) {
                reject(err);
            } finally {
                document.body.removeChild(ta);
            }
        });
    }

    document.querySelectorAll('[data-copy-target]').forEach(btn => {
        const defaultLabel = btn.textContent;
        btn.addEventListener('click', () => {
            const targetEl = document.getElementById(btn.dataset.copyTarget);
            if (!targetEl) return;
            copyTextWithFallback(targetEl.textContent.trim()).then(() => {
                btn.textContent = '✓ Copied';
                btn.classList.add('copied');
                setTimeout(() => {
                    btn.textContent = defaultLabel;
                    btn.classList.remove('copied');
                }, 1800);
            });
        });
    });

    if (downloadBibBtn) {
        downloadBibBtn.addEventListener('click', () => {
            const bibEl = document.getElementById('cite-bibtex-text');
            if (!bibEl) return;
            const blob = new Blob([bibEl.textContent.trim() + '\n'], { type: 'application/x-bibtex;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'abbonato_diodati_2026.bib';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        });
    }

})();
