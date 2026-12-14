'use strict';
/**
 * ตรวจสอบ Fee Schedule (บริการที่เบิกตามรายการ Fee Schedule ของ สปสช.)
 * ที่มา: ovst_fee_schedule (1 แถว = 1 บริการต่อ visit) + nhso_fee_schedule_type / sub_type
 * ห้อง = ovst_fee_schedule.depcode (ห้องที่ลง Fee Schedule ซึ่งอาจต่างจาก ovst.main_dep)
 * SQL ใช้ได้ทั้ง PostgreSQL และ MySQL
 */
const db = require('./db');
const g = require('./gcheck');

/** เงื่อนไขสิทธิ (pt = '' ไม่กรอง, '__none__' = ไม่ระบุสิทธิ) → { sql, params } */
function ptWhere(pt) {
  if (!pt) return { sql: '', params: [] };
  if (pt === '__none__') return { sql: " AND (o.pttype IS NULL OR o.pttype = '')", params: [] };
  return { sql: ' AND o.pttype = ?', params: [pt] };
}

/** FROM/WHERE หลัก + พารามิเตอร์ [from, to, (pttype)] */
function base(cfg, from, to, pt) {
  const w = ptWhere(pt);
  return { sql: baseSql(cfg) + w.sql, params: [from, to].concat(w.params) };
}

function baseSql(cfg) {
  return [
    ' FROM ovst_fee_schedule f',
    ' JOIN ovst o ON o.vn = f.vn',
    ' LEFT JOIN nhso_fee_schedule_type t ON t.nhso_fee_schedule_type_id = f.nhso_fee_schedule_type_id',
    ' LEFT JOIN kskdepartment k ON k.depcode = f.depcode',
    ' WHERE o.vstdate BETWEEN ' + g.dateP(cfg) + ' AND ' + g.dateP(cfg)
  ].join('\n');
}

/** ห้องที่มีการลง Fee Schedule ในช่วงวันที่ (ไม่กรองห้อง) */
async function rooms(cfg, from, to, pt) {
  const b = base(cfg, from, to, pt);
  const rows = await db.query(cfg,
    'SELECT f.depcode AS depcode, MAX(k.department) AS dep_name, COUNT(*) AS n, COUNT(DISTINCT f.vn) AS visits' +
    b.sql + '\n GROUP BY f.depcode ORDER BY COUNT(*) DESC', b.params);
  return rows.map((r) => ({ depcode: r.depcode || '', dep_name: r.dep_name || (r.depcode ? 'ห้อง ' + r.depcode : '(ไม่ระบุห้อง)'), n: Number(r.n), visits: Number(r.visits) }));
}

/** สรุปตามรายการ Fee Schedule เรียงตามจำนวนที่ลงมากไปน้อย */
async function types(cfg, from, to, dep, pt) {
  const b = base(cfg, from, to, pt);
  const params = b.params;
  let where = '';
  if (dep) { where = ' AND f.depcode = ?'; params.push(dep); }
  const rows = await db.query(cfg,
    'SELECT f.nhso_fee_schedule_type_id AS type_id, MAX(t.nhso_fee_schedule_type_name) AS type_name,' +
    ' MAX(t.nhso_fee_schedule_type_code) AS type_code, MAX(t.adp_code) AS adp_code, MAX(t.nhso_fee_schedule_type_group) AS type_group,' +
    ' COUNT(*) AS n, COUNT(DISTINCT f.vn) AS visits, COUNT(DISTINCT f.depcode) AS room_count' +
    b.sql + where + '\n GROUP BY f.nhso_fee_schedule_type_id ORDER BY COUNT(*) DESC', params);
  return rows.map((r) => ({
    type_id: r.type_id == null ? '' : String(r.type_id),
    type_name: r.type_name || '(ไม่พบชื่อรายการ #' + (r.type_id == null ? '-' : r.type_id) + ')',
    type_code: r.type_code || '', adp_code: r.adp_code || '', type_group: r.type_group || '',
    n: Number(r.n), visits: Number(r.visits), room_count: Number(r.room_count)
  }));
}

/** รายชื่อผู้รับบริการที่ลง Fee Schedule */
async function list(cfg, from, to, dep, typeId, q, pt) {
  const b = base(cfg, from, to, pt);
  const params = b.params;
  let where = '';
  if (dep) { where += ' AND f.depcode = ?'; params.push(dep); }
  if (typeId) { where += ' AND f.nhso_fee_schedule_type_id = ?'; params.push(Number(typeId)); }
  const rows = await db.query(cfg,
    'SELECT f.ovst_fee_schedule_id AS id, f.vn, o.hn, o.vstdate, o.vsttime, ' + g.NAME(cfg) + ' AS ptname,' +
    ' f.depcode, k.department AS dep_name, f.nhso_fee_schedule_type_id AS type_id, t.nhso_fee_schedule_type_name AS type_name,' +
    ' t.nhso_fee_schedule_type_code AS type_code, t.adp_code, st.nhso_fee_schedule_sub_type_name AS sub_name,' +
    ' d.name AS doctor_name, pt.name AS pttype_name, f.update_datetime' +
    b.sql.replace(' WHERE ', [
      ' LEFT JOIN patient p ON p.hn = o.hn',
      ' LEFT JOIN nhso_fee_schedule_sub_type st ON st.nhso_fee_schedule_sub_type_id = f.nhso_fee_schedule_sub_type_id',
      ' LEFT JOIN doctor d ON d.code = f.doctor_code',
      ' LEFT JOIN pttype pt ON pt.pttype = o.pttype',
      ' WHERE '
    ].join('\n')) + where +
    '\n ORDER BY o.vstdate, o.vsttime, f.vn, f.ovst_fee_schedule_id', params);
  let out = rows.map((r) => ({
    id: r.id, vn: r.vn, hn: r.hn, vstdate: db.ymd ? db.ymd(r.vstdate) : r.vstdate, vsttime: r.vsttime ? String(r.vsttime).slice(0, 5) : '',
    ptname: (r.ptname || '').trim(), depcode: r.depcode || '', dep_name: r.dep_name || '',
    type_id: r.type_id == null ? '' : String(r.type_id), type_name: r.type_name || '', type_code: r.type_code || '',
    adp_code: r.adp_code || '', sub_name: r.sub_name || '', doctor_name: r.doctor_name || '',
    pttype_name: r.pttype_name || '', update_datetime: g.dt(r.update_datetime)
  }));
  const s = String(q || '').trim().toLowerCase();
  if (s) {
    out = out.filter((r) => [r.hn, r.vn, r.ptname, r.type_name, r.sub_name, r.doctor_name, r.adp_code, r.type_code]
      .some((v) => String(v || '').toLowerCase().includes(s)));
  }
  return out;
}

/** แยกรายการ Fee Schedule ตามห้องที่ลง (ใช้กับมุมมอง "แสดงตามห้องที่ลงข้อมูล") */
async function roomTypes(cfg, from, to, pt) {
  const b = base(cfg, from, to, pt);
  const rows = await db.query(cfg,
    'SELECT f.depcode AS depcode, f.nhso_fee_schedule_type_id AS type_id, MAX(t.nhso_fee_schedule_type_name) AS type_name,' +
    ' MAX(t.adp_code) AS adp_code, COUNT(*) AS n, COUNT(DISTINCT f.vn) AS visits' +
    b.sql + ' GROUP BY f.depcode, f.nhso_fee_schedule_type_id ORDER BY f.depcode, COUNT(*) DESC', b.params);
  const out = {};
  rows.forEach((r) => {
    const k = r.depcode || '';
    (out[k] = out[k] || []).push({
      type_id: r.type_id == null ? '' : String(r.type_id),
      type_name: r.type_name || '(ไม่พบชื่อรายการ #' + (r.type_id == null ? '-' : r.type_id) + ')',
      adp_code: r.adp_code || '', n: Number(r.n), visits: Number(r.visits)
    });
  });
  return out;
}

/** จำนวน visit ที่มีการลง Fee Schedule (กรองห้องได้) */
async function visitTotal(cfg, from, to, dep, pt) {
  const b = base(cfg, from, to, pt);
  const params = b.params;
  let where = '';
  if (dep) { where = ' AND f.depcode = ?'; params.push(dep); }
  const r = await db.query(cfg, 'SELECT COUNT(DISTINCT f.vn) AS v' + b.sql + where, params);
  return r.length ? Number(r[0].v) : 0;
}

/** ตัวเลือกสิทธิ: จำนวนรายการ Fee Schedule ตามสิทธิของ visit (ไม่กรองสิทธิ/ห้อง) */
async function pttypes(cfg, from, to) {
  const rows = await db.query(cfg,
    'SELECT o.pttype AS pttype, MAX(pt.name) AS pname, COUNT(*) AS n' +
    baseSql(cfg).replace(' WHERE ', '\n LEFT JOIN pttype pt ON pt.pttype = o.pttype\n WHERE ') +
    '\n GROUP BY o.pttype ORDER BY COUNT(*) DESC', [from, to]);
  const m = {};
  rows.forEach((r) => {
    const k = String(r.pttype == null ? '' : r.pttype).trim() || '__none__';
    if (!m[k]) m[k] = { pttype: k, name: k === '__none__' ? '(ไม่ระบุสิทธิ)' : (r.pname || 'สิทธิ ' + k), count: 0 };
    m[k].count += Number(r.n);
  });
  return Object.values(m).sort((a, b) => b.count - a.count || a.pttype.localeCompare(b.pttype));
}

async function report(cfg, p) {
  const { from, to } = p;
  const dep = p.dep ? String(p.dep) : '';
  const typeId = p.type ? String(p.type) : '';
  const pt = p.pttype ? String(p.pttype) : '';
  const [rm, ty, rows, vAll, rt, pts] = await Promise.all([rooms(cfg, from, to, pt), types(cfg, from, to, dep, pt), list(cfg, from, to, dep, typeId, p.q, pt),
    visitTotal(cfg, from, to, dep, pt), p.byRoom ? roomTypes(cfg, from, to, pt) : Promise.resolve(null), pttypes(cfg, from, to)]);
  const total = ty.reduce((a, t) => a + t.n, 0);
  const visits = new Set(rows.map((r) => r.vn));
  return {
    from, to, dep, type: typeId, pttype: pt, pttypes: pts, rooms: rm, types: ty, total,
    allTotal: rm.reduce((a, r) => a + r.n, 0),
    visitCount: visits.size,
    visitAll: vAll, roomTypes: rt,
    rowTotal: rows.length, rows: p.detail ? rows.slice(0, 3000) : []
  };
}

module.exports = { report };
