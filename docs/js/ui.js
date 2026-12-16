// Load a library only when a view needs it (keeps the first load light on phones)
const loadedScripts = {};
window.loadScriptOnce = function(url) {
    if (!loadedScripts[url]) {
        loadedScripts[url] = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = url;
            script.onload = resolve;
            script.onerror = () => {
                delete loadedScripts[url];
                reject(new Error(`Could not load ${url}`));
            };
            document.head.appendChild(script);
        });
    }
    return loadedScripts[url];
};

(function() {
    const sidebar = document.getElementById('sidebar');
    const collapseBtn = document.getElementById('collapse-sidebar');
    const expandBtn = document.getElementById('expand-sidebar');
    const navTabs = document.querySelectorAll('.nav-tab');
    const viewContainers = document.querySelectorAll('.view-container');
    const mobileQuery = window.matchMedia('(max-width: 768px)');

    // Phone: the sidebar is a drawer over the map
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const backdrop = document.getElementById('sidebar-backdrop');
    const mobileShowBtn = document.getElementById('mobile-show-results');

    window.closeMobileSidebar = function() {
        sidebar.classList.remove('open');
    };

    if (mobileMenuBtn) mobileMenuBtn.onclick = () => sidebar.classList.add('open');
    if (backdrop) backdrop.onclick = window.closeMobileSidebar;
    if (mobileShowBtn) mobileShowBtn.onclick = window.closeMobileSidebar;

    window.addEventListener('filtersApplied', (e) => {
        if (mobileShowBtn) mobileShowBtn.textContent = `Show ${e.detail.length.toLocaleString()} institutions`;
    });

    // Sidebar Toggle
    collapseBtn.onclick = () => {
        if (mobileQuery.matches) {
            window.closeMobileSidebar();
            return;
        }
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
    window.switchToView = function(targetView) {
        const tab = Array.from(navTabs).find(t => t.dataset.view === targetView);
        if (!tab) return;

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
            if (window.appState && window.appState.map) {
                setTimeout(() => window.appState.map.invalidateSize(), 50);
            }
        } else if (targetView === 'dashboard') {
            if (window.renderDashboard) window.renderDashboard();
        } else if (targetView === 'temporal') {
            if (window.activateTemporalView) window.activateTemporalView();
        }
    };

    navTabs.forEach(tab => {
        tab.onclick = () => {
            const targetView = tab.dataset.view;
            if (mobileQuery.matches) {
                document.getElementById('detail-panel').classList.add('hidden');
            }
            window.switchToView(targetView);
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
    const navCreditBtn = document.getElementById('nav-credit-btn');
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
    if (navCreditBtn) navCreditBtn.addEventListener('click', openCiteModal);
    if (sidebarCiteBtn) sidebarCiteBtn.addEventListener('click', openCiteModal);
    if (closeCiteBtn) closeCiteBtn.addEventListener('click', closeCiteModal);

    if (citeModal) {
        citeModal.addEventListener('click', (e) => {
            if (e.target === citeModal) closeCiteModal();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (citeModal && !citeModal.classList.contains('hidden')) {
            closeCiteModal();
            return;
        }
        const compareModal = document.getElementById('compare-modal');
        if (compareModal && !compareModal.classList.contains('hidden')) {
            compareModal.classList.add('hidden');
            return;
        }
        const detailPanel = document.getElementById('detail-panel');
        if (detailPanel && !detailPanel.classList.contains('hidden')) {
            const closeDetailBtn = document.getElementById('close-detail');
            if (closeDetailBtn) closeDetailBtn.click();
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

    window.copyTextToClipboard = copyTextWithFallback;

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
