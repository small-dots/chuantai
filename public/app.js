/* ── 穿台效果前端主程序 ────────────────────────────────────────────── */

const API_BASE = '';

// ── Three.js 星空背景 ────────────────────────────────────────────────
function initStarfield() {
  const canvas = document.getElementById('bg-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x02060f);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 1, 3000);
  camera.position.set(0, 0, 600);
  camera.lookAt(0, 0, 0);

  // 圆形软光晕纹理
  function makeStarTex(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(200,220,255,0.8)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }
  const starTex = makeStarTex(64);

  // 背景小星（大量，均匀分布）
  const BG = 4500;
  const bgPos = new Float32Array(BG * 3);
  const bgCol = new Float32Array(BG * 3);
  for (let i = 0; i < BG; i++) {
    bgPos[i * 3] = (Math.random() - 0.5) * 2800;
    bgPos[i * 3 + 1] = (Math.random() - 0.5) * 2800;
    bgPos[i * 3 + 2] = -Math.random() * 1800 - 50;
    const t = Math.random();
    if (t < 0.6) {
      bgCol[i * 3] = 0.78; bgCol[i * 3 + 1] = 0.88; bgCol[i * 3 + 2] = 1.0;
    } else if (t < 0.85) {
      bgCol[i * 3] = 1.0; bgCol[i * 3 + 1] = 1.0; bgCol[i * 3 + 2] = 0.92;
    } else {
      bgCol[i * 3] = 1.0; bgCol[i * 3 + 1] = 0.82; bgCol[i * 3 + 2] = 0.60;
    }
  }
  const bgGeo = new THREE.BufferGeometry();
  bgGeo.setAttribute('position', new THREE.BufferAttribute(bgPos, 3));
  bgGeo.setAttribute('color', new THREE.BufferAttribute(bgCol, 3));
  const bgMat = new THREE.PointsMaterial({
    size: 2.2, map: starTex, vertexColors: true,
    transparent: true, alphaTest: 0.01,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const bgStars = new THREE.Points(bgGeo, bgMat);
  scene.add(bgStars);

  // 前景亮星（少量，较大）
  const FG = 220;
  const fgPos = new Float32Array(FG * 3);
  const fgCol = new Float32Array(FG * 3);
  for (let i = 0; i < FG; i++) {
    fgPos[i * 3] = (Math.random() - 0.5) * 2000;
    fgPos[i * 3 + 1] = (Math.random() - 0.5) * 2000;
    fgPos[i * 3 + 2] = -Math.random() * 900 - 80;
    fgCol[i * 3] = 1.0; fgCol[i * 3 + 1] = 1.0; fgCol[i * 3 + 2] = 1.0;
  }
  const fgGeo = new THREE.BufferGeometry();
  fgGeo.setAttribute('position', new THREE.BufferAttribute(fgPos, 3));
  fgGeo.setAttribute('color', new THREE.BufferAttribute(fgCol, 3));
  const fgMat = new THREE.PointsMaterial({
    size: 5.5, map: starTex, vertexColors: true,
    transparent: true, alphaTest: 0.01,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const fgStars = new THREE.Points(fgGeo, fgMat);
  scene.add(fgStars);

  // 星云色块（3 个大型径向渐变平面）
  const nebulaDefs = [
    { r: 18, g: 38, b: 140, x: -350, y: 120, z: -900, sz: 1400 },
    { r: 65, g: 10, b: 100, x: 420, y: -100, z: -800, sz: 1100 },
    { r: 8, g: 55, b: 130, x: 80, y: 280, z: -850, sz: 1200 },
  ];
  nebulaDefs.forEach(n => {
    const nc = document.createElement('canvas');
    nc.width = nc.height = 512;
    const nCtx = nc.getContext('2d');
    const ng = nCtx.createRadialGradient(256, 256, 0, 256, 256, 256);
    ng.addColorStop(0, `rgba(${n.r},${n.g},${n.b},0.20)`);
    ng.addColorStop(0.45, `rgba(${n.r},${n.g},${n.b},0.07)`);
    ng.addColorStop(1, 'rgba(0,0,0,0)');
    nCtx.fillStyle = ng;
    nCtx.fillRect(0, 0, 512, 512);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(n.sz, n.sz),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(nc),
        transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    mesh.position.set(n.x, n.y, n.z);
    scene.add(mesh);
  });

  // 视差状态：跟随地图平移
  let offsetX = 0, offsetY = 0;
  let targetX = 0, targetY = 0;
  let prevLng = map.getCenter().lng;
  let prevLat = map.getCenter().lat;

  map.on('move', () => {
    const { lng, lat } = map.getCenter();
    const dlng = lng - prevLng;
    const dlat = lat - prevLat;
    prevLng = lng;
    prevLat = lat;
    // 根据当前缩放级别将经纬度差转为 Three.js 位移量
    const scale = Math.pow(2, map.getZoom()) * 0.055;
    targetX -= dlng * scale;
    targetY += dlat * scale;
  });

  // 动画循环
  let frame = 0;
  function animate() {
    requestAnimationFrame(animate);
    frame++;

    // 平滑插值到目标视差位置（带弹性延迟）
    offsetX += (targetX - offsetX) * 0.07;
    offsetY += (targetY - offsetY) * 0.07;

    // 缓慢自转
    bgStars.rotation.y = frame * 0.000035;
    bgStars.rotation.x = Math.sin(frame * 0.000055) * 0.018;
    fgStars.rotation.y = frame * 0.00006;

    // 多层视差：前景星移动幅度更大，视觉上更近
    bgStars.position.x = offsetX;
    bgStars.position.y = offsetY;
    fgStars.position.x = offsetX * 1.5;
    fgStars.position.y = offsetY * 1.5;

    renderer.render(scene, camera);
  }
  animate();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

// ── 地图初始化（无瓦片，透明背景，星空透过显示）────────────────────
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/globe.json', // style URL
  center: [116.4, 39.9],
  zoom: 6,
});

map.addControl(new maplibregl.NavigationControl(), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'nautical' }), 'bottom-right');

// ── 图标定义 ────────────────────────────────────────────────────────

function svgToImage(svgStr) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(new Blob([svgStr], { type: 'image/svg+xml' }));
  });
}

const VOR_SVG = (highlight) => `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <polygon points="16,4 28,11 28,21 16,28 4,21 4,11"
    fill="${highlight ? '#1a3870' : 'rgba(20,28,55,0.75)'}"
    stroke="${highlight ? '#5aafff' : '#6888b8'}"
    stroke-width="${highlight ? 2.5 : 1.5}"/>
  <circle cx="16" cy="16" r="3"
    fill="${highlight ? '#5aafff' : '#8aabcc'}"/>
  ${highlight ? '<circle cx="16" cy="16" r="7" fill="none" stroke="#5aafff" stroke-width="1" stroke-dasharray="2,2"/>' : ''}
</svg>`;

const NDB_SVG = (highlight) => `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <circle cx="16" cy="16" r="12"
    fill="${highlight ? '#2d1800' : 'rgba(35,20,5,0.75)'}"
    stroke="${highlight ? '#ffaa33' : '#997755'}"
    stroke-width="${highlight ? 2 : 1.5}"/>
  <circle cx="16" cy="16" r="7"
    fill="none"
    stroke="${highlight ? '#ffaa33' : '#775533'}"
    stroke-width="${highlight ? 1.5 : 1}"/>
  <circle cx="16" cy="16" r="3"
    fill="${highlight ? '#ffaa33' : '#aa8855'}"/>
</svg>`;

async function loadIcons() {
  const defs = [
    ['vor-icon', VOR_SVG(false)],
    ['vor-icon-exact', VOR_SVG(true)],
    ['ndb-icon', NDB_SVG(false)],
    ['ndb-icon-exact', NDB_SVG(true)],
  ];
  for (const [name, svg] of defs) {
    const img = await svgToImage(svg);
    if (!map.hasImage(name)) map.addImage(name, img);
  }
}

// ── 数据源 & 图层初始化 ──────────────────────────────────────────────

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

function initSourcesAndLayers() {
  const sources = {
    'segments': EMPTY_FC,
    'vor-navaids': EMPTY_FC,
    'ndb-navaids': EMPTY_FC,
    'navaid-leaders': EMPTY_FC,
  };
  for (const [id, data] of Object.entries(sources)) {
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data });
  }

  if (!map.getLayer('segment-line')) {
    map.addLayer({
      id: 'segment-line',
      type: 'line',
      source: 'segments',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': [
          'match', ['get', 'codeHighlow'],
          'H', '#4a9eff',
          'L', '#ffaa33',
          '#8899bb',
        ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 10, 2.2, 14, 3.5],
      },
    });
  }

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
        'text-color': '#a8c8f0',
        'text-halo-color': 'rgba(0,6,20,0.9)',
        'text-halo-width': 1.5,
      },
    });
  }

  if (!map.getLayer('navaid-overfly-pulse')) {
    map.addLayer({
      id: 'navaid-overfly-pulse',
      type: 'circle',
      source: 'vor-navaids',
      filter: ['==', ['get', 'overflowType'], 'exact'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 10, 10, 18, 14, 28],
        'circle-color': 'transparent',
        'circle-stroke-color': '#5aafff',
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': 0.5,
        'circle-pitch-alignment': 'map',
      },
    });
  }

  if (!map.getLayer('vor-symbol')) {
    map.addLayer({
      id: 'vor-symbol',
      type: 'symbol',
      source: 'vor-navaids',
      layout: {
        'icon-image': ['match', ['get', 'overflowType'], 'exact', 'vor-icon-exact', 'vor-icon'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 10, 0.8, 14, 1.2],
        'icon-allow-overlap': true,
        'icon-pitch-alignment': 'map',
        'icon-rotation-alignment': 'map',
      },
    });
  }

  if (!map.getLayer('ndb-symbol')) {
    map.addLayer({
      id: 'ndb-symbol',
      type: 'symbol',
      source: 'ndb-navaids',
      layout: {
        'icon-image': ['match', ['get', 'overflowType'], 'exact', 'ndb-icon-exact', 'ndb-icon'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 10, 0.8, 14, 1.2],
        'icon-allow-overlap': true,
        'icon-pitch-alignment': 'map',
        'icon-rotation-alignment': 'map',
      },
    });
  }

  if (!map.getLayer('navaid-nearby-leader')) {
    map.addLayer({
      id: 'navaid-nearby-leader',
      type: 'line',
      source: 'navaid-leaders',
      paint: {
        'line-color': '#E24B4A',
        'line-width': 1,
        'line-dasharray': [3, 3],
        'line-opacity': 0.8,
      },
    });
  }

  if (!map.getLayer('navaid-label-vor')) {
    map.addLayer({
      id: 'navaid-label-vor',
      type: 'symbol',
      source: 'vor-navaids',
      layout: {
        'text-field': [
          'format',
          ['get', 'codeId'], { 'font-scale': 1.0 },
          '\n', {},
          ['get', 'valFreq'], { 'font-scale': 0.85 },
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'text-anchor': 'left',
        'text-offset': [1.2, 0],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#6ab4ff',
        'text-halo-color': 'rgba(0,6,20,0.92)',
        'text-halo-width': 1.5,
      },
      minzoom: 7,
    });
  }

  if (!map.getLayer('navaid-label-ndb')) {
    map.addLayer({
      id: 'navaid-label-ndb',
      type: 'symbol',
      source: 'ndb-navaids',
      layout: {
        'text-field': [
          'format',
          ['get', 'codeId'], { 'font-scale': 1.0 },
          '\n', {},
          ['get', 'valFreq'], { 'font-scale': 0.85 },
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'text-anchor': 'left',
        'text-offset': [1.2, 0],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#ffa040',
        'text-halo-color': 'rgba(0,6,20,0.92)',
        'text-halo-width': 1.5,
      },
      minzoom: 7,
    });
  }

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
        'text-color': '#60a0ff',
        'text-halo-color': 'rgba(0,6,20,0.92)',
        'text-halo-width': 1,
      },
      minzoom: 9,
    });
  }
}

// ── 数据加载 ─────────────────────────────────────────────────────────

async function loadData(exactNM = 0.5, nearbyNM = 5.0) {
  setStatus('加载中…');
  try {
    const [segRes, overflyRes] = await Promise.all([
      fetch(`${API_BASE}/api/segments`).then(r => r.json()),
      fetch(`${API_BASE}/api/overfly?exactNM=${exactNM}&nearbyNM=${nearbyNM}`).then(r => r.json()),
    ]);

    if (segRes.error) throw new Error(segRes.error);
    if (overflyRes.error) throw new Error(overflyRes.error);

    const relations = overflyRes.relations;

    const vorMap = new Map();
    const ndbMap = new Map();
    for (const r of relations) {
      const m = r.navaidType === 'VOR' ? vorMap : ndbMap;
      const existing = m.get(r.navaidId);
      if (!existing || r.overflowType === 'exact') m.set(r.navaidId, r);
    }

    const toFeature = (r) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [r.navaidCoord.lng, r.navaidCoord.lat] },
      properties: {
        navaidId: r.navaidId, navaidType: r.navaidType,
        codeId: r.codeId, txtName: r.txtName, valFreq: r.valFreq,
        overflowType: r.overflowType, distanceNM: r.distanceNM,
        inboundTrack: r.inboundTrack, outboundTrack: r.outboundTrack,
      },
    });

    const vorFC = { type: 'FeatureCollection', features: [...vorMap.values()].map(toFeature) };
    const ndbFC = { type: 'FeatureCollection', features: [...ndbMap.values()].map(toFeature) };

    const leaderFeatures = relations
      .filter(r => r.overflowType === 'nearby')
      .map(r => ({
        type: 'Feature',
        geometry: {
          type: 'LineString', coordinates: [
            [r.navaidCoord.lng, r.navaidCoord.lat],
            [r.closestPoint.lng, r.closestPoint.lat],
          ]
        },
        properties: { distanceNM: r.distanceNM.toFixed(1) },
      }));

    map.getSource('segments').setData(segRes);
    map.getSource('vor-navaids').setData(vorFC);
    map.getSource('ndb-navaids').setData(ndbFC);
    map.getSource('navaid-leaders').setData({ type: 'FeatureCollection', features: leaderFeatures });

    if (segRes.features.length > 0) {
      const coords = segRes.features.flatMap(f => f.geometry.coordinates);
      const lngs = coords.map(c => c[0]);
      const lats = coords.map(c => c[1]);
      map.fitBounds(
        [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
        { padding: 60, maxZoom: 10, duration: 800 },
      );
    }

    const exact = relations.filter(r => r.overflowType === 'exact').length;
    const nearby = relations.filter(r => r.overflowType === 'nearby').length;
    setStatus(`航路段 ${segRes.features.length} 条 | 精确过台 ${exact} | 近台 ${nearby}`);
  } catch (err) {
    setStatus(`错误：${err.message}`);
    console.error(err);
  }
}

// ── 缩放可见性控制 ───────────────────────────────────────────────────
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

// ── 脉冲动画 ─────────────────────────────────────────────────────────
let pulseRadius = 14;
let pulseDir = 1;
let pulseRunning = true;

function animatePulse() {
  if (!pulseRunning) { requestAnimationFrame(animatePulse); return; }
  pulseRadius += pulseDir * 0.3;
  if (pulseRadius > 22) pulseDir = -1;
  if (pulseRadius < 14) pulseDir = 1;
  if (map.getLayer('navaid-overfly-pulse')) {
    map.setPaintProperty('navaid-overfly-pulse', 'circle-stroke-opacity',
      (pulseRadius - 14) / 8 * 0.6 + 0.2);
  }
  requestAnimationFrame(animatePulse);
}

// ── Popup 交互 ───────────────────────────────────────────────────────
function setupPopup() {
  map.on('click', ['vor-symbol', 'ndb-symbol'], (e) => {
    const props = e.features[0].properties;
    const coords = e.features[0].geometry.coordinates.slice();
    const freqUnit = props.navaidType === 'NDB' ? 'kHz' : 'MHz';
    const html = props.overflowType === 'exact'
      ? `<div style="font-family:monospace;font-size:13px;line-height:1.8;color:#c8deff;background:rgba(5,12,30,0.95);padding:8px;border-radius:6px;">
           <b style="color:#fff">${props.codeId}</b> &nbsp; <span style="color:#6888b8">${props.navaidType}</span><br/>
           ${props.txtName}<br/>
           <span style="color:#90b0e0">${props.valFreq} ${freqUnit}</span><br/>
           <hr style="margin:4px 0;border-color:rgba(80,130,255,0.25)"/>
           入台磁向：<b style="color:#5aafff">${props.inboundTrack}°</b><br/>
           出台磁向：<b style="color:#5aafff">${props.outboundTrack}°</b>
         </div>`
      : `<div style="font-family:monospace;font-size:13px;line-height:1.8;color:#c8deff;background:rgba(5,12,30,0.95);padding:8px;border-radius:6px;">
           <b style="color:#fff">${props.codeId}</b> &nbsp; <span style="color:#6888b8">${props.navaidType}</span><br/>
           ${props.txtName}<br/>
           <span style="color:#90b0e0">${props.valFreq} ${freqUnit}</span><br/>
           <hr style="margin:4px 0;border-color:rgba(80,130,255,0.25)"/>
           近台距离：<b style="color:#ffaa33">${props.distanceNM} NM</b>
         </div>`;

    new maplibregl.Popup({ offset: 14, className: 'dark-popup' })
      .setLngLat(coords)
      .setHTML(html)
      .addTo(map);
  });

  map.on('mouseenter', ['vor-symbol', 'ndb-symbol'], () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', ['vor-symbol', 'ndb-symbol'], () => { map.getCanvas().style.cursor = ''; });
}

// ── UI 控件 ──────────────────────────────────────────────────────────
function setupControls() {
  const exactSlider = document.getElementById('exactThreshold');
  const nearbySlider = document.getElementById('nearbyThreshold');
  const exactLabel = document.getElementById('exactVal');
  const nearbyLabel = document.getElementById('nearbyVal');

  exactSlider.addEventListener('input', () => { exactLabel.textContent = `${parseFloat(exactSlider.value).toFixed(1)} NM`; });
  nearbySlider.addEventListener('input', () => { nearbyLabel.textContent = `${parseFloat(nearbySlider.value).toFixed(1)} NM`; });

  document.getElementById('reloadBtn').addEventListener('click', () => {
    loadData(parseFloat(exactSlider.value), parseFloat(nearbySlider.value));
  });

  document.getElementById('showNearby').addEventListener('change', (e) => {
    if (map.getLayer('navaid-nearby-leader')) {
      map.setLayoutProperty('navaid-nearby-leader', 'visibility', e.target.checked ? 'visible' : 'none');
    }
  });

  document.getElementById('showPulse').addEventListener('change', (e) => {
    pulseRunning = e.target.checked;
    if (!e.target.checked && map.getLayer('navaid-overfly-pulse')) {
      map.setPaintProperty('navaid-overfly-pulse', 'circle-stroke-opacity', 0);
    }
  });
}

// ── 2D / 3D 切换（mercator ↔ globe 球体投影）────────────────────────
function setupToggle3D() {
  const btn = document.getElementById('toggle3d');
  let isGlobe = false;
  let savedView = null;

  btn.addEventListener('click', () => {
    isGlobe = !isGlobe;
    if (isGlobe) {
      savedView = {
        center: map.getCenter(),
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      };
      map.setProjection({
        type: 'globe', // Set projection to globe
      });
      map.easeTo({ zoom: 2.5, pitch: 0, bearing: 20, duration: 1100 });
      btn.textContent = '切换 2D';
      btn.classList.add('is3d');
    } else {
      map.setProjection({
        type: '', // Set projection to globe
      }); if (savedView) {
        map.easeTo({
          center: savedView.center,
          zoom: savedView.zoom,
          pitch: 0,
          bearing: 0,
          duration: 1000,
        });
      }
      btn.textContent = '切换 3D';
      btn.classList.remove('is3d');
    }
  });
}

function setStatus(msg) {
  document.getElementById('status').textContent = msg;
}

// ── 入口 ─────────────────────────────────────────────────────────────

// Three.js 星空立即启动（不依赖地图）
initStarfield();

map.on('load', async () => {
  await loadIcons();
  initSourcesAndLayers();
  setupPopup();
  setupControls();
  setupToggle3D();
  animatePulse();
  loadData();
});
