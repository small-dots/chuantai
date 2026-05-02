/* ── 穿台效果前端主程序 ────────────────────────────────────────────── */

const API_BASE = '';   // 同源，留空即可

// ── 地图初始化 ───────────────────────────────────────────────────────
const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
      'osm-tiles': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      { id: 'osm', type: 'raster', source: 'osm-tiles' },
    ],
  },
  center: [116.4, 39.9],
  zoom: 6,
});

map.addControl(new maplibregl.NavigationControl(), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'nautical' }), 'bottom-right');

// ── 图标定义（内联 SVG → canvas → addImage）────────────────────────

function svgToImage(svgStr, size = 32) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload  = () => resolve(img);
    img.onerror = reject;
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    img.src = URL.createObjectURL(blob);
  });
}

// VOR：六边形符号
const VOR_SVG = (highlight) => `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <polygon points="16,4 28,11 28,21 16,28 4,21 4,11"
    fill="${highlight ? '#D6EBFF' : '#fff'}"
    stroke="${highlight ? '#185FA5' : '#666'}"
    stroke-width="${highlight ? 2.5 : 1.5}"/>
  <circle cx="16" cy="16" r="3"
    fill="${highlight ? '#185FA5' : '#888'}"/>
  ${highlight ? '<circle cx="16" cy="16" r="7" fill="none" stroke="#378ADD" stroke-width="1" stroke-dasharray="2,2"/>' : ''}
</svg>`;

// NDB：同心圆符号
const NDB_SVG = (highlight) => `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <circle cx="16" cy="16" r="12"
    fill="${highlight ? '#FFF4E0' : '#fff'}"
    stroke="${highlight ? '#BA7517' : '#888'}"
    stroke-width="${highlight ? 2 : 1.5}"/>
  <circle cx="16" cy="16" r="7"
    fill="none"
    stroke="${highlight ? '#BA7517' : '#aaa'}"
    stroke-width="${highlight ? 1.5 : 1}"/>
  <circle cx="16" cy="16" r="3"
    fill="${highlight ? '#BA7517' : '#999'}"/>
</svg>`;

async function loadIcons() {
  const defs = [
    ['vor-icon',       VOR_SVG(false)],
    ['vor-icon-exact', VOR_SVG(true)],
    ['ndb-icon',       NDB_SVG(false)],
    ['ndb-icon-exact', NDB_SVG(true)],
  ];
  for (const [name, svg] of defs) {
    const img = await svgToImage(svg, 32);
    if (!map.hasImage(name)) map.addImage(name, img);
  }
}

// ── 数据源 & 图层初始化（空数据占位，之后 setData 更新）────────────

const EMPTY_FC  = { type: 'FeatureCollection', features: [] };

function initSourcesAndLayers() {
  // 数据源
  const sources = {
    'segments':       EMPTY_FC,
    'vor-navaids':    EMPTY_FC,
    'ndb-navaids':    EMPTY_FC,
    'navaid-leaders': EMPTY_FC,
  };
  for (const [id, data] of Object.entries(sources)) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: 'geojson', data });
    }
  }

  // 1. 航路线
  if (!map.getLayer('segment-line')) {
    map.addLayer({
      id: 'segment-line',
      type: 'line',
      source: 'segments',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': [
          'match', ['get', 'codeHighlow'],
          'H', '#185FA5',
          'L', '#BA7517',
          '#5F5E5A',
        ],
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          5, 1, 10, 2, 14, 3,
        ],
      },
    });
  }

  // 2. 航路代号标注
  if (!map.getLayer('segment-label')) {
    map.addLayer({
      id: 'segment-label',
      type: 'symbol',
      source: 'segments',
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['get', 'txtDesig'],
        'text-size': 11,
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-offset': [0, -0.8],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#333',
        'text-halo-color': '#fff',
        'text-halo-width': 1.5,
      },
    });
  }

  // 3. 穿台脉冲环（精确过台，circle）
  if (!map.getLayer('navaid-overfly-pulse')) {
    map.addLayer({
      id: 'navaid-overfly-pulse',
      type: 'circle',
      source: 'vor-navaids',
      filter: ['==', ['get', 'overflowType'], 'exact'],
      paint: {
        'circle-radius': [
          'interpolate', ['linear'], ['zoom'],
          6, 10, 10, 18, 14, 28,
        ],
        'circle-color': 'transparent',
        'circle-stroke-color': '#378ADD',
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': 0.5,
        'circle-pitch-alignment': 'map',
      },
    });
  }

  // 4. VOR 符号
  if (!map.getLayer('vor-symbol')) {
    map.addLayer({
      id: 'vor-symbol',
      type: 'symbol',
      source: 'vor-navaids',
      layout: {
        'icon-image': [
          'match', ['get', 'overflowType'],
          'exact', 'vor-icon-exact',
          'vor-icon',
        ],
        'icon-size': [
          'interpolate', ['linear'], ['zoom'],
          6, 0.5, 10, 0.8, 14, 1.2,
        ],
        'icon-allow-overlap': true,
        'icon-pitch-alignment': 'map',
        'icon-rotation-alignment': 'map',
      },
    });
  }

  // 5. NDB 符号
  if (!map.getLayer('ndb-symbol')) {
    map.addLayer({
      id: 'ndb-symbol',
      type: 'symbol',
      source: 'ndb-navaids',
      layout: {
        'icon-image': [
          'match', ['get', 'overflowType'],
          'exact', 'ndb-icon-exact',
          'ndb-icon',
        ],
        'icon-size': [
          'interpolate', ['linear'], ['zoom'],
          6, 0.5, 10, 0.8, 14, 1.2,
        ],
        'icon-allow-overlap': true,
        'icon-pitch-alignment': 'map',
        'icon-rotation-alignment': 'map',
      },
    });
  }

  // 6. 近台引导虚线
  if (!map.getLayer('navaid-nearby-leader')) {
    map.addLayer({
      id: 'navaid-nearby-leader',
      type: 'line',
      source: 'navaid-leaders',
      paint: {
        'line-color': '#E24B4A',
        'line-width': 1,
        'line-dasharray': [3, 3],
        'line-opacity': 0.7,
      },
    });
  }

  // 7. 台站标注（VOR）
  if (!map.getLayer('navaid-label-vor')) {
    map.addLayer({
      id: 'navaid-label-vor',
      type: 'symbol',
      source: 'vor-navaids',
      layout: {
        'text-field': [
          'format',
          ['get', 'codeId'],  { 'font-scale': 1.0 },
          '\n',               {},
          ['get', 'valFreq'], { 'font-scale': 0.85 },
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'text-anchor': 'left',
        'text-offset': [1.2, 0],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#0C447C',
        'text-halo-color': '#fff',
        'text-halo-width': 1.5,
      },
      minzoom: 7,
    });
  }

  // 7b. 台站标注（NDB）
  if (!map.getLayer('navaid-label-ndb')) {
    map.addLayer({
      id: 'navaid-label-ndb',
      type: 'symbol',
      source: 'ndb-navaids',
      layout: {
        'text-field': [
          'format',
          ['get', 'codeId'],  { 'font-scale': 1.0 },
          '\n',               {},
          ['get', 'valFreq'], { 'font-scale': 0.85 },
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'text-anchor': 'left',
        'text-offset': [1.2, 0],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#7B4500',
        'text-halo-color': '#fff',
        'text-halo-width': 1.5,
      },
      minzoom: 7,
    });
  }

  // 8. 精确过台磁向标注
  if (!map.getLayer('navaid-track-label')) {
    map.addLayer({
      id: 'navaid-track-label',
      type: 'symbol',
      source: 'vor-navaids',
      filter: ['==', ['get', 'overflowType'], 'exact'],
      layout: {
        'text-field': [
          'format',
          '↓', { 'font-scale': 0.8 },
          ['concat', ['to-string', ['get', 'inboundTrack']], '°'], {},
          '  ↑', { 'font-scale': 0.8 },
          ['concat', ['to-string', ['get', 'outboundTrack']], '°'], {},
        ],
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-size': 10,
        'text-anchor': 'top',
        'text-offset': [0, 1.5],
      },
      paint: {
        'text-color': '#185FA5',
        'text-halo-color': '#fff',
        'text-halo-width': 1,
      },
      minzoom: 9,
    });
  }
}

// ── 数据加载 & 更新 ──────────────────────────────────────────────────

async function loadData(exactNM = 0.5, nearbyNM = 5.0) {
  setStatus('加载中…');
  try {
    const [segRes, overflyRes] = await Promise.all([
      fetch(`${API_BASE}/api/segments`).then(r => r.json()),
      fetch(`${API_BASE}/api/overfly?exactNM=${exactNM}&nearbyNM=${nearbyNM}`).then(r => r.json()),
    ]);

    if (segRes.error)     throw new Error(segRes.error);
    if (overflyRes.error) throw new Error(overflyRes.error);

    const relations = overflyRes.relations;

    // 构建 vor-navaids GeoJSON（去重：同一台站取 exact 优先）
    const vorMap = new Map();
    const ndbMap = new Map();
    for (const r of relations) {
      const m = r.navaidType === 'VOR' ? vorMap : ndbMap;
      const existing = m.get(r.navaidId);
      if (!existing || r.overflowType === 'exact') {
        m.set(r.navaidId, r);
      }
    }

    const toFeature = (r) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [r.navaidCoord.lng, r.navaidCoord.lat] },
      properties: {
        navaidId:      r.navaidId,
        navaidType:    r.navaidType,
        codeId:        r.codeId,
        txtName:       r.txtName,
        valFreq:       r.valFreq,
        overflowType:  r.overflowType,
        distanceNM:    r.distanceNM,
        inboundTrack:  r.inboundTrack,
        outboundTrack: r.outboundTrack,
      },
    });

    const vorFC = { type: 'FeatureCollection', features: [...vorMap.values()].map(toFeature) };
    const ndbFC = { type: 'FeatureCollection', features: [...ndbMap.values()].map(toFeature) };

    // 近台引导线
    const leaderFeatures = relations
      .filter(r => r.overflowType === 'nearby')
      .map(r => ({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [r.navaidCoord.lng,  r.navaidCoord.lat],
            [r.closestPoint.lng, r.closestPoint.lat],
          ],
        },
        properties: { distanceNM: r.distanceNM.toFixed(1) },
      }));

    // 更新数据源
    map.getSource('segments').setData(segRes);
    map.getSource('vor-navaids').setData(vorFC);
    map.getSource('ndb-navaids').setData(ndbFC);
    map.getSource('navaid-leaders').setData({ type: 'FeatureCollection', features: leaderFeatures });

    // 自动缩放到数据范围
    if (segRes.features.length > 0) {
      const coords = segRes.features.flatMap(f => f.geometry.coordinates);
      const lngs = coords.map(c => c[0]);
      const lats = coords.map(c => c[1]);
      map.fitBounds(
        [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
        { padding: 60, maxZoom: 10, duration: 800 },
      );
    }

    const exact  = relations.filter(r => r.overflowType === 'exact').length;
    const nearby = relations.filter(r => r.overflowType === 'nearby').length;
    setStatus(`航路段 ${segRes.features.length} 条 | 精确过台 ${exact} | 近台 ${nearby}`);
  } catch (err) {
    setStatus(`错误：${err.message}`);
    console.error(err);
  }
}

// ── 缩放级别可见性控制 ───────────────────────────────────────────────
map.on('zoom', () => {
  if (!map.getLayer('vor-symbol')) return;
  const zoom = map.getZoom();
  if (zoom < 7) {
    map.setFilter('vor-symbol', ['==', ['get', 'overflowType'], 'exact']);
    map.setFilter('ndb-symbol', ['==', ['get', 'overflowType'], 'exact']);
    map.setLayoutProperty('navaid-nearby-leader', 'visibility', 'none');
  } else {
    map.setFilter('vor-symbol', null);
    map.setFilter('ndb-symbol', null);
    const showNearby = document.getElementById('showNearby').checked;
    map.setLayoutProperty('navaid-nearby-leader', 'visibility', showNearby ? 'visible' : 'none');
  }
});

// ── 脉冲动画（帧驱动）───────────────────────────────────────────────
let pulseRadius = 14;
let pulseDir    = 1;
let pulseRunning = true;

function animatePulse() {
  if (!pulseRunning) { requestAnimationFrame(animatePulse); return; }
  pulseRadius += pulseDir * 0.3;
  if (pulseRadius > 22) pulseDir = -1;
  if (pulseRadius < 14) pulseDir =  1;

  if (map.getLayer('navaid-overfly-pulse')) {
    map.setPaintProperty(
      'navaid-overfly-pulse',
      'circle-stroke-opacity',
      (pulseRadius - 14) / 8 * 0.6 + 0.2,
    );
  }
  requestAnimationFrame(animatePulse);
}

// ── Popup 交互 ───────────────────────────────────────────────────────
function setupPopup() {
  map.on('click', ['vor-symbol', 'ndb-symbol'], (e) => {
    const props  = e.features[0].properties;
    const coords = e.features[0].geometry.coordinates.slice();

    const freqUnit = props.navaidType === 'NDB' ? 'kHz' : 'MHz';
    const html = props.overflowType === 'exact'
      ? `<div style="font-family:monospace;font-size:13px;line-height:1.8">
           <b>${props.codeId}</b> &nbsp; <span style="color:#666">${props.navaidType}</span><br/>
           ${props.txtName}<br/>
           ${props.valFreq} ${freqUnit}<br/>
           <hr style="margin:4px 0;border-color:#eee"/>
           入台磁向：<b>${props.inboundTrack}°</b><br/>
           出台磁向：<b>${props.outboundTrack}°</b>
         </div>`
      : `<div style="font-family:monospace;font-size:13px;line-height:1.8">
           <b>${props.codeId}</b> &nbsp; <span style="color:#666">${props.navaidType}</span><br/>
           ${props.txtName}<br/>
           ${props.valFreq} ${freqUnit}<br/>
           <hr style="margin:4px 0;border-color:#eee"/>
           近台距离：<b>${props.distanceNM} NM</b>
         </div>`;

    new maplibregl.Popup({ offset: 14 })
      .setLngLat(coords)
      .setHTML(html)
      .addTo(map);
  });

  map.on('mouseenter', ['vor-symbol', 'ndb-symbol'], () => {
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', ['vor-symbol', 'ndb-symbol'], () => {
    map.getCanvas().style.cursor = '';
  });
}

// ── UI 控件事件 ──────────────────────────────────────────────────────
function setupControls() {
  const exactSlider  = document.getElementById('exactThreshold');
  const nearbySlider = document.getElementById('nearbyThreshold');
  const exactLabel   = document.getElementById('exactVal');
  const nearbyLabel  = document.getElementById('nearbyVal');

  exactSlider.addEventListener('input', () => {
    exactLabel.textContent = `${parseFloat(exactSlider.value).toFixed(1)} NM`;
  });
  nearbySlider.addEventListener('input', () => {
    nearbyLabel.textContent = `${parseFloat(nearbySlider.value).toFixed(1)} NM`;
  });

  document.getElementById('reloadBtn').addEventListener('click', () => {
    loadData(parseFloat(exactSlider.value), parseFloat(nearbySlider.value));
  });

  document.getElementById('showNearby').addEventListener('change', (e) => {
    if (map.getLayer('navaid-nearby-leader')) {
      map.setLayoutProperty(
        'navaid-nearby-leader',
        'visibility',
        e.target.checked ? 'visible' : 'none',
      );
    }
  });

  document.getElementById('showPulse').addEventListener('change', (e) => {
    pulseRunning = e.target.checked;
    if (!e.target.checked && map.getLayer('navaid-overfly-pulse')) {
      map.setPaintProperty('navaid-overfly-pulse', 'circle-stroke-opacity', 0);
    }
  });
}

function setStatus(msg) {
  document.getElementById('status').textContent = msg;
}

// ── 入口 ─────────────────────────────────────────────────────────────
map.on('load', async () => {
  await loadIcons();
  initSourcesAndLayers();
  setupPopup();
  setupControls();
  animatePulse();
  loadData();
});
