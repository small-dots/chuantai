require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const pool = new Pool({
  host: process.env.PG_HOST || 'localhost',
  port: parseInt(process.env.PG_PORT || '5432'),
  database: process.env.PG_DATABASE || 'postgres',
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || '',
});

// ── 工具函数：解析 jsondata ───────────────────────────────────────────
function parseJsondata(raw) {
  if (raw === null || raw === undefined) return {};
  if (typeof raw === 'object') return raw;          // pg 已自动解析

  // 宽容替换：把各类花式引号统一换成标准双引号
  const normalized = raw
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036\uFF02\u02BA\u275D\u275E]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035\uFF07\u0060]/g, "'");

  try {
    return JSON.parse(normalized);
  } catch (e) {
    // 从错误信息里提取报错位置，打印上下文
    const m = e.message.match(/position (\d+)/);
    const pos = m ? parseInt(m[1], 10) : -1;
    if (pos >= 0) {
      const start = Math.max(0, pos - 15);
      const end   = Math.min(normalized.length, pos + 15);
      const ctx   = [];
      for (let i = start; i < end; i++) {
        const mark = i === pos ? '>>>' : '';
        ctx.push(`${mark}[${i}]=${normalized.charCodeAt(i)}(${normalized[i]})`);
      }
      console.error('[parseJsondata] ERROR at pos', pos,
        '| total length:', normalized.length,
        '\n  context:', ctx.join(' '),
        '\n  raw snippet:', JSON.stringify(normalized.slice(start, end)));
    }
    return null;   // 跳过无效行，不中断整体请求
  }
}

// ── 工具函数：DMS → 十进制度 ──────────────────────────────────────────
function parseDMS(dmsStr) {
  if (!dmsStr) return null;
  const hemi = dmsStr[0];
  const isLat = hemi === 'N' || hemi === 'S';
  const digits = dmsStr.slice(1);

  let deg, min, secInt, secDec;
  if (isLat) {
    deg = parseInt(digits.slice(0, 2), 10);
    min = parseInt(digits.slice(2, 4), 10);
    secInt = parseInt(digits.slice(4, 6), 10);
    secDec = parseInt(digits.slice(6, 8), 10);
  } else {
    deg = parseInt(digits.slice(0, 3), 10);
    min = parseInt(digits.slice(3, 5), 10);
    secInt = parseInt(digits.slice(5, 7), 10);
    secDec = parseInt(digits.slice(7, 9), 10);
  }

  const seconds = secInt + secDec / 100;
  let decimal = deg + min / 60 + seconds / 3600;
  if (hemi === 'S' || hemi === 'W') decimal = -decimal;
  return decimal;
}

// ── 工具函数：点到线段最近距离（NM）及最近点 ──────────────────────────
function pointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  let closestX, closestY;
  if (lenSq === 0) {
    closestX = ax;
    closestY = ay;
  } else {
    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    closestX = ax + t * dx;
    closestY = ay + t * dy;
  }

  // 经纬度差 → NM（纬度方向 1° ≈ 60NM，经度方向 cos(lat)*60NM）
  const latMid = (py + closestY) / 2;
  const dLatNM = (py - closestY) * 60;
  const dLonNM = (px - closestX) * 60 * Math.cos((latMid * Math.PI) / 180);
  const distNM = Math.sqrt(dLatNM * dLatNM + dLonNM * dLonNM);

  return { distNM, closestX, closestY };
}

// ── API：获取穿台关联数据 ─────────────────────────────────────────────
app.get('/api/overfly', async (req, res) => {
  try {
    const EXACT_THRESHOLD = parseFloat(req.query.exactNM || '0.5');
    const NEARBY_THRESHOLD = parseFloat(req.query.nearbyNM || '5.0');

    // 读取三张表
    const [segRes, vorRes, ndbRes] = await Promise.all([
      pool.query('SELECT jsondata FROM segment'),
      pool.query("SELECT jsondata FROM vor WHERE jsondata LIKE '%codeInAirway%'"),
      pool.query("SELECT jsondata FROM ndb WHERE jsondata LIKE '%codeInAirway%'"),
    ]);

    // 解析 segment（跳过解析失败的行）
    const segments = segRes.rows.map(r => {
      const d = parseJsondata(r.jsondata);
      if (!d) return null;
      return {
        segmentId: d.segmentId,
        startX: parseFloat(d.startX),
        startY: parseFloat(d.startY),
        endX: parseFloat(d.endX),
        endY: parseFloat(d.endY),
        txtDesig: d.txtDesig,
        valMagTrack: parseFloat(d.valMagTrack),
        valReversMagTrack: parseFloat(d.valReversMagTrack),
        codeHighlow: d.codeHighlow,
        valLen: d.valLen,
      };
    }).filter(Boolean);

    // 解析 VOR + NDB（跳过解析失败的行）
    const parseNavaid = (rows, type) => rows.map(r => {
      const d = parseJsondata(r.jsondata);
      if (!d) return null;
      return {
        navaidId:      d.featureId,
        navaidType:    type,
        codeId:        d.codeId,
        txtName:       d.txtName,
        valFreq:       d.valFreq,
        codeInAirway:  d.codeInAirway,
        lng:           parseDMS(d.geoLong),
        lat:           parseDMS(d.geoLat),
      };
    }).filter(n => n && n.lng !== null && n.lat !== null && n.codeInAirway === 'Y');

    const navaids = [
      ...parseNavaid(vorRes.rows, 'VOR'),
      ...parseNavaid(ndbRes.rows, 'NDB'),
    ];

    // 穿台匹配
    const relations = [];
    for (const seg of segments) {
      for (const nav of navaids) {
        const { distNM, closestX, closestY } = pointToSegment(
          nav.lng, nav.lat,
          seg.startX, seg.startY,
          seg.endX, seg.endY,
        );

        if (distNM > NEARBY_THRESHOLD) continue;

        relations.push({
          segmentId: seg.segmentId,
          navaidId: nav.navaidId,
          navaidType: nav.navaidType,
          codeId: nav.codeId,
          txtName: nav.txtName,
          valFreq: nav.valFreq,
          navaidCoord: { lng: nav.lng, lat: nav.lat },
          closestPoint: { lng: closestX, lat: closestY },
          distanceNM: Math.round(distNM * 100) / 100,
          overflowType: distNM <= EXACT_THRESHOLD ? 'exact' : 'nearby',
          inboundTrack: seg.valMagTrack,
          outboundTrack: seg.valReversMagTrack,
        });
      }
    }

    res.json({ relations });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── API：获取原始航路段 GeoJSON ───────────────────────────────────────
app.get('/api/segments', async (req, res) => {
  try {
    const result = await pool.query('SELECT jsondata FROM segment');
    const features = result.rows.map(r => {
      const d = parseJsondata(r.jsondata);
      if (!d) return null;
      return {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [parseFloat(d.startX), parseFloat(d.startY)],
            [parseFloat(d.endX), parseFloat(d.endY)],
          ],
        },
        properties: {
          segmentId: d.segmentId,
          txtDesig: d.txtDesig,
          valMagTrack: d.valMagTrack,
          valReversMagTrack: d.valReversMagTrack,
          codeHighlow: d.codeHighlow,
          valLen: d.valLen,
        },
      };
    }).filter(Boolean);
    res.json({ type: 'FeatureCollection', features });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── 调试：查看原始 jsondata 字符串 ────────────────────────────────────
app.get('/api/debug/:table', async (req, res) => {
  const allowed = ['segment', 'vor', 'ndb'];
  const table = req.params.table;
  if (!allowed.includes(table)) return res.status(400).json({ error: 'unknown table' });
  try {
    const result = await pool.query(`SELECT jsondata FROM ${table} LIMIT 3`);
    res.json(result.rows.map(r => ({
      type: typeof r.jsondata,
      value: r.jsondata,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
