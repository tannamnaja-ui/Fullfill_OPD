'use strict';
/**
 * งานส่งต่อ (Refer) — แฟ้ม REFER_HISTORY / CARE_REFER / CLINICAL_REFER (43 แฟ้ม)
 * mode out : ส่งต่อออก (referout — คีย์ referout_id)
 * mode in  : รับส่งต่อเข้า (referin — คีย์ vn)
 */
const db = require('./db');
const g = require('./gcheck');

const ALWAYS = () => true;
const OUT = (col) => ({ table: 'referout', col, keyCol: 'referout_id', ctxKey: 'id' });
const IN = (col) => ({ table: 'referin', col, keyCol: 'vn', ctxKey: 'vn' });

const FIELDS_OUT = [
  { key: 'refer_number', label: 'เลขที่ส่งต่อ (REFERID)', group: 'การส่งต่อ', type: 'text', w: 140, req: ALWAYS, save: OUT('refer_number') },
  { key: 'refer_hospcode', label: 'รพ.ปลายทาง (HOSP_DESTINATION)', group: 'การส่งต่อ', type: 'text', w: 120, req: ALWAYS, save: OUT('refer_hospcode'),
    hint: 'รหัสสถานพยาบาล 5 หลัก', upper: true },
  { key: 'rfrcs', label: 'สาเหตุการส่งต่อ (CAUSEOUT)', group: 'การส่งต่อ', type: 'select', lookup: 'rfrcs', w: 230, req: ALWAYS, save: OUT('rfrcs') },
  { key: 'referout_type_id', label: 'ประเภทผู้ป่วย (PTYPE)', group: 'การส่งต่อ', type: 'select', lookup: 'ptype', w: 190, req: ALWAYS, save: OUT('referout_type_id') },
  { key: 'referout_emergency_type_id', label: 'ความเร่งด่วน (EMERGENCY)', group: 'การส่งต่อ', type: 'select', lookup: 'emergency', w: 190, req: ALWAYS, save: OUT('referout_emergency_type_id') },
  { key: 'pre_diagnosis', label: 'Dx แรก (DIAGFIRST)', group: 'ข้อมูลทางคลินิก', type: 'text', w: 160, req: ALWAYS, save: OUT('pre_diagnosis') },
  { key: 'pdx', label: 'Dx สุดท้าย ICD10 (DIAGLAST)', group: 'ข้อมูลทางคลินิก', type: 'text', w: 120, req: ALWAYS, save: OUT('pdx'), upper: true },
  { key: 'ptstatus_text', label: 'สภาพผู้ป่วย (PSTATUS)', group: 'ข้อมูลทางคลินิก', type: 'text', w: 180, req: ALWAYS, save: OUT('ptstatus_text') },
  { key: 'request_text', label: 'สิ่งที่ขอ (REQUEST)', group: 'ข้อมูลทางคลินิก', type: 'text', w: 180, req: ALWAYS, save: OUT('request_text') },
  { key: 'doctor_name', label: 'แพทย์ผู้ส่ง (PROVIDER)', group: 'ข้อมูลทางคลินิก', type: 'ro', w: 160, req: ALWAYS }
];

const FIELDS_IN = [
  { key: 'referin_number', label: 'เลขที่ส่งต่อ (REFERID)', group: 'การรับส่งต่อ', type: 'text', w: 140, req: ALWAYS, save: IN('referin_number') },
  { key: 'refer_hospcode', label: 'รพ.ต้นทาง (HOSPCODE_ORIGIN)', group: 'การรับส่งต่อ', type: 'text', w: 120, req: ALWAYS, save: IN('refer_hospcode'), upper: true },
  { key: 'rfrcs', label: 'สาเหตุการส่งต่อ', group: 'การรับส่งต่อ', type: 'select', lookup: 'rfrcs', w: 230, req: ALWAYS, save: IN('rfrcs') },
  { key: 'f43_causein_id', label: 'เหตุผลการรับ (CAUSEIN)', group: 'การรับส่งต่อ', type: 'select', lookup: 'causein', w: 200, req: ALWAYS, save: IN('f43_causein_id') },
  { key: 'icd10', label: 'Dx จากต้นทาง ICD10', group: 'ข้อมูลทางคลินิก', type: 'text', w: 120, req: ALWAYS, save: IN('icd10'), upper: true },
  { key: 'refer_doctor_name', label: 'แพทย์ผู้ส่ง', group: 'ข้อมูลทางคลินิก', type: 'text', w: 160, req: ALWAYS, save: IN('refer_doctor_name') }
];

const INFO_OUT = [
  { key: 'refer_date', label: 'วันที่ส่ง', fmt: 'date' },
  { key: 'refer_time', label: 'เวลา', fmt: 'time' },
  { key: 'hn', label: 'HN', fmt: 'mono' },
  { key: 'ptname', label: 'ชื่อผู้ป่วย' },
  { key: 'hosp_name', label: 'ชื่อ รพ.ปลายทาง' }
];
const INFO_IN = [
  { key: 'refer_date', label: 'วันที่รับ', fmt: 'date' },
  { key: 'refer_time', label: 'เวลา', fmt: 'time' },
  { key: 'hn', label: 'HN', fmt: 'mono' },
  { key: 'ptname', label: 'ชื่อผู้ป่วย' },
  { key: 'hosp_name', label: 'ชื่อ รพ.ต้นทาง' }
];

const LOOKUPS = {
  rfrcs: 'SELECT rfrcs AS code, name FROM rfrcs ORDER BY rfrcs',
  ptype: 'SELECT referout_type_id AS code, referout_type_name AS name FROM referout_type ORDER BY referout_type_id',
  emergency: 'SELECT referout_emergency_type_id AS code, referout_emergency_type_name AS name FROM referout_emergency_type ORDER BY referout_emergency_type_id',
  causein: 'SELECT id AS code, name FROM f43_causein ORDER BY id'
};

function sqlOut(cfg) {
  return [
    'SELECT r.referout_id, r.vn, r.hn, r.refer_date, r.refer_time, ' + g.NAME(cfg) + ' AS ptname,',
    "  r.refer_number, r.refer_hospcode, COALESCE(h.name,'') AS hosp_name, r.rfrcs, r.referout_type_id, r.referout_emergency_type_id,",
    "  r.pre_diagnosis, r.pdx, CAST(r.ptstatus_text AS " + g.castT(cfg) + ") AS ptstatus_text, CAST(r.request_text AS " + g.castT(cfg) + ") AS request_text,",
    "  r.doctor, COALESCE(dc.name,'') AS doctor_name",
    'FROM referout r',
    '  LEFT JOIN patient p ON p.hn = r.hn',
    '  LEFT JOIN hospcode h ON h.hospcode = r.refer_hospcode',
    '  LEFT JOIN doctor dc ON dc.code = r.doctor'
  ].join('\n');
}

function sqlIn(cfg) {
  return [
    'SELECT r.vn, r.hn, r.refer_date, r.refer_time, ' + g.NAME(cfg) + ' AS ptname,',
    "  r.referin_number, r.refer_hospcode, COALESCE(h.name,'') AS hosp_name, r.rfrcs, r.f43_causein_id, r.icd10, r.refer_doctor_name",
    'FROM referin r',
    '  LEFT JOIN patient p ON p.hn = r.hn',
    '  LEFT JOIN hospcode h ON h.hospcode = r.refer_hospcode'
  ].join('\n');
}

const s = (v) => (g.blank(v) ? '' : String(v).trim());

function decorate(r, mode) {
  const out = Object.assign({}, r);
  out.refer_date = db.ymd(r.refer_date);
  out.refer_time = s(r.refer_time).slice(0, 5);
  if (mode === 'in') {
    out.key = 'in:' + r.vn;
    ['referin_number', 'refer_hospcode', 'rfrcs', 'f43_causein_id', 'icd10', 'refer_doctor_name'].forEach((k) => { out[k] = s(r[k]); });
    out._ctx = { vn: String(r.vn) };
    return g.evaluate(out, FIELDS_IN);
  }
  out.key = 'out:' + r.referout_id;
  ['refer_number', 'refer_hospcode', 'rfrcs', 'referout_type_id', 'referout_emergency_type_id', 'pre_diagnosis', 'pdx', 'ptstatus_text', 'request_text', 'doctor_name']
    .forEach((k) => { out[k] = s(r[k]); });
  out._ctx = { id: String(r.referout_id), vn: String(r.vn || '') };
  return g.evaluate(out, FIELDS_OUT);
}

const fieldsOf = (mode) => (mode === 'in' ? FIELDS_IN : FIELDS_OUT);

async function list(cfg, p) {
  const mode = p.mode === 'in' ? 'in' : 'out';
  const dp = g.dateP(cfg);
  const base = mode === 'in' ? sqlIn(cfg) : sqlOut(cfg);
  let where = '\nWHERE r.refer_date BETWEEN ' + dp + ' AND ' + dp;
  if (mode === 'out') where += " AND COALESCE(r.cancel_status,'N') <> 'Y'";
  const rows = await db.query(cfg, base + where + '\nORDER BY r.refer_date DESC, r.refer_time DESC LIMIT 5000', [p.from, p.to]);
  return rows.map((r) => decorate(r, mode));
}

async function getRow(cfg, key) {
  const k = String(key || '');
  if (k.startsWith('in:')) {
    const rows = await db.query(cfg, sqlIn(cfg) + '\nWHERE r.vn = ? LIMIT 1', [k.slice(3)]);
    return rows.length ? decorate(rows[0], 'in') : null;
  }
  const rows = await db.query(cfg, sqlOut(cfg) + '\nWHERE r.referout_id = ? LIMIT 1', [k.replace(/^out:/, '')]);
  return rows.length ? decorate(rows[0], 'out') : null;
}

async function save(cfg, field, ctx, value, p) {
  return g.saveField(cfg, fieldsOf(p && p.mode), field, ctx, value);
}

module.exports = {
  id: 'refer', title: '🚐 งานส่งต่อ — แฟ้ม REFER', LOOKUPS, list, getRow, save,
  modes: [{ key: 'out', label: '📤 ส่งต่อออก' }, { key: 'in', label: '📥 รับส่งต่อเข้า' }],
  fieldsOf, infoOf: (mode) => (mode === 'in' ? INFO_IN : INFO_OUT),
  FIELDS: FIELDS_OUT, INFO: INFO_OUT,
  note: 'ส่งต่อออก (referout) / รับส่งต่อเข้า (referin) ตามวันที่ส่งต่อ — ช่องแดงคือข้อมูลที่แฟ้ม REFER_HISTORY ต้องใช้'
};
