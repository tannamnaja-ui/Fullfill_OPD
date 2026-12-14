'use strict';
/**
 * ตัวกรองสิทธิ (pttype) กลาง ใช้ได้ทุกเมนู
 * หา pttype ของแต่ละแถวจาก vn → ovst.pttype (ไม่พบใน ovst ลอง an → ipt.pttype)
 * คืน { rows ที่กรองแล้ว, pttypes = ตัวเลือกสิทธิ + จำนวนแถว (นับจากแถวก่อนกรองสิทธิ) }
 * SQL ใช้ได้ทั้ง PostgreSQL และ MySQL
 */
const db = require('./db');

const NONE = '__none__';
const CHUNK = 800;

async function lookup(cfg, table, keyCol, keys, out) {
  for (let i = 0; i < keys.length; i += CHUNK) {
    const part = keys.slice(i, i + CHUNK);
    const rows = await db.query(cfg,
      'SELECT x.' + keyCol + ' AS k, x.pttype AS pttype, pt.name AS pname FROM ' + table + ' x' +
      ' LEFT JOIN pttype pt ON pt.pttype = x.pttype WHERE x.' + keyCol + ' IN (' + part.map(() => '?').join(',') + ')', part);
    rows.forEach((r) => { out[String(r.k)] = { pttype: String(r.pttype == null ? '' : r.pttype).trim(), name: r.pname || '' }; });
  }
}

/** map key(vn/an) → { pttype, name } */
async function ptMap(cfg, rows) {
  const keys = new Set();
  rows.forEach((r) => {
    if (r.vn) keys.add(String(r.vn));
    if (r.an) keys.add(String(r.an));
  });
  const all = Array.from(keys);
  const map = {};
  if (!all.length) return map;
  await lookup(cfg, 'ovst', 'vn', all, map);
  const rest = all.filter((k) => !map[k]);
  if (rest.length) await lookup(cfg, 'ipt', 'an', rest, map);
  return map;
}

function rowPt(map, r) {
  const m = (r.vn && map[String(r.vn)]) || (r.an && map[String(r.an)]);
  return m && m.pttype ? m : null;
}

/** กรองแถวตามสิทธิ + สร้างตัวเลือกสิทธิ (group by pttype) */
async function apply(cfg, rows, pttype) {
  const sel = String(pttype || '');
  const map = await ptMap(cfg, rows);
  const opts = {};
  const out = [];
  rows.forEach((r) => {
    const m = rowPt(map, r);
    const k = m ? m.pttype : NONE;
    if (!opts[k]) opts[k] = { pttype: k, name: k === NONE ? '(ไม่ระบุสิทธิ)' : (m.name || ('สิทธิ ' + k)), count: 0 };
    opts[k].count++;
    if (!sel || sel === k) out.push(r);
  });
  const pttypes = Object.values(opts).sort((a, b) => b.count - a.count || a.pttype.localeCompare(b.pttype));
  return { rows: out, pttype: sel, pttypes };
}

module.exports = { apply, NONE };
