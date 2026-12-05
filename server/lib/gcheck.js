'use strict';
/**
 * ตัวกลางสำหรับหน้า "ตรวจสอบ + ลงข้อมูลในช่อง" แบบทั่วไป (ER / คลินิกโรคเรื้อรัง / Refer)
 *
 * แต่ละโมดูลประกาศ FIELDS:
 *   { key, label, group, type, w, lookup?, req?(row)->bool, save?, hint? }
 *   type : 'select' | 'int' | 'num' | 'text' | 'datetime' | 'date' | 'ro' | 'action'
 *   req  : ช่องนี้ "ต้องลง" สำหรับแถวนี้หรือไม่ (ค่าว่าง + ต้องลง = สีแดง)
 *   save : { table, col, keyCol, ctxKey, upsert? }  upsert = ไม่มีแถว → INSERT (keyCol, col)
 */
const db = require('./db');

const blank = (v) => v === null || v === undefined || String(v).trim() === '';

/** วันเวลา → 'YYYY-MM-DDTHH:MM' (สำหรับ input datetime-local) */
function dt(v) {
  if (blank(v)) return '';
  const d = v instanceof Date ? v : new Date(String(v).replace(' ', 'T'));
  if (isNaN(d)) return String(v).slice(0, 16).replace(' ', 'T');
  const p = (x) => ('0' + x).slice(-2);
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** คำนวณช่องที่ขาด + เปอร์เซ็นต์ ของแถว */
function evaluate(row, fields) {
  const req = fields.filter((f) => f.req && f.req(row));
  const missing = req.filter((f) => (f.blank ? f.blank(row) : blank(row[f.key]))).map((f) => f.key);
  row._req = req.map((f) => f.key);
  row._missing = missing;
  row._percent = req.length ? Math.round(((req.length - missing.length) / req.length) * 100) : 100;
  row._complete = missing.length === 0;
  return row;
}

function summarize(rows, fields) {
  const miss = {};
  fields.forEach((f) => { miss[f.key] = 0; });
  let complete = 0, pctSum = 0;
  rows.forEach((r) => { if (r._complete) complete++; pctSum += r._percent; r._missing.forEach((k) => { miss[k]++; }); });
  return {
    total: rows.length, complete, incomplete: rows.length - complete,
    percent: rows.length ? Math.round(pctSum / rows.length) : 0,
    fields: fields.filter((f) => f.req).map((f) => ({ key: f.key, label: f.label, missing: miss[f.key] }))
      .filter((x) => x.missing > 0).sort((a, b) => b.missing - a.missing)
  };
}

/** META ที่ส่งให้หน้าเว็บ (ตัดฟังก์ชันออก) */
function meta(fields) {
  return fields.map((f) => ({
    key: f.key, label: f.label, group: f.group || '', type: f.type, w: f.w || 110,
    lookup: f.lookup || '', hint: f.hint || '', editable: !!f.save || !!f.opd || f.type === 'action', action: f.action || ''
  }));
}

/** แปลงค่าที่กรอกตามชนิดช่อง */
function coerce(f, value) {
  const raw = value === undefined || value === null ? '' : String(value).trim();
  if (raw === '') { const e = new Error('กรุณากรอกค่า'); e.status = 400; throw e; }
  // select ส่งรหัสเป็นข้อความ — DB แปลงเป็นชนิดคอลัมน์เอง (รหัสบางตารางเป็น char เช่น rfrcs)
  if (f.type === 'select') return raw;
  if (f.type === 'int') {
    const n = parseInt(raw, 10);
    if (isNaN(n)) { const e = new Error('ค่าต้องเป็นจำนวนเต็ม'); e.status = 400; throw e; }
    if (f.min !== undefined && n < f.min || f.max !== undefined && n > f.max) {
      const e = new Error('ค่าต้องอยู่ระหว่าง ' + f.min + ' – ' + f.max); e.status = 400; throw e;
    }
    return n;
  }
  if (f.type === 'num') {
    const n = Number(raw);
    if (isNaN(n)) { const e = new Error('ค่าต้องเป็นตัวเลข'); e.status = 400; throw e; }
    return n;
  }
  if (f.type === 'datetime') {
    const m = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    if (!m) { const e = new Error('รูปแบบวันเวลาไม่ถูกต้อง'); e.status = 400; throw e; }
    return m[1] + ' ' + m[2] + ':00';
  }
  if (f.type === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) { const e = new Error('รูปแบบวันที่ต้องเป็น YYYY-MM-DD'); e.status = 400; throw e; }
    return raw;
  }
  if (f.upper) return raw.toUpperCase();
  return raw;
}

/** บันทึกช่องทั่วไปตาม f.save (UPDATE; ไม่มีแถว + upsert → INSERT) */
async function saveField(cfg, fields, field, ctx, value) {
  const f = fields.find((x) => x.key === field);
  if (!f || !f.save) { const e = new Error('ช่องนี้แก้ไขไม่ได้'); e.status = 400; throw e; }
  const val = coerce(f, value);
  const keyVal = ctx ? ctx[f.save.ctxKey] : null;
  if (blank(keyVal)) { const e = new Error('ไม่พบคีย์ของระเบียนต้นทาง (' + f.save.ctxKey + ')'); e.status = 400; throw e; }
  const s = f.save;
  const r = await db.execute(cfg, 'UPDATE ' + s.table + ' SET ' + s.col + ' = ? WHERE ' + s.keyCol + ' = ?', [val, keyVal]);
  if (!r.affected) {
    if (!s.upsert) { const e = new Error('ไม่พบระเบียนต้นทาง (' + s.table + ')'); e.status = 404; throw e; }
    await db.execute(cfg, 'INSERT INTO ' + s.table + ' (' + s.keyCol + ', ' + s.col + ') VALUES (?, ?)', [keyVal, val]);
  }
  return { value: val };
}

/** โหลดตารางอ้างอิง {name: sql} → {name: [{code,name}]} (ตารางไหนไม่มีก็ข้าม) */
async function loadLookups(cfg, defs) {
  const out = {};
  for (const name of Object.keys(defs)) {
    try {
      const rows = await db.query(cfg, defs[name], []);
      out[name] = rows.map((r) => ({ code: String(r.code === null || r.code === undefined ? '' : r.code).trim(), name: r.name || '' }));
    } catch (e) { out[name] = []; }
  }
  return out;
}

/** ตัวกรองสถานะ/คำค้น แบบเดียวกับหน้าอื่น */
function filterRows(rows, p) {
  let out = rows;
  if (p.status === 'incomplete') out = out.filter((r) => !r._complete);
  else if (p.status === 'complete') out = out.filter((r) => r._complete);
  if (p.miss) out = out.filter((r) => r._missing.includes(String(p.miss)));
  const q = String(p.q || '').trim().toLowerCase();
  if (q) {
    out = out.filter((r) => ['hn', 'vn', 'an', 'ptname', 'refer_number', 'referin_number'].some((k) =>
      String(r[k] || '').toLowerCase().includes(q)));
  }
  return out;
}

const castT = (cfg) => (cfg.driver === 'postgres' ? 'VARCHAR(250)' : 'CHAR(250)');
const dateP = (cfg) => (cfg.driver === 'postgres' ? '?::date' : '?');
/** ชื่อผู้ป่วย (CAST กันปัญหา encoding ของ dialect) */
const NAME = (cfg) => "CAST(CONCAT(COALESCE(p.pname,''), COALESCE(p.fname,''), ' ', COALESCE(p.lname,'')) AS " + castT(cfg) + ')';

module.exports = { blank, dt, evaluate, summarize, meta, coerce, saveField, loadLookups, filterRows, castT, dateP, NAME };
