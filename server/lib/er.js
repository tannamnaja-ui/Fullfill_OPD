'use strict';
/**
 * ห้องฉุกเฉิน — แฟ้ม ACCIDENT (43 แฟ้ม)
 * ขอบเขต: visit ER (er_regist) ทุกประเภทผู้ป่วย ในช่วงวันที่ (ไม่กรองตามประเภท / วินิจฉัย)
 * ข้อมูลอยู่ที่ er_nursing_detail (คีย์ vn — ยังไม่มีแถวจะสร้างให้) + er_regist.er_emergency_level_id
 * เอกสาร 43 แฟ้ม: ถ้าเปิดแท็บอุบัติเหตุ ต้องลงให้ครบทุกช่อง (ไม่ทราบให้เลือก "ไม่ทราบ/ไม่ระบุ")
 */
const db = require('./db');
const g = require('./gcheck');
const opd = require('./opd');

const ALWAYS = () => true;
const N = { table: 'er_nursing_detail', keyCol: 'vn', ctxKey: 'vn', upsert: true };
const nd = (col) => Object.assign({ col }, N);
// ตัวเลขวัดค่า 0 = ยังไม่วัด = ว่าง (เหมือนหน้า OPD)
const ZERO = (k) => (r) => g.blank(r[k]) || Number(r[k]) === 0;

/** ข้อมูลการตรวจแบบหน้า OPD — บันทึกผ่าน opd.saveCheckField (ovstdiag.doctor / vn_stat.pdx / opdscreen) */
const OPD_FIELDS = [
  { key: 'dx', label: 'DX', group: 'ข้อมูลการตรวจ (OPD)', type: 'ro', w: 170,
    req: (r) => !!r._dxST, blank: (r) => !!r._dxST && !r._dxExt,
    hint: 'มี Dx S/T (บาดเจ็บ) ต้องลงรหัสสาเหตุภายนอก V/W/X/Y เพิ่ม — กดแก้ไข Diag' },
  { key: 'icd9', label: 'ICD9', group: 'ข้อมูลการตรวจ (OPD)', type: 'ro', w: 130, req: ALWAYS,
    hint: 'หัตถการ ICD9 (รหัสตัวเลขใน ovstdiag) — เพิ่มได้ที่ปุ่มแก้ไข Diag' },
  { key: 'doctor', label: 'แพทย์', group: 'ข้อมูลการตรวจ (OPD)', type: 'doctor', w: 220, req: ALWAYS, opd: true,
    blank: (r) => g.blank(r.doctor_code), hint: 'แพทย์ของการวินิจฉัยหลัก (ต้องมี Pdx ก่อน)' },
  { key: 'pdx', label: 'Pdx (ICD10)', group: 'ข้อมูลการตรวจ (OPD)', type: 'icd10', w: 150, req: ALWAYS, opd: true },
  { key: 'diagbtn', label: 'แก้ไข Diag', group: 'ข้อมูลการตรวจ (OPD)', type: 'diag', w: 110 },
  { key: 'cc', label: 'อาการสำคัญ (CC)', group: 'ข้อมูลการตรวจ (OPD)', type: 'text', w: 170, req: ALWAYS, opd: true },
  { key: 'bps', label: 'SBP', group: 'ข้อมูลการตรวจ (OPD)', type: 'int', w: 66, req: ALWAYS, opd: true, blank: ZERO('bps') },
  { key: 'bpd', label: 'DBP', group: 'ข้อมูลการตรวจ (OPD)', type: 'int', w: 66, req: ALWAYS, opd: true, blank: ZERO('bpd') },
  { key: 'temperature', label: 'อุณหภูมิ', group: 'ข้อมูลการตรวจ (OPD)', type: 'num', w: 78, req: ALWAYS, opd: true, blank: ZERO('temperature') },
  { key: 'bw', label: 'นน.', group: 'ข้อมูลการตรวจ (OPD)', type: 'num', w: 72, req: ALWAYS, opd: true, blank: ZERO('bw') },
  { key: 'height', label: 'ส่วนสูง', group: 'ข้อมูลการตรวจ (OPD)', type: 'num', w: 78, req: ALWAYS, opd: true, blank: ZERO('height') },
  { key: 'bmi', label: 'BMI', group: 'ข้อมูลการตรวจ (OPD)', type: 'num', w: 72, req: ALWAYS, opd: true, blank: ZERO('bmi') }
];

const FIELDS = OPD_FIELDS.concat([
  { key: 'accident_datetime', label: 'วันเวลาเกิดเหตุ', group: 'การเกิดเหตุ', type: 'datetime', w: 190, req: ALWAYS, save: nd('accident_datetime') },
  { key: 'er_accident_type_id', label: 'ประเภทอุบัติเหตุ (AETYPE)', group: 'การเกิดเหตุ', type: 'select', lookup: 'aetype', w: 220, req: ALWAYS, save: nd('er_accident_type_id') },
  { key: 'accident_place_type_id', label: 'สถานที่เกิดเหตุ (AEPLACE)', group: 'การเกิดเหตุ', type: 'select', lookup: 'place', w: 200, req: ALWAYS, save: nd('accident_place_type_id') },
  { key: 'accident_person_type_id', label: 'ประเภทผู้บาดเจ็บ (TRAFFIC)', group: 'จราจร', type: 'select', lookup: 'person', w: 160, req: ALWAYS, save: nd('accident_person_type_id') },
  { key: 'accident_transport_type_id', label: 'ยานพาหนะ (VEHICLE)', group: 'จราจร', type: 'select', lookup: 'vehicle', w: 160, req: ALWAYS, save: nd('accident_transport_type_id') },
  { key: 'accident_belt_type_id', label: 'เข็มขัดนิรภัย (BELT)', group: 'จราจร', type: 'select', lookup: 'belt', w: 120, req: ALWAYS, save: nd('accident_belt_type_id') },
  { key: 'accident_helmet_type_id', label: 'หมวกนิรภัย (HELMET)', group: 'จราจร', type: 'select', lookup: 'helmet', w: 120, req: ALWAYS, save: nd('accident_helmet_type_id') },
  { key: 'accident_alcohol_type_id', label: 'แอลกอฮอล์ (ALCOHOL)', group: 'ปัจจัยเสี่ยง', type: 'select', lookup: 'alcohol', w: 120, req: ALWAYS, save: nd('accident_alcohol_type_id') },
  { key: 'accident_drug_type_id', label: 'สารเสพติด (NACROTIC_DRUG)', group: 'ปัจจัยเสี่ยง', type: 'select', lookup: 'drug', w: 130, req: ALWAYS, save: nd('accident_drug_type_id') },
  { key: 'accident_airway_type_id', label: 'ดูแลการหายใจ (AIRWAY)', group: 'การดูแลก่อนถึง รพ.', type: 'select', lookup: 'airway', w: 190, req: ALWAYS, save: nd('accident_airway_type_id') },
  { key: 'accident_bleed_type_id', label: 'ห้ามเลือด (STOPBLEED)', group: 'การดูแลก่อนถึง รพ.', type: 'select', lookup: 'bleed', w: 190, req: ALWAYS, save: nd('accident_bleed_type_id') },
  { key: 'accident_splint_type_id', label: 'ใส่ Splint (SPLINT)', group: 'การดูแลก่อนถึง รพ.', type: 'select', lookup: 'splint', w: 190, req: ALWAYS, save: nd('accident_splint_type_id') },
  { key: 'accident_fluid_type_id', label: 'ให้ IV (FLUID)', group: 'การดูแลก่อนถึง รพ.', type: 'select', lookup: 'fluid', w: 190, req: ALWAYS, save: nd('accident_fluid_type_id') },
  { key: 'er_emergency_level_id', label: 'ระดับความเร่งด่วน (URGENCY)', group: 'ประเมินที่ ER', type: 'select', lookup: 'urgency', w: 190, req: ALWAYS,
    save: { table: 'er_regist', col: 'er_emergency_level_id', keyCol: 'vn', ctxKey: 'vn' } },
  { key: 'gcs_e', label: 'GCS-E (COMA_EYE)', group: 'ประเมินที่ ER', type: 'int', min: 1, max: 4, w: 90, save: nd('gcs_e') },
  { key: 'gcs_v', label: 'GCS-V (COMA_VERBAL)', group: 'ประเมินที่ ER', type: 'int', min: 1, max: 5, w: 90, save: nd('gcs_v') },
  { key: 'gcs_m', label: 'GCS-M (COMA_MOTOR)', group: 'ประเมินที่ ER', type: 'int', min: 1, max: 6, w: 90, save: nd('gcs_m') }
]);

/** คอลัมน์แสดงอย่างเดียว */
const INFO = [
  { key: 'vstdate', label: 'วันที่', fmt: 'date' },
  { key: 'enter_time', label: 'เข้า ER', fmt: 'time' },
  { key: 'hn', label: 'HN', fmt: 'mono' },
  { key: 'ptname', label: 'ชื่อผู้ป่วย' },
  { key: 'er_pt_type_name', label: 'ประเภทผู้ป่วย ER' }
];

const LOOKUPS = {
  aetype: 'SELECT er_accident_type_id AS code, er_accident_type_name AS name FROM er_accident_type ORDER BY er_accident_type_id',
  place: 'SELECT accident_place_type_id AS code, accident_place_type_name AS name FROM accident_place_type ORDER BY accident_place_type_id',
  person: 'SELECT accident_person_type_id AS code, accident_person_type_name AS name FROM accident_person_type ORDER BY accident_person_type_id',
  vehicle: 'SELECT accident_transport_type_id AS code, accident_transport_type_name AS name FROM accident_transport_type ORDER BY accident_transport_type_id',
  belt: 'SELECT accident_belt_type_id AS code, accident_belt_type_name AS name FROM accident_belt_type ORDER BY accident_belt_type_id',
  helmet: 'SELECT accident_helmet_type_id AS code, accident_helmet_type_name AS name FROM accident_helmet_type ORDER BY accident_helmet_type_id',
  alcohol: 'SELECT accident_alcohol_type_id AS code, accident_alcohol_type_name AS name FROM accident_alcohol_type ORDER BY accident_alcohol_type_id',
  drug: 'SELECT accident_drug_type_id AS code, accident_drug_type_name AS name FROM accident_drug_type ORDER BY accident_drug_type_id',
  airway: 'SELECT accident_airway_type_id AS code, accident_airway_type_name AS name FROM accident_airway_type ORDER BY accident_airway_type_id',
  bleed: 'SELECT accident_bleed_type_id AS code, accident_bleed_type_name AS name FROM accident_bleed_type ORDER BY accident_bleed_type_id',
  splint: 'SELECT accident_splint_type_id AS code, accident_splint_type_name AS name FROM accident_splint_type ORDER BY accident_splint_type_id',
  fluid: 'SELECT accident_fluid_type_id AS code, accident_fluid_type_name AS name FROM accident_fluid_type ORDER BY accident_fluid_type_id',
  urgency: 'SELECT er_emergency_level_id AS code, er_emergency_level_name AS name FROM er_emergency_level ORDER BY er_emergency_level_id'
};

function selectSql(cfg) {
  return [
    'SELECT e.vn, e.vstdate, e.enter_er_time, o.hn, ' + g.NAME(cfg) + ' AS ptname,',
    "  e.er_pt_type, COALESCE(pt.name,'') AS er_pt_type_name, e.er_emergency_level_id,",
    '  n.vn AS nd_vn, n.accident_datetime, n.er_accident_type_id, n.accident_place_type_id, n.accident_person_type_id,',
    '  n.accident_transport_type_id, n.accident_belt_type_id, n.accident_helmet_type_id, n.accident_alcohol_type_id,',
    '  n.accident_drug_type_id, n.accident_airway_type_id, n.accident_bleed_type_id, n.accident_splint_type_id,',
    '  n.accident_fluid_type_id, n.gcs_e, n.gcs_v, n.gcs_m,',
    "  (SELECT MIN(d1.doctor) FROM ovstdiag d1 WHERE d1.vn = e.vn AND d1.diagtype = '1') AS doctor_code,",
    "  (SELECT MIN(dc.name) FROM ovstdiag d2 JOIN doctor dc ON dc.code = d2.doctor WHERE d2.vn = e.vn AND d2.diagtype = '1') AS doctor_name,",
    "  v.pdx, COALESCE(ic.name,'') AS pdx_name,",
    '  CAST(s.cc AS ' + g.castT(cfg) + ') AS cc, s.bps, s.bpd, s.temperature, s.bw, s.height, s.bmi',
    'FROM er_regist e',
    '  JOIN ovst o ON o.vn = e.vn',
    '  LEFT JOIN patient p ON p.hn = o.hn',
    '  LEFT JOIN vn_stat v ON v.vn = e.vn',
    '  LEFT JOIN icd101 ic ON ic.code = v.pdx',
    '  LEFT JOIN opdscreen s ON s.vn = e.vn',
    '  LEFT JOIN er_pt_type pt ON pt.er_pt_type = e.er_pt_type',
    '  LEFT JOIN er_nursing_detail n ON n.vn = e.vn'
  ].join('\n');
}

/** วินิจฉัยทั้งหมดของหลาย vn (เรียง diagtype) */
async function diagsOf(cfg, vns) {
  const out = {};
  for (let i = 0; i < vns.length; i += 400) {
    const part = vns.slice(i, i + 400);
    const rows = await db.query(cfg, 'SELECT vn, icd10, diagtype FROM ovstdiag WHERE vn IN (' + part.map(() => '?').join(',') + ') ORDER BY vn, diagtype, icd10', part);
    // แยก ICD10 (ขึ้นต้นด้วยตัวอักษร) กับ ICD9 หัตถการ (ตัวเลข)
    rows.forEach((d) => {
      const c = g.blank(d.icd10) ? '' : String(d.icd10).trim().toUpperCase();
      if (!c) return;
      const o = out[d.vn] = out[d.vn] || { icd10: [], icd9: [] };
      (/^[A-Z]/.test(c) ? o.icd10 : o.icd9).push(c);
    });
  }
  return out;
}

function decorate(r, dx) {
  const out = Object.assign({}, r);
  out.key = String(r.vn);
  out.vstdate = db.ymd(r.vstdate);
  out.accident_datetime = g.dt(r.accident_datetime);
  const et = g.dt(r.enter_er_time);
  out.enter_time = et ? et.slice(11, 16) : '';
  ['er_accident_type_id', 'accident_place_type_id', 'accident_person_type_id', 'accident_transport_type_id', 'accident_belt_type_id',
    'accident_helmet_type_id', 'accident_alcohol_type_id', 'accident_drug_type_id', 'accident_airway_type_id', 'accident_bleed_type_id',
    'accident_splint_type_id', 'accident_fluid_type_id', 'er_emergency_level_id', 'gcs_e', 'gcs_v', 'gcs_m']
    .forEach((k) => { out[k] = g.blank(r[k]) ? '' : String(Number(r[k]) === Number(r[k]) ? Number(r[k]) : r[k]); });
  ['bps', 'bpd', 'temperature', 'bw', 'height', 'bmi'].forEach((k) => { out[k] = g.blank(r[k]) ? '' : String(Number(r[k])); });
  ['doctor_code', 'doctor_name', 'pdx', 'pdx_name', 'cc'].forEach((k) => { out[k] = g.blank(r[k]) ? '' : String(r[k]).trim(); });
  out.doctor = out.doctor_code;
  const dd = (dx && dx[r.vn]) || { icd10: [], icd9: [] };
  const codes = dd.icd10;
  out.icd9 = dd.icd9.join(', ');
  out._dxST = codes.some((c) => c[0] === 'S' || c[0] === 'T');
  out._dxExt = codes.some((c) => 'VWXY'.includes(c[0]));
  out.dx = codes.join(', ') + (out._dxST && !out._dxExt ? '  ⚠ ขาด V-Y' : '');
  out._ctx = { vn: String(r.vn) };
  return g.evaluate(out, FIELDS);
}

async function list(cfg, p) {
  const dp = g.dateP(cfg);
  const sql = selectSql(cfg) + '\nWHERE e.vstdate BETWEEN ' + dp + ' AND ' + dp + 
    '\nORDER BY e.vstdate DESC, e.enter_er_time DESC LIMIT 5000';
  const rows = await db.query(cfg, sql, [p.from, p.to]);
  const dx = await diagsOf(cfg, rows.map((r) => String(r.vn)));
  return rows.map((r) => decorate(r, dx));
}

async function getRow(cfg, key) {
  const rows = await db.query(cfg, selectSql(cfg) + '\nWHERE e.vn = ? LIMIT 1', [String(key)]);
  if (!rows.length) return null;
  return decorate(rows[0], await diagsOf(cfg, [String(key)]));
}

async function save(cfg, field, ctx, value) {
  const f = FIELDS.find((x) => x.key === field);
  if (f && f.opd) return opd.saveCheckField(cfg, field, ctx && ctx.vn, value);
  return g.saveField(cfg, FIELDS, field, ctx, value);
}

/* ============================================================
 * ปุ่ม "เติมข้อมูลอุบัติเหตุ" — เติมค่า "ไม่ทราบ/ไม่มีข้อมูล" ให้ช่องที่ว่าง (ตามคำสั่ง UPDATE มาตรฐานที่ รพ. ใช้)
 * cond: null = IS NULL · null0 = IS NULL หรือ '0' · gt5 = ค่าเกิน 5 (GCS-V ลงผิด)
 * ============================================================ */
const nmOf = (t, c, n) => ({ lt: t, lc: c, ln: n });
const FILL_RULES = [
  { key: 'acdt', label: 'วันเวลาเกิดเหตุ', col: 'accident_datetime', val: 'วันที่+เวลามารับบริการ', cond: 'null', dt: true },
  { key: 'airway', label: 'ดูแลการหายใจ (AIRWAY)', col: 'accident_airway_type_id', val: '3', cond: 'null', nm: nmOf('accident_airway_type', 'accident_airway_type_id', 'accident_airway_type_name') },
  { key: 'bleed', label: 'ห้ามเลือด (STOPBLEED)', col: 'accident_bleed_type_id', val: '3', cond: 'null', nm: nmOf('accident_bleed_type', 'accident_bleed_type_id', 'accident_bleed_type_name') },
  { key: 'splint', label: 'Splint/Slab (SPLINT)', col: 'accident_splint_type_id', val: '3', cond: 'null', nm: nmOf('accident_splint_type', 'accident_splint_type_id', 'accident_splint_type_name') },
  { key: 'fluid', label: 'ให้น้ำเกลือ (FLUID)', col: 'accident_fluid_type_id', val: '3', cond: 'null', nm: nmOf('accident_fluid_type', 'accident_fluid_type_id', 'accident_fluid_type_name') },
  { key: 'gcsv', label: 'GCS-V ลงเกิน 5', col: 'gcs_v', val: '5', cond: 'gt5' },
  { key: 'visittype', label: 'ประเภทการมา', col: 'visit_type', val: '9', cond: 'null', nm: nmOf('er_nursing_visit_type', 'visit_type', 'visit_name') },
  { key: 'emergency', label: 'ความเร่งด่วน (er_emergency_type)', col: 'er_emergency_type', val: '3', cond: 'null0', er: true, nm: nmOf('er_emergency_type', 'er_emergency_type', 'name') },
  { key: 'vehicle', label: 'ยานพาหนะ (VEHICLE)', col: 'accident_transport_type_id', val: '1', cond: 'null', nm: nmOf('accident_transport_type', 'accident_transport_type_id', 'accident_transport_type_name') },
  { key: 'person', label: 'ประเภทผู้บาดเจ็บ (TRAFFIC)', col: 'accident_person_type_id', val: '1', cond: 'null', nm: nmOf('accident_person_type', 'accident_person_type_id', 'accident_person_type_name') },
  { key: 'aetype', label: 'ประเภทอุบัติเหตุ (AETYPE)', col: 'er_accident_type_id', val: '19', cond: 'null', nm: nmOf('er_accident_type', 'er_accident_type_id', 'er_accident_type_name') },
  { key: 'alcohol', label: 'แอลกอฮอล์ (ALCOHOL)', col: 'accident_alcohol_type_id', val: '9', cond: 'null0', nm: nmOf('accident_alcohol_type', 'accident_alcohol_type_id', 'accident_alcohol_type_name') },
  { key: 'belt', label: 'เข็มขัดนิรภัย (BELT)', col: 'accident_belt_type_id', val: '9', cond: 'null0', nm: nmOf('accident_belt_type', 'accident_belt_type_id', 'accident_belt_type_name') },
  { key: 'drug', label: 'สารเสพติด (NACROTIC_DRUG)', col: 'accident_drug_type_id', val: '9', cond: 'null0', nm: nmOf('accident_drug_type', 'accident_drug_type_id', 'accident_drug_type_name') },
  { key: 'helmet', label: 'หมวกนิรภัย (HELMET)', col: 'accident_helmet_type_id', val: '9', cond: 'null0', nm: nmOf('accident_helmet_type', 'accident_helmet_type_id', 'accident_helmet_type_name') },
  { key: 'cspine', label: 'C-spine', col: 'accident_immo_cs_type_id', val: '9', cond: 'null0', nm: nmOf('accident_immo_cs_type', 'accident_immo_cs_type_id', 'accident_immo_cs_type_name') },
  { key: 'hosptype', label: 'มาจาก', col: 'er_refer_hosptype_id', val: '7', cond: 'null0', nm: nmOf('er_refer_hosptype', 'er_refer_hosptype_id', 'er_refer_hosptype_name') },
  { key: 'sender', label: 'ผู้นำส่ง', col: 'er_refer_sender_id', val: '8', cond: 'null0', nm: nmOf('er_refer_sender', 'er_refer_sender_id', 'er_refer_sender_name') },
  { key: 'place', label: 'สถานที่เกิดเหตุ (AEPLACE)', col: 'accident_place_type_id', val: '111', cond: 'null0', nm: nmOf('accident_place_type', 'accident_place_type_id', 'accident_place_type_name') }
];

/** ค่าที่จะ SET — วันเวลาเกิดเหตุ = ovst.vstdate + ovst.vsttime ของ visit นั้น */
function setExpr(cfg, rule) {
  if (!rule.dt) return "'" + rule.val + "'";
  const ts = cfg.driver === 'postgres'
    ? "(o.vstdate + COALESCE(o.vsttime, TIME '00:00:00'))"
    : "TIMESTAMP(o.vstdate, COALESCE(o.vsttime, '00:00:00'))";
  return '(SELECT ' + ts + ' FROM ovst o WHERE o.vn = er_nursing_detail.vn)';
}

function condSql(rule) {
  const c = rule.col;
  if (rule.cond === 'gt5') return c + " > '5'";
  if (rule.cond === 'null0') return '(' + c + " IS NULL OR " + c + " = '0')";
  return c + ' IS NULL';
}
/** ค่าปัจจุบันเข้าเงื่อนไขต้องเติมหรือไม่ (ไม่มีแถว er_nursing_detail = ว่างทุกช่อง) */
function needFill(rule, v) {
  if (rule.cond === 'gt5') return !g.blank(v) && Number(v) > 5;
  if (g.blank(v)) return true;
  return rule.cond === 'null0' && String(v).trim() === '0';
}

/** รายชื่อที่ข้อมูลอุบัติเหตุยังไม่ครบตามกฎเติมค่า */
async function fillList(cfg, from, to) {
  const dp = g.dateP(cfg);
  const sql = [
    'SELECT e.vn, e.vstdate, e.enter_er_time, o.hn, ' + g.NAME(cfg) + ' AS ptname, COALESCE(pt.name,\'\') AS er_pt_type_name, n.vn AS nd_vn,',
    '  ' + FILL_RULES.map((r) => (r.er ? 'e.' : 'n.') + r.col + ' AS f_' + r.key).join(', '),
    'FROM er_regist e',
    '  JOIN ovst o ON o.vn = e.vn',
    '  LEFT JOIN patient p ON p.hn = o.hn',
    '  LEFT JOIN er_pt_type pt ON pt.er_pt_type = e.er_pt_type',
    '  LEFT JOIN er_nursing_detail n ON n.vn = e.vn',
    'WHERE e.vstdate BETWEEN ' + dp + ' AND ' + dp,
    'ORDER BY e.vstdate DESC, e.enter_er_time DESC LIMIT 5000'
  ].join('\n');
  const rows = await db.query(cfg, sql, [from, to]);
  const out = [];
  for (const r of rows) {
    const cur = {}, need = [];
    FILL_RULES.forEach((rule) => {
      const v = r['f_' + rule.key];
      cur[rule.key] = g.blank(v) ? '' : rule.dt ? g.dt(v).replace('T', ' ') : String(Number(v) === Number(v) ? Number(v) : v).trim();
      if (needFill(rule, v)) need.push(rule.key);
    });
    if (!need.length) continue;
    out.push({ vn: String(r.vn), vstdate: db.ymd(r.vstdate), hn: r.hn, ptname: r.ptname, er_pt_type_name: r.er_pt_type_name,
      nond: g.blank(r.nd_vn), cur, need });
  }
  // ชื่อของค่าที่จะเติม (เช่น 9 · ไม่ทราบ)
  const rules = [];
  for (const rule of FILL_RULES) {
    let name = '';
    if (rule.nm) {
      try {
        const x = await db.query(cfg, 'SELECT ' + rule.nm.ln + ' AS name FROM ' + rule.nm.lt + ' WHERE ' + rule.nm.lc + ' = ? LIMIT 1', [rule.val]);
        if (x.length) name = String(x[0].name || '').trim();
      } catch (e) { /* ไม่มีตาราง */ }
    }
    rules.push({ key: rule.key, label: rule.label, val: rule.val, name, er: !!rule.er });
  }
  return { rules, rows: out, total: rows.length };
}

/** เติมค่าให้ visit ที่เลือก: สร้างแถว er_nursing_detail ที่ยังไม่มี แล้วรันคำสั่ง UPDATE ตามกฎ */
async function fillApply(cfg, vnList) {
  const vns = [...new Set((Array.isArray(vnList) ? vnList : []).map((v) => String(v || '').trim()).filter(Boolean))];
  if (!vns.length) { const e = new Error('ยังไม่ได้เลือกรายชื่อ'); e.status = 400; throw e; }
  if (vns.length > 5000) { const e = new Error('เลือกได้ครั้งละไม่เกิน 5,000 ราย'); e.status = 400; throw e; }
  const counts = {}; FILL_RULES.forEach((r) => { counts[r.key] = 0; });
  let inserted = 0, visits = 0;
  for (let i = 0; i < vns.length; i += 400) {
    const part = vns.slice(i, i + 400);
    const mk = part.map(() => '?').join(',');
    // จำกัดเฉพาะ visit ที่ลงทะเบียน ER จริง
    const er = (await db.query(cfg, 'SELECT vn FROM er_regist WHERE vn IN (' + mk + ')', part)).map((x) => String(x.vn));
    if (!er.length) continue;
    visits += er.length;
    const mk2 = er.map(() => '?').join(',');
    const has = new Set((await db.query(cfg, 'SELECT vn FROM er_nursing_detail WHERE vn IN (' + mk2 + ')', er)).map((x) => String(x.vn)));
    for (const vn of er) {
      if (has.has(vn)) continue;
      await db.execute(cfg, 'INSERT INTO er_nursing_detail (vn) VALUES (?)', [vn]);
      inserted++;
    }
    for (const rule of FILL_RULES) {
      const sql = 'UPDATE ' + (rule.er ? 'er_regist' : 'er_nursing_detail') + ' SET ' + rule.col + ' = ' + setExpr(cfg, rule) +
        ' WHERE ' + condSql(rule) + ' AND vn IN (' + mk2 + ')';
      const r = await db.execute(cfg, sql, er);
      counts[rule.key] += Number(r.affected) || 0;
    }
  }
  return { visits, inserted, counts };
}

async function action(cfg, name, ctx) {
  if (name === 'filllist') return fillList(cfg, String(ctx.from || ''), String(ctx.to || ''));
  if (name === 'fillapply') return fillApply(cfg, ctx.vns);
  const e = new Error('ไม่รู้จักคำสั่ง'); e.status = 400; throw e;
}

module.exports = {
  id: 'er', title: '🚑 ห้องฉุกเฉิน — แฟ้ม ACCIDENT', FIELDS, INFO, LOOKUPS, list, getRow, save, action,
  note: 'ผู้ป่วยที่ลงทะเบียน ER (er_regist) ทุกประเภท ตามวันที่รับบริการ — เอกสาร 43 แฟ้มกำหนดให้ลงครบทุกช่อง ไม่ทราบให้เลือก "ไม่ทราบ"'
};
