'use strict';
/**
 * คลินิกโรคเรื้อรัง (เบาหวาน / ความดันโลหิตสูง) — แฟ้ม CHRONICFU + LABFU (43 แฟ้ม)
 * ขอบเขต: visit ในช่วงวันที่ของผู้ป่วยที่เป็นสมาชิกคลินิก DM/HT (clinic.hosxp_clinic_type_id 1 = DM, 2 = HT)
 *   และ visit นั้น "ถูกเลือกเป็นคลินิก" (clinic_visit) หรือมีการวินิจฉัย E10-E14 / I10-I15
 * - CHRONICFU ส่งออกเฉพาะ visit ที่มี clinic_visit → ถ้าไม่มี = แดง + ปุ่มบันทึกเข้าคลินิก
 * - น้ำหนัก / ส่วนสูง / รอบเอว / SBP / DBP จาก opdscreen (บันทึกแบบหน้า OPD)
 * - LABFU: lab ที่ออกผลใน visit + รหัส LABFU (lab_items.tmlt_code → sys_lab_code_std TMLT → F43)
 *   lab กลุ่ม LABFU (FBS/HbA1c/ไขมัน/ไต/…) ที่ยังไม่มีรหัส F43 = แดง (ต้อง map ที่ข้อมูลพื้นฐาน lab ใน HOSxP)
 */
const db = require('./db');
const g = require('./gcheck');
const opd = require('./opd');

const ALWAYS = () => true;
const NCD3 = "('E10','E11','E12','E13','E14','I10','I11','I12','I13','I15')";
const CVOF = (t) => '(SELECT MIN(cv.clinic) FROM clinic_visit cv JOIN clinic c ON c.clinic = cv.clinic WHERE cv.vn = o.vn AND c.hosxp_clinic_type_id = ' + t + ')';
const MEMBER = (t) => '(SELECT MIN(m.clinic) FROM clinicmember m JOIN clinic c ON c.clinic = m.clinic WHERE m.hn = o.hn AND c.hosxp_clinic_type_id = ' + t + ')';

// lab ที่จัดเป็นกลุ่ม LABFU (ชื่อ lab) — ใช้ตรวจว่ามีรหัส F43 หรือยัง
const LABFU_NAME = /glucose|fbs|\bdtx\b|hba1c|a1c|cholesterol|\bhdl\b|\bldl\b|triglycer|creatinine|\bcr\b|egfr|\bbun\b|urea|micro\s*alb|albumin.*urine|upcr|uacr|potassium|\bk\b|phosph|bicarb|co2|\bhb\b|hemoglobin|pth/i;

const FIELDS = [
  { key: 'cv_clinic', label: 'บันทึกเป็น visit คลินิก', group: 'CHRONICFU', type: 'ro', w: 170, req: ALWAYS, blank: (r) => !!r._cvMissing,
    hint: 'ต้องลง visit ทุกคลินิกที่เป็นสมาชิก (DM / HT) — ใช้ปุ่ม "เอาคนไข้เข้าคลินิก" ด้านบน' },
  { key: 'bw', label: 'น้ำหนัก (กก.)', group: 'CHRONICFU', type: 'num', w: 92, req: ALWAYS, opd: true, zero: true },
  { key: 'height', label: 'ส่วนสูง (ซม.)', group: 'CHRONICFU', type: 'num', w: 92, req: ALWAYS, opd: true, zero: true },
  { key: 'waist', label: 'รอบเอว (ซม.)', group: 'CHRONICFU', type: 'num', w: 92, req: ALWAYS, opd: true, zero: true },
  { key: 'bps', label: 'SBP', group: 'CHRONICFU', type: 'int', w: 76, req: ALWAYS, opd: true, zero: true },
  { key: 'bpd', label: 'DBP', group: 'CHRONICFU', type: 'int', w: 76, req: ALWAYS, opd: true, zero: true },
  { key: 'labfu', label: 'ผล Lab (LABFU)', group: 'LABFU', type: 'ro', w: 260 },
  { key: 'labmap', label: 'Lab ที่ยังไม่มีรหัส LABFU', group: 'LABFU', type: 'ro', w: 220,
    req: (r) => !!r._labUnmapped, blank: (r) => !!r._labUnmapped,
    hint: 'lab กลุ่ม LABFU ที่ไม่มีรหัสมาตรฐาน F43 จะไม่ถูกส่งออก — แก้ที่ข้อมูลพื้นฐาน lab (TMLT) ใน HOSxP' }
];
// ช่องตัวเลข 0 = ยังไม่ลง
FIELDS.forEach((f) => { if (f.zero) f.blank = (r) => g.blank(r[f.key]) || Number(r[f.key]) === 0; });

const INFO = [
  { key: 'vstdate', label: 'วันที่', fmt: 'date' },
  { key: 'hn', label: 'HN', fmt: 'mono' },
  { key: 'ptname', label: 'ชื่อผู้ป่วย' },
  { key: 'member', label: 'สมาชิกคลินิก' },
  { key: 'dx_ncd', label: 'Dx DM/HT', fmt: 'mono' },
  { key: 'dep_name', label: 'จุดบริการ' }
];

function selectSql(cfg) {
  return [
    'SELECT o.vn, o.hn, o.vstdate, o.main_dep, ' + g.NAME(cfg) + ' AS ptname,',
    "  COALESCE(k.department,'') AS dep_name,",
    '  ' + MEMBER(1) + ' AS dm_clinic, ' + MEMBER(2) + ' AS ht_clinic,',
    '  ' + CVOF(1) + ' AS dm_cv, ' + CVOF(2) + ' AS ht_cv,',
    '  (SELECT MIN(d.icd10) FROM ovstdiag d WHERE d.vn = o.vn AND SUBSTRING(d.icd10,1,3) IN ' + NCD3 + ') AS dx_ncd,',
    '  s.bw, s.height, s.waist, s.bps, s.bpd',
    'FROM ovst o',
    '  LEFT JOIN opdscreen s ON s.vn = o.vn',
    '  LEFT JOIN patient p ON p.hn = o.hn',
    '  LEFT JOIN kskdepartment k ON k.depcode = o.main_dep'
  ].join('\n');
}

const SCOPE = [
  'EXISTS (SELECT 1 FROM clinicmember m JOIN clinic c ON c.clinic = m.clinic WHERE m.hn = o.hn AND c.hosxp_clinic_type_id IN (1,2))',
  'AND (EXISTS (SELECT 1 FROM clinic_visit cv JOIN clinic c ON c.clinic = cv.clinic WHERE cv.vn = o.vn AND c.hosxp_clinic_type_id IN (1,2))',
  '     OR EXISTS (SELECT 1 FROM ovstdiag d WHERE d.vn = o.vn AND SUBSTRING(d.icd10,1,3) IN ' + NCD3 + '))'
].join('\n');

/** ผล lab ของหลาย vn พร้อมรหัส LABFU (F43) */
async function labsOf(cfg, vns) {
  const out = {};
  for (let i = 0; i < vns.length; i += 400) {
    const part = vns.slice(i, i + 400);
    const marks = part.map(() => '?').join(',');
    let rows = [];
    try {
      rows = await db.query(cfg, [
        'SELECT h.vn, li.lab_items_name AS name, lo.lab_order_result AS res, MAX(f.std_value) AS f43',
        'FROM lab_head h',
        '  JOIN lab_order lo ON lo.lab_order_number = h.lab_order_number',
        '  JOIN lab_items li ON li.lab_items_code = lo.lab_items_code',
        "  LEFT JOIN sys_lab_code_std t ON t.std_type = 'TMLT' AND t.std_value = li.tmlt_code",
        "  LEFT JOIN sys_lab_code_std f ON f.std_type = 'F43' AND f.sys_lab_code_id = t.sys_lab_code_id",
        'WHERE h.vn IN (' + marks + ") AND COALESCE(lo.lab_order_result,'') <> ''",
        'GROUP BY h.vn, li.lab_items_name, lo.lab_order_result'
      ].join('\n'), part);
    } catch (e) { rows = []; }
    rows.forEach((r) => { (out[r.vn] = out[r.vn] || []).push(r); });
  }
  return out;
}

function decorate(r, labs) {
  const out = Object.assign({}, r);
  out.key = String(r.vn);
  out.vstdate = db.ymd(r.vstdate);
  out.member = [r.dm_clinic ? 'DM' : '', r.ht_clinic ? 'HT' : ''].filter(Boolean).join(' + ');
  const has = [], lack = [];
  [['DM', r.dm_clinic, r.dm_cv], ['HT', r.ht_clinic, r.ht_cv]].forEach(([nm, mem, cv]) => {
    if (!g.blank(cv)) has.push('✓ ' + nm + ' ' + String(cv).trim());
    else if (!g.blank(mem)) lack.push(nm);
  });
  out._cvMissing = lack.length > 0;
  out.cv_clinic = has.join(' · ') + (lack.length ? (has.length ? ' · ' : '') + '⚠ ยังไม่ลง ' + lack.join('+') : '');
  ['bw', 'height', 'waist', 'bps', 'bpd'].forEach((k) => { out[k] = g.blank(r[k]) ? '' : String(Number(r[k])); });
  const L = labs[r.vn] || [];
  const fu = L.filter((x) => !g.blank(x.f43));
  const unm = L.filter((x) => g.blank(x.f43) && LABFU_NAME.test(String(x.name || '')));
  out.labfu = fu.map((x) => String(x.name).trim() + ' ' + String(x.res).trim()).join(' · ');
  out.labmap = unm.map((x) => String(x.name).trim()).join(', ');
  out._labUnmapped = unm.length > 0;
  out._ctx = { vn: String(r.vn), hn: String(r.hn || ''), dm: r.dm_clinic ? String(r.dm_clinic).trim() : '', ht: r.ht_clinic ? String(r.ht_clinic).trim() : '' };
  return g.evaluate(out, FIELDS);
}

async function list(cfg, p) {
  const dp = g.dateP(cfg);
  let sql = selectSql(cfg) + '\nWHERE o.vstdate BETWEEN ' + dp + ' AND ' + dp + '\nAND ' + SCOPE;
  const params = [p.from, p.to];
  if (p.dep) { sql += '\nAND o.main_dep = ?'; params.push(String(p.dep)); }
  sql += '\nORDER BY o.vstdate DESC, o.vn LIMIT 5000';
  const rows = await db.query(cfg, sql, params);
  const labs = await labsOf(cfg, rows.map((r) => String(r.vn)));
  return rows.map((r) => decorate(r, labs));
}

async function getRow(cfg, key) {
  const rows = await db.query(cfg, selectSql(cfg) + '\nWHERE o.vn = ? LIMIT 1', [String(key)]);
  if (!rows.length) return null;
  const labs = await labsOf(cfg, [String(key)]);
  return decorate(rows[0], labs);
}

/** น้ำหนัก/ส่วนสูง/รอบเอว/SBP/DBP → opdscreen ผ่านตัวบันทึกเดียวกับหน้า OPD */
async function save(cfg, field, ctx, value) {
  const f = FIELDS.find((x) => x.key === field);
  if (!f || !f.opd) { const e = new Error('ช่องนี้แก้ไขไม่ได้'); e.status = 400; throw e; }
  return opd.saveCheckField(cfg, field, ctx && ctx.vn, value);
}

/** บันทึก visit นี้เข้าคลินิก DM/HT ที่ผู้ป่วยเป็นสมาชิก (clinic_visit) */
/**
 * เอาคนไข้เข้าคลินิกทั้งช่วงวันที่ (ปุ่มเดียว): ทุก visit ในขอบเขตหน้านี้
 * ที่ผู้ป่วยเป็นสมาชิกคลินิก DM / HT แต่ยังไม่มี clinic_visit ของประเภทนั้น → INSERT clinic_visit
 * สมาชิกทั้ง DM + HT = ลงทั้ง 2 คลินิก
 */
async function addClinicAll(cfg, ctx) {
  const from = String(ctx.from || ''), to = String(ctx.to || '');
  if (!from || !to) { const e = new Error('ไม่ได้ระบุช่วงวันที่'); e.status = 400; throw e; }
  const dp = g.dateP(cfg);
  const out = { dm: 0, ht: 0 };
  for (const [t, k] of [[1, 'dm'], [2, 'ht']]) {
    let sql = [
      'INSERT INTO clinic_visit (hn, clinic, vn, visit_type)',
      'SELECT o.hn, ' + MEMBER(t) + ', o.vn, 1',
      'FROM ovst o',
      'WHERE o.vstdate BETWEEN ' + dp + ' AND ' + dp,
      'AND ' + SCOPE,
      'AND ' + MEMBER(t) + ' IS NOT NULL',
      'AND NOT EXISTS (SELECT 1 FROM clinic_visit cv JOIN clinic c ON c.clinic = cv.clinic WHERE cv.vn = o.vn AND c.hosxp_clinic_type_id = ' + t + ')'
    ].join('\n');
    const params = [from, to];
    if (ctx.dep) { sql += '\nAND o.main_dep = ?'; params.push(String(ctx.dep)); }
    const r = await db.execute(cfg, sql, params);
    out[k] = Number(r.affected) || 0;
  }
  out.visits = out.dm + out.ht;
  return out;
}

async function action(cfg, name, ctx) {
  if (name === 'addclinicall') return addClinicAll(cfg, ctx || {});
  const e = new Error('ไม่รู้จักคำสั่ง'); e.status = 400; throw e;
}

module.exports = {
  id: 'chronic', title: '💉 คลินิกโรคเรื้อรัง — แฟ้ม CHRONICFU / LABFU', FIELDS, INFO, LOOKUPS: {}, list, getRow, save, action,
  note: 'visit ของสมาชิกคลินิกเบาหวาน/ความดัน ที่เลือกคลินิกแล้ว หรือมี Dx E10-E14 / I10-I15 — ต้องบันทึกเป็น visit คลินิก (clinic_visit) จึงจะส่งออก CHRONICFU'
};
