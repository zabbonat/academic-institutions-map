let searchWorker = null;
let isSearchReady = false;

// Phones use a plain scan over names: the full-text index needs too much memory there
const USE_SEARCH_WORKER = !window.matchMedia('(max-width: 768px), (pointer: coarse)').matches;

window.addEventListener('dataLoaded', () => {
    setupSearchUI();
});

// Build the full-text index once alternative names are in
window.addEventListener('extrasLoaded', () => {
    if (!USE_SEARCH_WORKER || searchWorker) return;
    searchWorker = new Worker('js/search-worker.js');
    searchWorker.onmessage = function(e) {
        if (e.data.type === 'ready') {
            isSearchReady = true;
            console.log('Search index ready');
        } else if (e.data.type === 'results') {
            window.dispatchEvent(new CustomEvent('searchResults', { detail: e.data }));
        }
    };
    searchWorker.postMessage({
        type: 'init',
        data: window.appState.allData.map(d => ({ id: d.id, n: d.n, a: d.a }))
    });
});

// Position of a match that starts a word, -1 if none
function wordStartMatch(text, q) {
    let pos = text.indexOf(q);
    while (pos > 0 && /[\p{L}\p{N}]/u.test(text.charAt(pos - 1))) {
        pos = text.indexOf(q, pos + 1);
    }
    return pos;
}

// Rank of one name against the query: 0 exact, 1 a word starts with it, 2 inside a word, 9 no match
function nameRank(text, q) {
    if (text.indexOf(q) < 0) return 9;
    if (text === q) return 0;
    return wordStartMatch(text, q) >= 0 ? 1 : 2;
}

// Plain scan over names and alternative names (acronyms included);
// best rank first, larger institutions first within each rank
function scanSearch(query, limit) {
    const q = query.toLowerCase();
    const data = window.appState.allData;
    const hits = [];
    for (let i = 0; i < data.length; i++) {
        const inst = data[i];
        const name = inst._ln || (inst._ln = inst.n.toLowerCase());
        let rank = nameRank(name, q);
        if (rank > 0 && inst.a) {
            for (let j = 0; j < inst.a.length && rank > 0; j++) {
                rank = Math.min(rank, nameRank(inst.a[j].toLowerCase(), q));
            }
        }
        if (rank < 9) hits.push([rank, inst.w || 0, inst.id]);
    }
    hits.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    return hits.slice(0, limit).map(h => h[2]);
}
window.scanSearch = scanSearch;

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

function setupSearchUI() {
    const searchInput = document.getElementById('search-input');
    const searchResults = document.getElementById('search-results');
    if (!searchInput || !searchResults) return;

    const handleSearch = (e) => {
        const query = e.target.value.trim();

        if (query.length < 2) {
            searchResults.classList.add('hidden');
            searchResults.innerHTML = '';
            return;
        }

        if (isSearchReady && searchWorker) {
            searchWorker.postMessage({ type: 'search', query });
        } else {
            renderResults(scanSearch(query, 15));
        }
    };

    const renderResults = (matchedIds) => {
        if (matchedIds.length === 0) {
            searchResults.innerHTML = '<div class="search-result-item"><span class="search-result-meta">No results found</span></div>';
            searchResults.classList.remove('hidden');
            return;
        }

        searchResults.innerHTML = '';

        const topIds = matchedIds.slice(0, 15);

        const esc = window.escapeHtml || (s => String(s ?? ''));
        topIds.forEach(id => {
            const doc = window.appState.dataById[id];
            if (!doc) return;

            const item = document.createElement('div');
            item.className = 'search-result-item';
            const worksMeta = doc.w ? ` • ${doc.w.toLocaleString()} works` : '';
            item.innerHTML = `
                <div class="search-result-name">${esc(doc.n)}</div>
                <div class="search-result-meta">${esc(doc.t || 'Unknown')} • ${esc(doc.c || 'Unknown')}${worksMeta}</div>
            `;

            item.addEventListener('click', () => {
                searchInput.value = doc.n;
                searchResults.classList.add('hidden');
                searchInput.blur();
                if (window.closeMobileSidebar) window.closeMobileSidebar();
                if (window.flyToInstitution) window.flyToInstitution(doc.id);
            });

            searchResults.appendChild(item);
        });

        searchResults.classList.remove('hidden');
    };

    window.addEventListener('searchResults', (e) => {
        if (e.detail.query === searchInput.value.trim()) {
            renderResults(e.detail.ids);
        }
    });

    const debouncedSearch = debounce(handleSearch, 200);
    searchInput.addEventListener('input', debouncedSearch);

    document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
            searchResults.classList.add('hidden');
        }
    });
}
