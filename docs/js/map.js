// Global State
window.appState = {
    map: null,
    clusterGroup: null, // L.layerGroup holding what is drawn for the current view
    clusterIndex: null, // Supercluster index of the currently filtered institutions
    allData: [],
    dataById: {}, // Quick lookup for detail panel and search
    typeMap: {},
    ownMap: {},
    profitMap: {},
    extrasLoaded: false,
    colors: {
        'University': '#4363d8',
        'Research Institute': '#3cb44b',
        'Company': '#f58231',
        'Hospital': '#e6194b',
        'Government Agency': '#911eb4',
        'Association': '#f032e6',
        'Funder': '#eab308',
        'Other': '#008080'
    },
    colorPalette: [
        '#4363d8', '#3cb44b', '#f58231', '#e6194b', '#911eb4', '#008080',
        '#46f0f0', '#f032e6', '#bcf60c', '#fabebe', '#e6beff', '#9a6324'
    ],
    compareList: [] // Stores IDs of institutions to compare
};

const CORE_DATA_VERSION = '4.1';
const EXTRA_DATA_VERSION = '4.0';

// Clustering: same radius as before, single markers from zoom 14
const CLUSTER_OPTIONS = { radius: 50, extent: 256, maxZoom: 13, minPoints: 2 };

// Initialize Map
function initMap() {
    window.appState.map = L.map('map', {
        zoomControl: false,
        maxBounds: [
            [-90, -180],
            [90, 180]
        ],
        maxBoundsViscosity: 1.0,
        minZoom: 2
    }).setView([20, 0], 2);

    L.control.zoom({
        position: 'topright'
    }).addTo(window.appState.map);

    const tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

    window.appState.tileLayer = L.tileLayer(tileUrl, {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxNativeZoom: 19,
        maxZoom: 20,
        noWrap: true
    }).addTo(window.appState.map);

    window.updateMapTheme = function() {
        // Dark mode styling for OpenStreetMap tiles is handled via CSS (.leaflet-tile-pane)
    };

    window.appState.clusterGroup = L.layerGroup();
    window.appState.clusterGroup.on('add', renderClusters);
    window.appState.map.addLayer(window.appState.clusterGroup);
    window.appState.map.on('moveend', renderClusters);
}

// Generate color for type
function getColorForType(type) {
    if (!window.appState.colors[type]) {
        const index = Object.keys(window.appState.colors).length;
        window.appState.colors[type] = window.appState.colorPalette[index % window.appState.colorPalette.length];
    }
    return window.appState.colors[type];
}
window.getColorForType = getColorForType;

// One SVG pin icon per color, shared by all markers
const iconCache = {};
function createMarkerIcon(color) {
    if (iconCache[color]) return iconCache[color];
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}" width="24px" height="24px">
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" stroke="#fff" stroke-width="1"/>
        </svg>`;

    iconCache[color] = L.divIcon({
        className: 'custom-div-icon',
        html: svg,
        iconSize: [24, 24],
        iconAnchor: [12, 24]
    });
    return iconCache[color];
}

function createClusterIcon(count) {
    const size = count < 10 ? 'small' : count < 100 ? 'medium' : 'large';
    return L.divIcon({
        html: `<div><span>${count}</span></div>`,
        className: `marker-cluster marker-cluster-${size}`,
        iconSize: L.point(40, 40)
    });
}

// Draw clusters and single markers for the visible part of the map
function renderClusters() {
    const state = window.appState;
    const map = state.map;
    const layer = state.clusterGroup;
    if (!map || !layer || !state.clusterIndex || !map.hasLayer(layer)) return;

    const b = map.getBounds().pad(0.25);
    const bbox = [
        Math.max(-180, b.getWest()),
        Math.max(-85, b.getSouth()),
        Math.min(180, b.getEast()),
        Math.min(85, b.getNorth())
    ];
    const zoom = Math.round(map.getZoom());
    const items = state.clusterIndex.getClusters(bbox, zoom);

    layer.clearLayers();
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const [lng, lat] = item.geometry.coordinates;

        if (item.properties && item.properties.cluster) {
            const clusterId = item.properties.cluster_id;
            const marker = L.marker([lat, lng], { icon: createClusterIcon(item.properties.point_count) });
            marker.on('click', () => {
                const target = Math.min(state.clusterIndex.getClusterExpansionZoom(clusterId), 14);
                map.setView([lat, lng], target);
            });
            layer.addLayer(marker);
        } else {
            const inst = item.inst;
            const marker = L.marker([lat, lng], { icon: createMarkerIcon(getColorForType(inst.t)) });
            marker.on('click', () => {
                if (window.showDetail) window.showDetail(inst.id);
            });
            layer.addLayer(marker);
        }
    }
}

// Rebuild the cluster index for a filtered list of institutions
window.setMapInstitutions = function(list) {
    const points = [];
    for (let i = 0; i < list.length; i++) {
        if (list[i]._pt) points.push(list[i]._pt);
    }
    window.appState.clusterIndex = new Supercluster(CLUSTER_OPTIONS).load(points);
    renderClusters();
    hideLoading();
};

// Loading overlay
function setLoading(text) {
    const el = document.getElementById('map-loading');
    const txt = document.getElementById('map-loading-text');
    if (el) el.classList.remove('hidden');
    if (txt) txt.textContent = text;
}

function hideLoading() {
    const el = document.getElementById('map-loading');
    if (el) el.classList.add('hidden');
}

function showLoadError() {
    const el = document.getElementById('map-loading');
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('error');
    el.innerHTML = `
        <div class="map-loading-text">Could not load the map data. Check your connection and try again.</div>
        <button type="button" class="detail-btn" onclick="location.reload()">Reload</button>
    `;
}

// Let the loading text paint; the timeout covers background tabs, where frames pause
function nextFrame() {
    return new Promise(resolve => {
        requestAnimationFrame(() => setTimeout(resolve, 0));
        setTimeout(resolve, 100);
    });
}

// Fetch JSON and report the bytes received
async function fetchJson(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    if (!onProgress || !res.body || !res.body.getReader || typeof TextDecoder === 'undefined') {
        return res.json();
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        onProgress(received);
    }
    const bytes = new Uint8Array(received);
    let pos = 0;
    for (const c of chunks) {
        bytes.set(c, pos);
        pos += c.length;
    }
    return JSON.parse(new TextDecoder('utf-8').decode(bytes));
}

// Build one object per institution from the columnar file
function buildInstitutions(core) {
    const C = core.cols;
    const total = core.count;
    const typeMap = core.types;
    const ownMap = core.ownerships;
    const profitMap = core.profits || {};
    const countryMap = core.countries;
    const fields = core.fields || [];

    const data = new Array(total);
    const dataById = {};
    const lineageCounts = {};
    const seenCoords = new Map(); // Track overlaps for jittering

    for (let i = 0; i < total; i++) {
        const inst = {
            id: C.id[i],
            n: C.n[i],
            t: typeMap[C.t[i]] || 'Unknown',
            o: ownMap[C.o[i]] || 'Unknown',
            p: C.p[i] != null ? (profitMap[C.p[i]] || 'Unknown') : 'Unknown',
            c: countryMap[C.c[i]] || 'Unknown',
            lat: C.lat[i],
            lng: C.lng[i],
            w: C.w[i],
            cb: C.cb[i],
            h: C.h[i]
        };
        if (C.y[i]) inst.y = C.y[i];
        if (C.f[i]) inst.f = C.f[i].map(k => fields[k]);
        if (C.l[i]) {
            inst.l = C.l[i];
            for (let j = 0; j < inst.l.length; j++) {
                lineageCounts[inst.l[j]] = (lineageCounts[inst.l[j]] || 0) + 1;
            }
        }

        if (inst.lat && inst.lng) {
            const coordKey = `${inst.lat},${inst.lng}`;
            const count = seenCoords.get(coordKey) || 0;
            seenCoords.set(coordKey, count + 1);

            let displayLat = inst.lat;
            let displayLng = inst.lng;
            if (count > 0) {
                // Tiny circular offset so overlapping markers stay selectable
                const angle = count * (Math.PI * 2 / 8);
                const radius = 0.0001 * Math.sqrt(count);
                displayLat += Math.cos(angle) * radius;
                displayLng += Math.sin(angle) * radius;
            }
            inst._pt = { geometry: { coordinates: [displayLng, displayLat] }, inst };
        }

        data[i] = inst;
        dataById[inst.id] = inst;
    }

    return { data, dataById, lineageCounts, fields };
}

// Load Data
async function loadData() {
    try {
        setLoading('Loading map data…');
        const core = await fetchJson(`data/core.json?v=${CORE_DATA_VERSION}`, (bytes) => {
            setLoading(`Loading map data… ${(bytes / 1e6).toFixed(1)} MB`);
        });

        setLoading('Preparing the map…');
        await nextFrame();

        const { data, dataById, lineageCounts, fields } = buildInstitutions(core);
        const state = window.appState;
        state.allData = data;
        state.dataById = dataById;
        state.lineageCounts = lineageCounts;
        state.typeMap = core.types;
        state.ownMap = core.ownerships;
        state.profitMap = core.profits || {};
        state.countryMap = core.countries;

        // Filters build their UI and apply once, which fills the map
        window.dispatchEvent(new CustomEvent('dataLoaded', {
            detail: {
                types: Array.from(new Set(Object.values(core.types))),
                countries: Array.from(new Set(Object.values(core.countries))),
                ownerships: Array.from(new Set(Object.values(core.ownerships))),
                profits: Array.from(new Set(Object.values(core.profits || {}))),
                fields: fields
            }
        }));

        handleInitialDeepLink();
        loadExtras();
    } catch (error) {
        console.error('Error loading map data:', error);
        showLoadError();
    }
}

// Alternative names and links, not needed to draw the map
async function loadExtras() {
    const state = window.appState;
    try {
        const extra = await fetchJson(`data/extra.json?v=${EXTRA_DATA_VERSION}`);
        if (extra.count !== state.allData.length) throw new Error('extra.json does not match core.json');
        const E = extra.cols;
        for (let i = 0; i < state.allData.length; i++) {
            const inst = state.allData[i];
            if (E.a[i]) inst.a = E.a[i];
            if (E.u[i]) inst.u = E.u[i];
            if (E.wiki[i]) inst.wiki = E.wiki[i];
        }
        state.extrasLoaded = true;
    } catch (error) {
        console.error('Error loading extra data:', error);
        state.extrasLoaded = 'failed';
    }
    window.dispatchEvent(new CustomEvent('extrasLoaded'));
}

// Handle URL deep-linking (?view=..., ?inst=..., ?compare=id1,id2,...)
function handleInitialDeepLink() {
    try {
        const params = new URLSearchParams(window.location.search);
        const viewParam = params.get('view');
        const instParam = (params.get('inst') || params.get('ror') || '').trim().replace(/^https?:\/\/ror\.org\//i, '');
        const compareParam = params.get('compare');

        if (viewParam && ['map', 'dashboard', 'network', 'temporal'].includes(viewParam)) {
            if (window.switchToView) window.switchToView(viewParam);
        }

        if (compareParam) {
            const ids = compareParam
                .split(',')
                .map(s => s.trim().replace(/^https?:\/\/ror\.org\//i, ''))
                .filter(id => window.appState.dataById[id])
                .slice(0, 4);
            if (ids.length > 0) {
                window.appState.compareList = ids;
                window.dispatchEvent(new CustomEvent('compareListUpdated'));
                if (window.openComparisonModal) window.openComparisonModal();
            }
        }

        if (instParam && window.appState.dataById[instParam]) {
            if (viewParam === 'network' && window.showNetwork) {
                window.showNetwork(instParam);
                if (window.showDetail) window.showDetail(instParam);
            } else {
                setTimeout(() => window.flyToInstitution(instParam), 120);
            }
        }
    } catch (err) {
        console.warn('Could not parse URL parameters:', err);
    }
}

// Fly to specific institution
window.flyToInstitution = function(ror_id) {
    const inst = window.appState.dataById[ror_id];
    if (!inst) return;
    const mapView = document.getElementById('map-view');
    if (mapView && !mapView.classList.contains('active') && window.switchToView) {
        window.switchToView('map');
    }
    if (inst._pt) {
        const map = window.appState.map;
        map.invalidateSize();
        const [lng, lat] = inst._pt.geometry.coordinates;
        let target = L.latLng(lat, lng);
        // On phones the detail sheet covers the lower part: keep the institution above it
        if (window.matchMedia('(max-width: 768px)').matches) {
            const shift = map.getSize().y * 0.3;
            target = map.unproject(map.project(target, 15).add([0, shift]), 15);
        }
        map.flyTo(target, 15, { duration: 1.5 });
    }
    if (window.showDetail) window.showDetail(ror_id);
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    initMap();
    loadData();
});
