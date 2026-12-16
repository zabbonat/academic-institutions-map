window.escapeHtml = function(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

let activeFilters = {
    allTypes: [],
    allOwnerships: [],
    allProfits: [],
    types: new Set(),
    ownerships: new Set(),
    profits: new Set(),
    countries: new Set(),
    discipline: '',
    minWorks: 0,
    maxWorks: Infinity,
    dataMaxWorks: 1200000,
    minHIndex: 0,
    dataMaxHIndex: 2000,
    minYear: null,
    maxYear: null,
    dataMinYear: 712,
    dataMaxYear: 2025,
    lineageIds: null,
    lineageRootName: ''
};

let currentSort = {
    column: 'w',
    desc: true
};

let resetWorksSliderVisuals = null;

window.addEventListener('dataLoaded', (e) => {
    const { types, countries, ownerships, profits = [] } = e.detail;

    activeFilters.allTypes = Array.from(types);
    activeFilters.allOwnerships = Array.from(ownerships);
    activeFilters.allProfits = Array.from(profits);

    // By default all types, ownerships, and profit statuses are active
    activeFilters.types = new Set(types);
    activeFilters.ownerships = new Set(ownerships);
    activeFilters.profits = new Set(profits);

    buildTypeFilters(types);
    buildOwnershipFilters(ownerships);
    buildProfitFilters(profits);
    buildCountryFilters(countries);
    buildDisciplineFilters(e.detail.fields || []);
    setupSlider();
    setupHIndexAndYearFilters();
    setupSummaryAndExportControls();
    setupTableSorting();
    setupLineageControls();
    setupDarkMode();

    // First apply fills the map
    applyFilters();

    // Setup Top Institutions toggle
    const toggleTop = document.getElementById('toggle-top-institutions');
    const topContent = document.getElementById('top-institutions-content');
    const topIcon = document.getElementById('top-inst-icon');

    if (toggleTop) {
        toggleTop.addEventListener('click', () => {
            if (topContent.style.display === 'none') {
                topContent.style.display = 'block';
                topIcon.textContent = '▲';
                updateTable(window.appState.currentFilteredData || []);
            } else {
                topContent.style.display = 'none';
                topIcon.textContent = '▼';
            }
        });
    }
});

function setupDarkMode() {
    const toggle = document.getElementById('dark-mode-toggle');
    if (toggle) {
        toggle.addEventListener('click', () => {
            const isDark = document.body.classList.toggle('dark-mode');
            localStorage.setItem('dark-mode', isDark);

            if (window.updateMapTheme) {
                window.updateMapTheme();
            }
            window.dispatchEvent(new CustomEvent('themeChanged', { detail: { isDark } }));
        });
    }
}

function setupLineageControls() {
    const clearBtn = document.getElementById('clear-lineage-filter');
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            activeFilters.lineageIds = null;
            activeFilters.lineageRootName = '';
            document.getElementById('lineage-active-banner').classList.add('hidden');
            applyFilters();
        });
    }
}

window.setLineageFilter = function(lineageIds, rootName) {
    if (!lineageIds || !Array.isArray(lineageIds) || lineageIds.length === 0) return;
    activeFilters.lineageIds = lineageIds;
    activeFilters.lineageRootName = rootName || '';

    if (window.switchToView) {
        window.switchToView('map');
    }

    const banner = document.getElementById('lineage-active-banner');
    const info = document.getElementById('lineage-info');
    if (banner && info) {
        banner.classList.remove('hidden');
        info.innerHTML = `
            <div>Showing institutions related to: <strong>${window.escapeHtml(rootName)}</strong></div>
            <div style="margin-top: 8px; font-style: italic; color: rgba(255,255,255,0.85);">Zoom out to explore the global organizational network.</div>
        `;
    }

    applyFilters();

    // Auto-zoom to fit the lineage
    if (window.appState.map) {
        const lineageSet = new Set(lineageIds);
        const lineagePoints = [];
        window.appState.allData.forEach(inst => {
            if (inst.lat && inst.lng && inst.l && Array.isArray(inst.l)) {
                if (inst.l.some(id => lineageSet.has(id))) {
                    lineagePoints.push([inst.lat, inst.lng]);
                }
            }
        });

        if (lineagePoints.length > 0) {
            const bounds = L.latLngBounds(lineagePoints);
            window.appState.map.fitBounds(bounds, { padding: [50, 50], maxZoom: 8 });
        }
    }
};

window.filterByDiscipline = function(field) {
    if (!field) return;
    const select = document.getElementById('discipline-filter');
    const clearBtn = document.getElementById('clear-discipline-filter');
    if (!select) return;

    select.value = field;
    if (select.value !== field) return;
    activeFilters.discipline = field;
    if (clearBtn) clearBtn.style.display = 'inline-block';
    applyFilters();
};

function buildTypeFilters(types) {
    const container = document.getElementById('type-filters');
    if (!container) return;
    container.innerHTML = '';

    types.forEach(type => {
        const label = document.createElement('label');
        const color = window.getColorForType ? window.getColorForType(type) : '#4363d8';
        label.innerHTML = `
            <input type="checkbox" checked value="${window.escapeHtml(type)}">
            <span class="color-dot" style="background-color: ${color}"></span>
            ${window.escapeHtml(type)}
        `;

        label.querySelector('input').addEventListener('change', (e) => {
            if (e.target.checked) activeFilters.types.add(type);
            else activeFilters.types.delete(type);
            debouncedApplyFilters();
        });

        container.appendChild(label);
    });

    const selectAllBtn = document.getElementById('select-all-types');
    const clearAllBtn = document.getElementById('clear-all-types');

    if (selectAllBtn) {
        selectAllBtn.addEventListener('click', () => {
            activeFilters.types = new Set(types);
            container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true);
            applyFilters();
        });
    }

    if (clearAllBtn) {
        clearAllBtn.addEventListener('click', () => {
            activeFilters.types.clear();
            container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
            applyFilters();
        });
    }
}

function buildOwnershipFilters(ownerships) {
    const container = document.getElementById('ownership-filters');
    if (!container) return;
    container.innerHTML = '';
    const sorted = Array.from(ownerships).sort();
    sorted.forEach(own => {
        const label = document.createElement('label');
        label.className = 'country-label';
        label.innerHTML = `
            <input type="checkbox" checked value="${window.escapeHtml(own)}">
            ${window.escapeHtml(own)}
        `;

        label.querySelector('input').addEventListener('change', (e) => {
            if (e.target.checked) activeFilters.ownerships.add(own);
            else activeFilters.ownerships.delete(own);
            debouncedApplyFilters();
        });

        container.appendChild(label);
    });
}

function buildProfitFilters(profits) {
    const container = document.getElementById('profit-filters');
    if (!container) return;
    container.innerHTML = '';
    profits.forEach(prof => {
        const label = document.createElement('label');
        label.className = 'country-label';
        label.innerHTML = `
            <input type="checkbox" checked value="${window.escapeHtml(prof)}">
            ${window.escapeHtml(prof)}
        `;

        label.querySelector('input').addEventListener('change', (e) => {
            if (e.target.checked) activeFilters.profits.add(prof);
            else activeFilters.profits.delete(prof);
            debouncedApplyFilters();
        });

        container.appendChild(label);
    });
}

function buildDisciplineFilters(fields) {
    const select = document.getElementById('discipline-filter');
    const clearBtn = document.getElementById('clear-discipline-filter');
    if (!select) return;

    const sortedFields = fields.filter(f => f).sort();
    sortedFields.forEach(field => {
        const option = document.createElement('option');
        option.value = field;
        option.textContent = field;
        select.appendChild(option);
    });

    select.addEventListener('change', (e) => {
        activeFilters.discipline = e.target.value;
        if (clearBtn) clearBtn.style.display = activeFilters.discipline ? 'inline-block' : 'none';
        applyFilters();
    });

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            activeFilters.discipline = '';
            select.value = '';
            clearBtn.style.display = 'none';
            applyFilters();
        });
    }
}

function buildCountryFilters(countries) {
    const container = document.getElementById('country-filters');
    if (!container) return;
    container.innerHTML = '';
    const sortedCountries = countries.filter(c => c).sort();

    sortedCountries.forEach(country => {
        const label = document.createElement('label');
        label.className = 'country-label';
        label.innerHTML = `
            <input type="checkbox" value="${window.escapeHtml(country)}">
            ${window.escapeHtml(country)}
        `;

        label.querySelector('input').addEventListener('change', (e) => {
            if (e.target.checked) activeFilters.countries.add(country);
            else activeFilters.countries.delete(country);
            debouncedApplyFilters();
        });

        container.appendChild(label);
    });

    const searchInput = document.getElementById('country-search');
    if (searchInput) {
        const handleCountrySearch = (e) => {
            const query = e.target.value.toLowerCase().trim();
            const labels = container.querySelectorAll('.country-label');
            labels.forEach(label => {
                const country = label.textContent.trim().toLowerCase();
                label.style.display = country.includes(query) ? 'flex' : 'none';
            });
        };
        searchInput.addEventListener('input', debounce(handleCountrySearch, 100));
    }

    const clearBtn = document.getElementById('clear-country-filter');
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            activeFilters.countries.clear();
            container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
            if (searchInput) searchInput.value = '';
            container.querySelectorAll('.country-label').forEach(label => label.style.display = 'flex');
            applyFilters();
        });
    }
}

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

const debouncedApplyFilters = debounce(applyFilters, 150);

function setupSlider() {
    const minSlider = document.getElementById('works-min-slider');
    const maxSlider = document.getElementById('works-max-slider');
    const minInput = document.getElementById('works-min-input');
    const maxInput = document.getElementById('works-max-input');
    const fill = document.getElementById('works-range-fill');
    const resetBtn = document.getElementById('reset-works-filter');
    if (!minSlider || !maxSlider || !minInput || !maxInput) return;

    let maxW = 0;
    const allData = window.appState.allData || [];
    for (let i = 0; i < allData.length; i++) {
        const w = allData[i].w || 0;
        if (w > maxW) maxW = w;
    }
    if (maxW <= 0) maxW = 1200000;

    activeFilters.dataMaxWorks = maxW;
    activeFilters.minWorks = 0;
    activeFilters.maxWorks = maxW;

    minInput.max = maxW;
    maxInput.max = maxW;
    minInput.value = 0;
    maxInput.value = maxW;

    const sliderToWorks = (pos) => {
        if (pos <= 0) return 0;
        if (pos >= 1000) return maxW;
        const raw = Math.pow(maxW + 1, pos / 1000) - 1;
        let step = 1;
        if (raw >= 100000) step = 1000;
        else if (raw >= 10000) step = 500;
        else if (raw >= 1000) step = 50;
        else if (raw >= 100) step = 10;
        return Math.min(maxW, Math.max(0, Math.round(raw / step) * step));
    };

    const worksToSlider = (val) => {
        if (val <= 0) return 0;
        if (val >= maxW) return 1000;
        return Math.round(1000 * Math.log(val + 1) / Math.log(maxW + 1));
    };

    const updateVisuals = () => {
        const pMin = (Number(minSlider.value) / 1000) * 100;
        const pMax = (Number(maxSlider.value) / 1000) * 100;
        if (fill) {
            fill.style.left = `${pMin}%`;
            fill.style.right = `${100 - pMax}%`;
        }
        minSlider.style.zIndex = Number(minSlider.value) > 900 ? '5' : '3';
        maxSlider.style.zIndex = '4';

        if (resetBtn) {
            const isModified = activeFilters.minWorks > 0 || activeFilters.maxWorks < maxW;
            resetBtn.style.display = isModified ? 'inline-block' : 'none';
        }
    };

    minSlider.addEventListener('input', () => {
        if (Number(minSlider.value) > Number(maxSlider.value)) {
            minSlider.value = maxSlider.value;
        }
        const val = sliderToWorks(Number(minSlider.value));
        activeFilters.minWorks = Math.min(val, activeFilters.maxWorks);
        minInput.value = activeFilters.minWorks;
        updateVisuals();
        debouncedApplyFilters();
    });

    maxSlider.addEventListener('input', () => {
        if (Number(maxSlider.value) < Number(minSlider.value)) {
            maxSlider.value = minSlider.value;
        }
        const val = sliderToWorks(Number(maxSlider.value));
        activeFilters.maxWorks = Math.max(val, activeFilters.minWorks);
        maxInput.value = activeFilters.maxWorks;
        updateVisuals();
        debouncedApplyFilters();
    });

    const handleInputChange = () => {
        let minVal = parseInt(minInput.value, 10);
        let maxVal = parseInt(maxInput.value, 10);
        if (isNaN(minVal) || minVal < 0) minVal = 0;
        if (isNaN(maxVal) || maxVal > maxW) maxVal = maxW;
        if (minVal > maxW) minVal = maxW;
        if (maxVal < 0) maxVal = 0;
        if (minVal > maxVal) {
            const tmp = minVal;
            minVal = maxVal;
            maxVal = tmp;
        }
        activeFilters.minWorks = minVal;
        activeFilters.maxWorks = maxVal;
        minInput.value = minVal;
        maxInput.value = maxVal;
        minSlider.value = worksToSlider(minVal);
        maxSlider.value = worksToSlider(maxVal);
        updateVisuals();
        debouncedApplyFilters();
    };

    minInput.addEventListener('change', handleInputChange);
    maxInput.addEventListener('change', handleInputChange);

    resetWorksSliderVisuals = () => {
        activeFilters.minWorks = 0;
        activeFilters.maxWorks = maxW;
        minInput.value = 0;
        maxInput.value = maxW;
        minSlider.value = 0;
        maxSlider.value = 1000;
        updateVisuals();
    };

    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            resetWorksSliderVisuals();
            applyFilters();
        });
    }

    updateVisuals();
}

function setupHIndexAndYearFilters() {
    const hInput = document.getElementById('hindex-min-input');
    const resetHBtn = document.getElementById('reset-hindex-filter');
    const yMinInput = document.getElementById('year-min-input');
    const yMaxInput = document.getElementById('year-max-input');
    const resetYBtn = document.getElementById('reset-year-filter');

    const allData = window.appState.allData || [];
    let maxH = 0;
    let minY = 9999;
    let maxY = 0;
    for (let i = 0; i < allData.length; i++) {
        const h = allData[i].h || 0;
        if (h > maxH) maxH = h;
        const y = allData[i].y;
        if (y) {
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    if (maxH <= 0) maxH = 2000;
    if (minY > maxY) {
        minY = 712;
        maxY = 2025;
    }

    activeFilters.dataMaxHIndex = maxH;
    activeFilters.dataMinYear = minY;
    activeFilters.dataMaxYear = maxY;

    if (hInput) {
        hInput.max = maxH;
        hInput.value = 0;
        const handleHChange = () => {
            let val = parseInt(hInput.value, 10);
            if (isNaN(val) || val < 0) val = 0;
            if (val > maxH) val = maxH;
            hInput.value = val;
            activeFilters.minHIndex = val;
            if (resetHBtn) resetHBtn.style.display = val > 0 ? 'inline-block' : 'none';
            debouncedApplyFilters();
        };
        hInput.addEventListener('change', handleHChange);
        hInput.addEventListener('input', handleHChange);
    }

    if (resetHBtn) {
        resetHBtn.addEventListener('click', () => {
            activeFilters.minHIndex = 0;
            if (hInput) hInput.value = 0;
            resetHBtn.style.display = 'none';
            applyFilters();
        });
    }

    if (yMinInput && yMaxInput) {
        yMinInput.placeholder = String(minY);
        yMaxInput.placeholder = String(maxY);
        yMinInput.min = minY;
        yMinInput.max = maxY;
        yMaxInput.min = minY;
        yMaxInput.max = maxY;

        const handleYearChange = () => {
            const rawMin = yMinInput.value.trim();
            const rawMax = yMaxInput.value.trim();
            let parsedMin = rawMin === '' ? null : parseInt(rawMin, 10);
            let parsedMax = rawMax === '' ? null : parseInt(rawMax, 10);

            if (parsedMin != null && isNaN(parsedMin)) parsedMin = null;
            if (parsedMax != null && isNaN(parsedMax)) parsedMax = null;

            if (parsedMin != null && parsedMax != null && parsedMin > parsedMax) {
                const tmp = parsedMin;
                parsedMin = parsedMax;
                parsedMax = tmp;
                yMinInput.value = parsedMin;
                yMaxInput.value = parsedMax;
            }

            activeFilters.minYear = parsedMin;
            activeFilters.maxYear = parsedMax;
            if (resetYBtn) {
                resetYBtn.style.display = (parsedMin != null || parsedMax != null) ? 'inline-block' : 'none';
            }
            debouncedApplyFilters();
        };

        yMinInput.addEventListener('change', handleYearChange);
        yMaxInput.addEventListener('change', handleYearChange);
    }

    if (resetYBtn) {
        resetYBtn.addEventListener('click', () => {
            activeFilters.minYear = null;
            activeFilters.maxYear = null;
            if (yMinInput) yMinInput.value = '';
            if (yMaxInput) yMaxInput.value = '';
            resetYBtn.style.display = 'none';
            applyFilters();
        });
    }
}

function countActiveFilterDimensions() {
    let count = 0;
    if (activeFilters.types.size < activeFilters.allTypes.length) count++;
    if (activeFilters.ownerships.size < activeFilters.allOwnerships.length) count++;
    if (activeFilters.allProfits.length > 0 && activeFilters.profits.size < activeFilters.allProfits.length) count++;
    if (activeFilters.countries.size > 0) count++;
    if (activeFilters.discipline) count++;
    if (activeFilters.minWorks > 0 || activeFilters.maxWorks < activeFilters.dataMaxWorks) count++;
    if (activeFilters.minHIndex > 0) count++;
    if (activeFilters.minYear != null || activeFilters.maxYear != null) count++;
    if (activeFilters.lineageIds) count++;
    return count;
}

function updateSummaryBar(filteredCount, totalCount) {
    const countText = document.getElementById('filtered-count-text');
    const badge = document.getElementById('active-filters-badge');
    const resetAllBtn = document.getElementById('reset-all-filters-btn');
    const exportBtn = document.getElementById('export-csv-btn');

    if (countText) {
        countText.textContent = filteredCount === totalCount
            ? `${totalCount.toLocaleString()} institutions`
            : `${filteredCount.toLocaleString()} of ${totalCount.toLocaleString()} institutions`;
    }

    const activeDimCount = countActiveFilterDimensions();
    if (badge) {
        if (activeDimCount > 0) {
            badge.textContent = `${activeDimCount} filter${activeDimCount > 1 ? 's' : ''}`;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    }

    if (resetAllBtn) {
        if (activeDimCount > 0) {
            resetAllBtn.classList.remove('hidden');
        } else {
            resetAllBtn.classList.add('hidden');
        }
    }

    if (exportBtn) {
        exportBtn.disabled = filteredCount === 0;
    }
}

function resetAllFilters() {
    activeFilters.types = new Set(activeFilters.allTypes);
    activeFilters.ownerships = new Set(activeFilters.allOwnerships);
    activeFilters.profits = new Set(activeFilters.allProfits);
    activeFilters.countries.clear();
    activeFilters.discipline = '';
    activeFilters.minHIndex = 0;
    activeFilters.minYear = null;
    activeFilters.maxYear = null;
    activeFilters.lineageIds = null;
    activeFilters.lineageRootName = '';

    document.querySelectorAll('#type-filters input[type="checkbox"], #ownership-filters input[type="checkbox"], #profit-filters input[type="checkbox"]').forEach(cb => {
        cb.checked = true;
    });

    const countryContainer = document.getElementById('country-filters');
    if (countryContainer) {
        countryContainer.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
        countryContainer.querySelectorAll('.country-label').forEach(label => label.style.display = 'flex');
    }
    const countrySearch = document.getElementById('country-search');
    if (countrySearch) countrySearch.value = '';

    const discSelect = document.getElementById('discipline-filter');
    if (discSelect) discSelect.value = '';
    const clearDiscBtn = document.getElementById('clear-discipline-filter');
    if (clearDiscBtn) clearDiscBtn.style.display = 'none';

    if (resetWorksSliderVisuals) resetWorksSliderVisuals();

    const hInput = document.getElementById('hindex-min-input');
    if (hInput) hInput.value = 0;
    const resetHBtn = document.getElementById('reset-hindex-filter');
    if (resetHBtn) resetHBtn.style.display = 'none';

    const yMinInput = document.getElementById('year-min-input');
    const yMaxInput = document.getElementById('year-max-input');
    if (yMinInput) yMinInput.value = '';
    if (yMaxInput) yMaxInput.value = '';
    const resetYBtn = document.getElementById('reset-year-filter');
    if (resetYBtn) resetYBtn.style.display = 'none';

    const lineageBanner = document.getElementById('lineage-active-banner');
    if (lineageBanner) lineageBanner.classList.add('hidden');

    applyFilters();
}

function escapeCsvCell(val) {
    if (val == null) return '';
    const s = String(val);
    if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
        return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
}

function exportFilteredCsv() {
    const data = window.appState.currentFilteredData || window.appState.allData || [];
    if (data.length === 0) return;

    const headers = [
        'ror_id',
        'name',
        'type',
        'ownership',
        'profit_status',
        'country',
        'founded_year',
        'works_count',
        'citations_count',
        'citations_per_work',
        'h_index',
        'disciplines',
        'homepage_url',
        'ror_url'
    ];

    const lines = [headers.join(',')];
    for (let i = 0; i < data.length; i++) {
        const d = data[i];
        const w = d.w || 0;
        const cb = d.cb || 0;
        const cpp = w > 0 ? (cb / w).toFixed(2) : '0.00';
        lines.push([
            escapeCsvCell(d.id),
            escapeCsvCell(d.n),
            escapeCsvCell(d.t),
            escapeCsvCell(d.o),
            escapeCsvCell(d.p && d.p !== 'Unknown' ? d.p : ''),
            escapeCsvCell(d.c && d.c !== 'Unknown' ? d.c : ''),
            escapeCsvCell(d.y || ''),
            w,
            cb,
            cpp,
            d.h || 0,
            escapeCsvCell(d.f ? d.f.join('; ') : ''),
            escapeCsvCell(d.u || ''),
            escapeCsvCell(`https://ror.org/${d.id}`)
        ].join(','));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `academic_institutions_${data.length}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function setupSummaryAndExportControls() {
    const resetAllBtn = document.getElementById('reset-all-filters-btn');
    const exportBtn = document.getElementById('export-csv-btn');

    if (resetAllBtn) {
        resetAllBtn.addEventListener('click', resetAllFilters);
    }
    if (exportBtn) {
        exportBtn.addEventListener('click', exportFilteredCsv);
    }
}

function applyFilters() {
    const sidebar = document.getElementById('sidebar');
    if (sidebar) sidebar.style.opacity = '0.6';

    setTimeout(() => {
        const allData = window.appState.allData;
        const total = allData.length;
        if (total === 0) {
            if (sidebar) sidebar.style.opacity = '1';
            return;
        }

        const filteredData = [];

        const activeTypes = activeFilters.types;
        const activeOwnerships = activeFilters.ownerships;
        const activeProfits = activeFilters.profits;
        const checkProfits = window.appState.profitMap && Object.keys(window.appState.profitMap).length > 0;
        const activeCountries = activeFilters.countries;
        const hasCountryFilter = activeCountries.size > 0;
        const activeDiscipline = activeFilters.discipline;
        const minWorks = activeFilters.minWorks;
        const maxWorks = activeFilters.maxWorks;
        const minHIndex = activeFilters.minHIndex;
        const minYear = activeFilters.minYear;
        const maxYear = activeFilters.maxYear;
        const hasYearFilter = minYear != null || maxYear != null;
        const lineageIds = activeFilters.lineageIds;
        const lineageSet = lineageIds ? new Set(lineageIds) : null;

        for (let i = 0; i < total; i++) {
            const inst = allData[i];

            if (!activeTypes.has(inst.t)) continue;
            if (!activeOwnerships.has(inst.o)) continue;
            if (checkProfits && !activeProfits.has(inst.p)) continue;
            if (hasCountryFilter && !activeCountries.has(inst.c)) continue;
            if (activeDiscipline && (!inst.f || !inst.f.includes(activeDiscipline))) continue;
            const w = inst.w || 0;
            if (w < minWorks || w > maxWorks) continue;
            if (minHIndex > 0 && (inst.h || 0) < minHIndex) continue;
            if (hasYearFilter) {
                const y = inst.y;
                if (!y) continue;
                if (minYear != null && y < minYear) continue;
                if (maxYear != null && y > maxYear) continue;
            }
            if (lineageSet && (!inst.l || !inst.l.some(id => lineageSet.has(id)))) continue;

            filteredData.push(inst);
        }

        if (window.setMapInstitutions) window.setMapInstitutions(filteredData);

        window.appState.currentFilteredData = filteredData;
        updateSummaryBar(filteredData.length, total);
        updateTable(filteredData);
        window.dispatchEvent(new CustomEvent('filtersApplied', { detail: filteredData }));

        if (sidebar) sidebar.style.opacity = '1';
    }, 50);
}

function updateTable(data) {
    const tbody = document.querySelector('#top-institutions-table tbody');
    if (!tbody) return;

    const subtitle = document.getElementById('top-inst-subtitle');
    const shownCount = Math.min(50, data.length);
    if (subtitle) {
        subtitle.textContent = data.length === 0
            ? 'No institutions match the active filters'
            : `Showing top ${shownCount} of ${data.length.toLocaleString()} filtered institutions`;
    }

    const content = document.getElementById('top-institutions-content');
    if (content && content.style.display === 'none') return;
    tbody.innerHTML = '';

    const sorted = [...data].sort((a, b) => {
        if (currentSort.column === 'n') {
            const nameA = a.n || '';
            const nameB = b.n || '';
            return currentSort.desc ? nameB.localeCompare(nameA) : nameA.localeCompare(nameB);
        }
        const valA = a[currentSort.column] || 0;
        const valB = b[currentSort.column] || 0;
        return currentSort.desc ? valB - valA : valA - valB;
    });

    const top50 = sorted.slice(0, 50);

    top50.forEach((inst, idx) => {
        const tr = document.createElement('tr');
        const color = window.getColorForType ? window.getColorForType(inst.t) : '#4363d8';
        tr.innerHTML = `
            <td>
                <div style="font-weight: 500; display: flex; align-items: baseline; gap: 5px;">
                    <span style="font-size: 0.7rem; color: var(--text-muted); min-width: 18px;">${idx + 1}.</span>
                    <span class="color-dot" style="background-color: ${color}; width: 8px; height: 8px; margin-right: 2px; flex-shrink: 0;"></span>
                    <span>${window.escapeHtml(inst.n)}</span>
                </div>
                <div style="font-size: 0.72rem; color: var(--text-muted); padding-left: 33px;">${window.escapeHtml(inst.c || '')}${inst.y ? ' • ' + inst.y : ''}</div>
            </td>
            <td style="font-variant-numeric: tabular-nums;">${(inst.w || 0).toLocaleString()}</td>
            <td style="font-variant-numeric: tabular-nums;">${(inst.cb || 0).toLocaleString()}</td>
            <td style="font-variant-numeric: tabular-nums;">${inst.h || 0}</td>
        `;
        tr.addEventListener('click', () => {
            if (window.flyToInstitution) window.flyToInstitution(inst.id);
            if (window.innerWidth <= 768) {
                const sidebar = document.getElementById('sidebar');
                if (sidebar) sidebar.classList.remove('open');
            }
        });
        tbody.appendChild(tr);
    });
}

function setupTableSorting() {
    const headers = document.querySelectorAll('#top-institutions-table th[data-sort]');
    headers.forEach(th => {
        th.addEventListener('click', () => {
            const column = th.dataset.sort;
            if (currentSort.column === column) {
                currentSort.desc = !currentSort.desc;
            } else {
                currentSort.column = column;
                currentSort.desc = column !== 'n';
            }
            document.querySelectorAll('#top-institutions-table th').forEach(h => h.classList.remove('active-sort', 'asc', 'desc'));
            th.classList.add('active-sort', currentSort.desc ? 'desc' : 'asc');
            updateTable(window.appState.currentFilteredData || []);
        });
    });
}
