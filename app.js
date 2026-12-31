/* =====================================================================
   Naturub Lab – test results app (web + mobile)            version 2
   Plain JavaScript, no build step. Data: Supabase (or demo mode).
   ===================================================================== */
const CFG = window.APP_CONFIG || {};
const { METHODS, TEMPLATES, LIBRARY, PRESETS, STAGES, EXTRA, GRADES, STAIN } = window.LAB;
const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;
const LOGO = CFG.LOGO || 'icons/logo.png';
const MARK = CFG.MARK || 'icons/mark.png';

const STATUS = {
  received: { label: 'Received', cls: 'st-received' },
  testing: { label: 'Testing', cls: 'st-testing' },
  returned: { label: 'Returned', cls: 'st-returned' },
  submitted: { label: 'Awaiting approval', cls: 'st-submitted' },
  approved: { label: 'Approved', cls: 'st-approved' },
};
const OPEN = ['received', 'testing', 'returned'];
const ROLE_LABEL = { technician: 'Technician', supervisor: 'Lab Supervisor', head: 'Head of Laboratory', admin: 'Administrator' };
const RIGHTS = [
  ['receive', 'Receive samples'], ['enter', 'Enter results'], ['edit_req', 'Edit requirements & tests'], ['delete_req', 'Delete test requests (before submission)'],
  ['submit', 'Submit for approval'], ['approve', 'Approve / return reports'], ['reopen', 'Re-open approved reports'],
  ['formats', 'Create & edit buyer formats'], ['specs', 'Create & edit specifications'], ['reports', 'View summary reports'], ['users', 'Manage users & rights'],
];
const ROLE_RIGHTS = {   // keep in step with role_default() in supabase/schema.sql
  technician: ['receive', 'enter', 'edit_req', 'delete_req'],
  supervisor: ['receive', 'enter', 'edit_req', 'delete_req', 'submit', 'reports', 'specs'],
  head: RIGHTS.map(r => r[0]),   // Head of Laboratory: full access, like the Administrator
  admin: RIGHTS.map(r => r[0]),
};
const KINDS = {
  claim: 'Claim ± tolerance', range: 'Min – Max range', min: 'Minimum value', max: 'Maximum value',
  grade: 'Grey-scale grade', stain: 'Staining (6 fibres)', eval: 'Satisfactory / Not satisfactory',
  pair: 'Two readings (from – to)', hand: 'Hand stretch (from – stretched to, claim ± tol)',
  text: 'Text only (PASS when it matches)', fiber: 'Fiber composition (claim % per fiber)', data: 'Report data only',
};

const S = { user: null, profile: null, people: {}, unsub: null, formats: {}, methods: {}, yarnRefs: [] };

/* ---------------------------- utilities ---------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
const r3 = n => Math.round(n * 1000) / 1000;
const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const fmtDT = d => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = o => JSON.parse(JSON.stringify(o));
const who = id => (id && S.people[id]?.full_name) || '';
const FULL_ACCESS = ['admin', 'head'];
function hasRight(p, r) {
  if (!p || p.active === false) return false;
  if (FULL_ACCESS.includes(p.role)) return true;           // Head of Laboratory and Administrator can do everything
  if (p.rights && r in p.rights) return !!p.rights[r];
  return (ROLE_RIGHTS[p.role] || []).includes(r);
}
const can = r => hasRight(S.profile, r);

function toast(msg, bad) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(t._h); t._h = setTimeout(() => (t.className = 'toast'), 2800);
}
const errMsg = e => e?.message || e?.error_description || String(e);

/* in-page dialog (browser pop-ups are blocked in some places) */
function modal(inner, onOk, onOpen) {
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'modal';
    d.innerHTML = `<div class="mbox">${inner}<div class="actions"><button class="btn" data-x="0">Cancel</button><button class="btn primary" data-x="1">OK</button></div></div>`;
    document.body.appendChild(d); if (onOpen) onOpen(d);
    (d.querySelector('input,select,textarea') || d.querySelector('[data-x="1"]')).focus();
    d.addEventListener('click', e => {
      const x = e.target.dataset?.x;
      if (x === undefined && e.target !== d) return;
      if (x === '1') { const v = onOk ? onOk(d) : true; if (v === undefined) return; d.remove(); res(v); }
      else { d.remove(); res(null); }
    });
  });
}
const ask = (msg, withInput) => modal(`<p>${esc(msg)}</p>${withInput ? '<textarea rows="3"></textarea>' : ''}`,
  d => (withInput ? d.querySelector('textarea').value.trim() || null : true));

function gradeNum(g) {
  if (g === null || g === undefined || g === '') return null;
  const s = String(g).trim();
  if (s.includes('-')) { const [a, b] = s.split('-').map(Number); return (a + b) / 2; }
  return num(s);
}
function gradeLabel(g, dec) {
  const n = gradeNum(g); if (n === null) return '';
  if (dec) return n.toFixed(1);
  return n % 1 ? `${n - 0.5}-${n + 0.5}` : String(n);
}

/* report number: NAE + YY + request letters + day of year + number that day (Egypt time) – same rule as the database */
function cairoDay(dt) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(dt)).split('-').map(Number);
  return { key: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, yy: String(y).slice(2), doy: Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5) };
}
const makeReportNo = (stage, dt, n) => { const c = cairoDay(dt); return `NAE${c.yy}${STAGES[stage]?.code || 'XX'}${String(c.doy).padStart(3, '0')}${String(n).padStart(3, '0')}`; };
const REPORT_NO_RE = /NAE\d{2}[A-Z]{2}\d{6}|NAE[^A-Za-z0-9]{0,3}LAB[^A-Za-z0-9]{0,3}\d{2}[^A-Za-z0-9]{0,3}\d{5}/;

/* ---- due date from the turn-around time (TAT) of the requested tests ----
   Lab hours 07:00–19:00, closed Friday (LAB_TIME). Tests run side by side: the longest normal test sets the time.
   Overnight tests (AATCC water, phenolic yellowing) take one whole day: they start on the receiving day only when received
   before 16:00, and only when the next day is a working day (Thursday → start Saturday, finish Sunday).
   Then 1 hour for administration. Tape setting: same day. */
const LT = () => window.LAB.LAB_TIME;
const isWorkDay = d => !LT().closedDays.includes(d.getDay());
const atHour = (d, h) => { const x = new Date(d); x.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0); return x; };
const nextWorkDay = d => { let x = atHour(d, LT().open); do { x.setDate(x.getDate() + 1); } while (!isWorkDay(x)); return x; };
function workStart(d) {   // the first working moment at or after d
  let x = new Date(d);
  if (!isWorkDay(x) || x >= atHour(x, LT().close)) return nextWorkDay(x);
  if (x < atHour(x, LT().open)) return atHour(x, LT().open);
  return x;
}
function addWorkHours(d, h) {
  let x = workStart(d), left = h * 36e5;
  for (let i = 0; i < 400; i++) {
    const room = atHour(x, LT().close) - x;
    if (left <= room) return new Date(+x + left);
    left -= room; x = nextWorkDay(x);
  }
  return x;
}
// add calendar time, skipping closed days (Friday) completely
function addOpenDays(d, days) {
  let x = new Date(d), left = days * 864e5;
  if (!isWorkDay(x)) { x.setHours(0, 0, 0, 0); while (!isWorkDay(x)) x.setDate(x.getDate() + 1); }
  for (let i = 0; i < 60 && left > 0; i++) {
    const mid = new Date(x); mid.setHours(24, 0, 0, 0);
    const room = mid - x;
    if (left <= room) return new Date(+x + left);
    left -= room; x = mid; while (!isWorkDay(x)) x.setDate(x.getDate() + 1);
  }
  return x;
}
const tatOf = sec => { const m = S.methods?.[sec.code], d = window.LAB.TAT[sec.code];
  return { h: num(m?.tat) ?? d?.h ?? num(sec.tat) ?? 1, overnight: m && m.overnight !== undefined ? !!m.overnight : !!(d?.overnight || sec.overnight), known: !!(m?.tat != null || d) }; };
const fmtDue = d => d ? new Date(d).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
function calcDue(received, stage, sections) {
  const r = new Date(received), notes = [];
  if (STAGES[stage]?.tape) {
    const st = workStart(r), due = atHour(st, LT().close);
    notes.push(`Tape setting – completed the same working day (by ${String(LT().close).padStart(2, '0')}:00).`);
    return { due, notes };
  }
  const list = sections.map(sec => ({ sec, ...tatOf(sec) }));
  const normal = list.filter(x => !x.overnight), night = list.filter(x => x.overnight);
  let end = workStart(r);
  if (normal.length) {
    const big = normal.reduce((p, x) => (x.h > p.h ? x : p));
    end = addWorkHours(r, big.h);
    notes.push(`Tests run side by side – longest: ${big.sec.title} [${big.sec.method || ''}] ${big.h} h → ${fmtDue(end)}`);
  }
  if (night.length) {
    let day = new Date(r);
    if (!isWorkDay(day) || r >= atHour(r, LT().lateAfter)) day = nextWorkDay(day);
    const nextIsWork = x => { const y = new Date(x); y.setDate(y.getDate() + 1); return isWorkDay(y); };
    while (!nextIsWork(day)) day = nextWorkDay(day);
    const sameDay = day.toDateString() === r.toDateString();
    const start = sameDay ? workStart(r) : atHour(day, LT().open);
    const h = Math.max(...night.map(x => x.h));
    let fin = new Date(+start + h * 36e5); fin = workStart(fin);
    notes.push(`Overnight test${night.length > 1 ? 's' : ''} (${night.map(x => x.sec.title + ' [' + (x.sec.method || '') + ']').join(', ')}): start ${fmtDue(start)}, ready ${fmtDue(fin)}`
      + (sameDay ? '' : r >= atHour(r, LT().lateAfter) && isWorkDay(r) ? ' – received after 16:00' : ' – waits for a working day before and after'));
    if (fin > end) end = fin;
  }
  let due = addWorkHours(end, LT().buffer);
  notes.push(`+ ${LT().buffer} h administration → ${fmtDue(due)}`);
  if ((LT().minStages || []).includes(stage) && LT().minDays) {
    const raw = addOpenDays(r, LT().minDays), min = workStart(raw);
    notes.push(`Minimum ${LT().minDays} working days for ${STAGES[stage].label} (Friday not counted): ${fmtDue(raw)}${+min !== +raw ? ' → outside lab hours, next working day ' + fmtDue(min) : ''}`);
    if (min > due) due = min;
  }
  notes.push(`Due ${fmtDue(due)}`);
  return { due, notes };
}
const dueOf = s => (s.due_at ? new Date(s.due_at) : s.due_date ? atHour(new Date(s.due_date), LT().close) : null);
const toLocalInput = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const canDue = () => FULL_ACCESS.includes(S.profile?.role);   // Head of Laboratory / Administrator change due dates

/* ---- fiber composition (AATCC TM20A etc.) ---- */
const FIBER_SYN = { nylon: 'polyamide', polyamide: 'polyamide', pa: 'polyamide', spandex: 'elastane', elastane: 'elastane', elasthane: 'elastane', lycra: 'elastane',
  polyester: 'polyester', pes: 'polyester', pet: 'polyester', rubber: 'elastodiene', elastodiene: 'elastodiene', 'natural rubber': 'elastodiene' };
const fibKey = f => { const k = String(f || '').trim().toLowerCase().replace(/\s+/g, ' '); return FIBER_SYN[k] || k; };
const fibList = v => (Array.isArray(v) ? v : []).filter(c => c && String(c.fiber || '').trim() && num(c.pct) !== null);
const fiberTol = req => `SINGLE FIBER: ${(num(req.single) ?? 0).toFixed(1)}%\nBLENDED FIBER: +/-${(num(req.blend) ?? 3).toFixed(1)}%`;
const sheetReqText = (t, req, dec) => (t.kind === 'fiber' ? fiberTol(req || {}) : reqText(t, req, dec));
const fibText = (v, upper) => fibList(v).map(c => upper ? `${+c.pct}% ${String(c.fiber).toUpperCase()}` : `${+c.pct}% ${c.fiber}`).join(upper ? ' ' : ', ');
function fiberCheck(req, val) {
  const res = fibList(val); if (!res.length) return null;
  const claim = fibList(req.claim); if (!claim.length) return 'DATA';
  const tol = claim.length === 1 ? (num(req.single) ?? 0) : (num(req.blend) ?? 3);   // single fiber 0.0 %, blends ±3.0 %
  const sum = (arr, k) => arr.filter(c => fibKey(c.fiber) === k).reduce((t, c) => t + num(c.pct), 0);
  const keys = new Set([...claim, ...res].map(c => fibKey(c.fiber)));
  for (const k of keys) if (Math.abs(sum(res, k) - sum(claim, k)) > tol + 1e-9) return 'FAIL';
  return 'PASS';
}

/* ---------------------- requirements & verdicts --------------------- */
const widthTol = c => (c < 10 ? 0.5 : c < 50 ? 1.0 : 2.0);
function effTol(req) {
  if (req.auto === 'width') { const c = num(req.claim); return c === null ? null : widthTol(c); }
  return num(req.tol);
}
function limits(row, req) {
  if (!['claim', 'pair', 'hand'].includes(row.kind) || !req) return null;
  const c = num(req.claim), t = effTol(req);
  if (c === null || t === null) return null;
  return req.tolType === '%' ? { min: r3(c * (1 - t / 100)), max: r3(c * (1 + t / 100)) } : { min: r3(c - t), max: r3(c + t) };
}
const sgn1 = (v, u) => (u === '%' ? (num(v) > 0 ? '+' : '') + num(v).toFixed(1) : sgn(v));   // shrinkage style: -5.0% to +5.0%
const sgn = n => (n > 0 ? '+' + n : String(n));

function reqText(row, req, dec) {
  req = req || {};
  const u = row.unit === '%' ? '%' : '';
  let s = '-';
  switch (row.kind) {
    case 'hand': {
      const L = limits(row, req), t = effTol(req);
      return `Claim ${num(req.from) ?? 10} – ${num(req.claim) === null ? '____' : req.claim} ${row.unit || 'cm'} ± ${t === null ? '___' : t + ' ' + (row.unit || 'cm')}` + (L ? `  (stretched ${L.min} – ${L.max})` : '');
    }
    case 'text': return req.text ? `“${req.text}”` + (row.note ? ' – ' + row.note : '') : (row.note || '-');
    case 'fiber': return fiberTol(req) + `\nCLAIM FIBER: ${fibText(req.claim, true) || '____'}`;
    case 'claim': case 'pair': {
      if (row.kind === 'pair' && num(req.claim) === null && num(req.tol) === null) break;
      const t = effTol(req), unitTxt = req.tolType === '%' ? '%' : (row.unit && row.unit !== '%' ? ' ' + row.unit : '');
      const tolTxt = t === null ? (req.auto === 'width' ? 'auto' : '___') : (req.tolType === '%' ? t + '%' : (req.auto === 'width' ? t.toFixed(1) : String(t)) + unitTxt);
      const L = limits(row, req);
      s = `Claim ${num(req.claim) === null ? '____' : req.claim} ± ${tolTxt}` + (L ? `  (Min ${L.min} – Max ${L.max})` : '');
      if (row.kind === 'pair' && req.tolType !== '%' && t !== null && row.unit === 'mm') s += ` [± ${(t / 10).toFixed(1)} cm]`;
      if (req.auto === 'width' && num(req.claim) === null) s += ' · width rule: <10 mm ±0.5, 10–49 ±1.0, ≥50 ±2.0';
      if (req.lock) s += ' · fixed';
      return s;
    }
    case 'range':
      if (num(req.min) !== null || num(req.max) !== null)
        s = `${num(req.min) === null ? '___' : sgn1(req.min, u) + u} to ${num(req.max) === null ? '___' : sgn1(req.max, u) + u}`;
      break;
    case 'min': if (num(req.min) !== null) s = `Min ${req.min}${u}`; break;
    case 'max': if (num(req.max) !== null) s = `Max ${req.max}${u}`; break;
    case 'grade': if (req.min) s = `Min Grade ${gradeLabel(req.min, dec)}`; break;
    case 'stain': if (req.min) s = `Min Grade ${gradeLabel(req.min, dec)} each`; break;
    case 'eval': return row.note || 'Satisfactory';
    case 'data': return row.note || '-';
  }
  return row.note ? (s === '-' ? row.note : `${s} – ${row.note}`) : s;
}

function evaluate(row, req, val) {
  req = req || {};
  switch (row.kind) {
    case 'claim': {
      const v = num(val); if (v === null) return null;
      const L = limits(row, req); if (!L) return 'DATA';
      return v >= L.min && v <= L.max ? 'PASS' : 'FAIL';
    }
    case 'pair': {
      const vs = (Array.isArray(val) ? val : []).map(num).filter(x => x !== null);
      if (!vs.length) return null;
      const L = limits(row, req); if (!L) return 'DATA';
      return vs.every(v => v >= L.min && v <= L.max) ? 'PASS' : 'FAIL';
    }
    case 'hand': {
      const v = num(Array.isArray(val) ? val[1] : null); if (v === null) return null;
      const L = limits(row, req); if (!L) return 'DATA';
      return v >= L.min && v <= L.max ? 'PASS' : 'FAIL';
    }
    case 'fiber': return fiberCheck(req, val);
    case 'text': {
      const v = String(val ?? '').trim(); if (!v) return null;
      const want = String(req.text ?? '').trim(); if (!want) return 'DATA';
      return v.toLowerCase() === want.toLowerCase() ? 'PASS' : 'FAIL';
    }
    case 'range': {
      const v = num(val); if (v === null) return null;
      const a = num(req.min), b = num(req.max);
      if (a === null && b === null) return 'DATA';
      return (a === null || v >= a) && (b === null || v <= b) ? 'PASS' : 'FAIL';
    }
    case 'min': { const v = num(val); if (v === null) return null; const a = num(req.min); return a === null ? 'DATA' : v >= a ? 'PASS' : 'FAIL'; }
    case 'max': { const v = num(val); if (v === null) return null; const a = num(req.max); return a === null ? 'DATA' : v <= a ? 'PASS' : 'FAIL'; }
    case 'grade': { const g = gradeNum(val); if (g === null) return null; const m = gradeNum(req.min); return m === null ? 'DATA' : g >= m ? 'PASS' : 'FAIL'; }
    case 'stain': {
      if (!Array.isArray(val) || val.length < 6 || val.some(x => gradeNum(x) === null)) return null;
      const m = gradeNum(req.min); if (m === null) return 'DATA';
      return val.every(x => gradeNum(x) >= m) ? 'PASS' : 'FAIL';
    }
    case 'eval': return val === 'Satisfactory' ? 'PASS' : val === 'Not satisfactory' ? 'FAIL' : null;
    default: return val === null || val === undefined || String(val).trim() === '' ? null : 'DATA';
  }
}

function valueText(row, val, dec) {
  if (val === null || val === undefined) return '';
  if (row.kind === 'stain') return Array.isArray(val) ? val.map(x => gradeLabel(x, dec) || '__').join(' / ') : '';
  if (row.kind === 'grade') return gradeLabel(val, dec);
  if (row.kind === 'pair') return Array.isArray(val) ? val.filter(x => x !== null && x !== '').join(' – ') : '';
  if (row.kind === 'fiber') return fibText(val);
  if (row.kind === 'hand') return Array.isArray(val) && val[1] != null ? `${val[0] ?? 10} – ${val[1]} ${row.unit || 'cm'}` : '';
  return String(val);
}
const finalVerdict = r => (r ? r.override || r.verdict : null);
function overallOf(rows, R) {
  const v = rows.map(t => finalVerdict(R[t.id]));
  if (!v.length || v.some(x => !x)) return null;
  return v.includes('FAIL') ? 'FAIL' : v.includes('PASS') ? 'PASS' : 'DATA';
}
const allRows = s => s.tests.sections.flatMap(x => x.tests);
function defaultReq(kind) {
  return { claim: { claim: null, tol: null, tolType: '%' }, pair: { claim: null, tol: 20, tolType: 'abs' }, hand: { from: 10, claim: null, tol: 2, tolType: 'abs' }, text: { text: '' }, fiber: { claim: [], single: 0, blend: 3 }, range: { min: null, max: null },
    min: { min: null }, max: { max: null }, grade: { min: '4' }, stain: { min: '4' } }[kind] || {};
}

/* ---- claims from a specification with the same reference no. and buyer ---- */
const normTxt = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
async function findSpec(ref, buyer) {
  if (!normTxt(ref)) return null;
  const all = await API.specs().catch(() => []);
  const hits = all.filter(sp => normTxt(sp.ref_no) === normTxt(ref) && (!normTxt(buyer) || !normTxt(sp.buyer) || normTxt(sp.buyer) === normTxt(buyer)));
  hits.sort((a, b) => (b.status === 'Issued') - (a.status === 'Issued') || String(b.updated_at).localeCompare(String(a.updated_at)));
  return hits[0] || null;
}
const pctIn = name => { const m = /(\d+(?:\.\d+)?)\s*%/.exec(name || ''); return m ? +m[1] : null; };
/* reqOf(test) gives the requirement object to fill; returns what was filled */
function applySpecClaims(sections, spec, reqOf) {
  const d = specData(spec.data), got = new Set(), touched = [];
  const setClaim = (t, v, what) => { if (num(v) === null || t.kind !== 'claim') return; const r = reqOf(t); if (!r) return; r.claim = num(v); got.add(what); touched.push(t.id); };
  sections.forEach(sec => {
    const code = sec.code || '';
    sec.tests.forEach(t => { if (t.kind === 'fiber' && (d.composition || []).length) { const r = reqOf(t); if (r) { r.claim = d.composition.map(c => ({ fiber: c.fiber, pct: num(c.pct) })); got.add('fiber composition'); touched.push(t.id); } } });
    if (code === 'WEIGHT') sec.tests.forEach(t => setClaim(t, d.weight.nominal, 'weight'));
    if (code === 'WIDTH') sec.tests.forEach(t => setClaim(t, d.width.nominal, 'width'));
    if (sec.cat === 'ELONGATION & MODULUS' || sec.cat === 'STRETCHABILITY' || /^(STRETCH|TAPE)/.test(code)) {
      const sl = d.stretch?.lines || [], smod = sl.filter(l => /modulus/i.test(l.name)), sext = sl.find(l => /extension|stretch/i.test(l.name));
      sec.tests.forEach(t => {
        if (/extension|stretch/i.test(t.name)) setClaim(t, sext?.nominal, 'stretch');
        else if (/modulus/i.test(t.name)) {
          const p = pctIn(t.name), m = p !== null ? smod.find(l => pctIn(l.name) === p) : (smod.length === 1 ? smod[0] : null);
          setClaim(t, m?.nominal, 'modulus');
        }
      });
    }
  });
  return { fields: [...got], touched };
}

/* copy a test method into a sample or buyer: unique ids inside it */
function snapMethod(m, used, keepRowIds) {
  const sec = clone(m); delete sec.builtin; delete sec.custom; delete sec.active;
  const base = String(m.code || m.id || 'm').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  let id = base, n = 2; while (used.has(id)) id = base + '_' + n++;
  used.add(id); sec.id = id; sec.code = m.code || sec.code;
  sec.params = sec.params || [];
  sec.tests = sec.tests.map(t => Object.assign(t, { id: keepRowIds ? t.id.split('__').pop() : id + '__' + t.id.split('__').pop(), method: t.method || sec.method }));
  return sec;
}

/* ------------- shared form pieces: requirement & test details ------- */
function gradeSel(val, attrs, dec) {
  return `<select ${attrs}><option value=""></option>${GRADES.map(g => `<option value="${g}" ${String(val) === g ? 'selected' : ''}>${gradeLabel(g, dec)}</option>`).join('')}</select>`;
}
function reqFields(row, req, a, dec) {
  req = req || {};
  const inp = (f, label, v) => `<label>${label}<input ${a} data-f="${f}" inputmode="decimal" value="${esc(v ?? '')}"></label>`;
  switch (row.kind) {
    case 'claim': case 'pair':
      return inp('claim', 'Claim / mid value' + (row.unit ? ` (${esc(row.unit)})` : ''), req.claim)
        + `<label>± Tolerance${req.lock ? ' (fixed)' : ''}<input ${a} data-f="tol" inputmode="decimal" value="${esc(req.auto === 'width' ? (effTol(req) ?? '') : req.tol ?? '')}" ${req.auto === 'width' || req.lock ? 'disabled' : ''}></label>`
        + `<label>Tolerance in<select ${a} data-f="tolType" ${req.lock ? 'disabled' : ''}><option value="%" ${req.tolType === '%' ? 'selected' : ''}>% of claim</option><option value="abs" ${req.tolType !== '%' ? 'selected' : ''}>${esc(row.unit && row.unit !== '%' ? row.unit : 'units')}</option></select></label>`
        + (row.id === 'width' || req.auto === 'width' || /width/i.test(row.name) ? `<label class="chk inline"><input type="checkbox" ${a} data-f="auto" ${req.auto === 'width' ? 'checked' : ''}> Auto width tolerance</label>` : '');
    case 'hand': return inp('from', 'From (relaxed, ' + esc(row.unit || 'cm') + ')', req.from ?? 10) + inp('claim', 'Stretched to – claim (' + esc(row.unit || 'cm') + ')', req.claim)
        + inp('tol', '± Tolerance (' + esc(row.unit || 'cm') + ')', req.tol);
    case 'text': return `<label class="span2">Required text (result must match)<input ${a} data-f="text" value="${esc(req.text ?? '')}" placeholder="e.g. No change"></label>`;
    case 'fiber': {
      const tols = inp('single', 'Single fiber ± (%)', req.single ?? 0) + inp('blend', 'Blended fibers ± (%)', req.blend ?? 3);
      return tols + '<p class="muted small span2">Default: single fiber 0.0 %, blended fibers +/-3.0 %. The claim fiber is entered on each sample.</p>';
    }
    case 'range': return inp('min', 'Min', req.min) + inp('max', 'Max', req.max);
    case 'min': return inp('min', 'Min', req.min);
    case 'max': return inp('max', 'Max', req.max);
    case 'grade': case 'stain': return `<label>Min grade${gradeSel(req.min, `${a} data-f="min"`, dec)}</label>`;
    default: return '';
  }
}
function defFields(row, a) {
  return `<label class="span2">Test name<input ${a} data-d="name" value="${esc(row.name)}"></label>
    <label>Method<input ${a} data-d="method" value="${esc(row.method)}"></label>
    <label>Unit<input ${a} data-d="unit" value="${esc(row.unit)}"></label>
    <label class="span2">Result type<select ${a} data-d="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${row.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="span2">Requirement note (optional)<input ${a} data-d="note" value="${esc(row.note || '')}"></label>`;
}

/* "+ Add test" picker: presets, library or a custom test */
async function pickTest(section) {
  const opts = PRESETS.map((g, gi) => `<optgroup label="${esc(g.group)}">${g.items.map((it, ii) => `<option value="p${gi}_${ii}">${esc(it.label)}</option>`).join('')}</optgroup>`).join('')
    + `<optgroup label="Test library">${LIBRARY.tests.map((t, i) => `<option value="l${i}">${esc(t.name)} [${esc(t.method)}]</option>`).join('')}</optgroup>`
    + `<optgroup label="Your own"><option value="custom">Custom test…</option></optgroup>`;
  const html = `<h3>Add a test to ${esc(section.title)}</h3>
    <label>Choose<select id="pk">${opts}</select></label>
    <label id="pkask" hidden><span></span><input id="pkn"></label>
    <div id="pkc" class="grid2" hidden>
      <label class="span2">Test name<input id="cn"></label><label>Method<input id="cm" value="${esc(section.method || '')}"></label>
      <label>Unit<input id="cu"></label>
      <label class="span2">Result type<select id="ck">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    </div>`;
  const p = modal(html, d => {
    const v = d.querySelector('#pk').value;
    if (v === 'custom') {
      const name = d.querySelector('#cn').value.trim(); if (!name) { d.querySelector('#cn').focus(); return undefined; }
      const kind = d.querySelector('#ck').value;
      return { id: uid(), name, method: d.querySelector('#cm').value, unit: d.querySelector('#cu').value, kind, req: defaultReq(kind) };
    }
    if (v[0] === 'l') { const t = clone(LIBRARY.tests[+v.slice(1)]); t.id = uid(); return t; }
    const [gi, ii] = v.slice(1).split('_').map(Number), it = PRESETS[gi].items[ii];
    const n = d.querySelector('#pkn').value.trim();
    if (it.ask && !n) { d.querySelector('#pkn').focus(); return undefined; }
    const row = clone(it.row); row.id = uid(); row.name = row.name.replace('{n}', n); row.method = row.method || section.method || '';
    return row;
  });
  const d = $$('.modal').pop(), sel = $('#pk', d);
  const upd = () => {
    const v = sel.value, it = v[0] === 'p' ? PRESETS[+v.slice(1).split('_')[0]].items[+v.split('_')[1]] : null;
    $('#pkask', d).hidden = !it?.ask; if (it?.ask) $('#pkask span', d).textContent = it.ask;
    $('#pkc', d).hidden = v !== 'custom';
  };
  sel.onchange = upd; upd();
  return p;
}

/* ------------------------------ data ------------------------------- */
let sb = null;
const API = DEMO ? demoApi() : supaApi();
const LIST_COLS = 'id,due_at,due_reason,report_no,retest_of,retest_of_id,stage,sample_type,template_code,buyer_name,customer_name,job_po,reference_no,machine_no,sample_req_no,item_description,color,priority,due_date,status,overall,summary,received_at,received_by,tested_at,tested_by,approved_at,approved_by';

function supaApi() {
  const one = ({ data, error }) => { if (error) throw error; return data; };
  return {
    async init() {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      // a password-reset link brings "type=recovery" in the address
      if (/type=recovery/.test(location.hash + location.search)) S.recovery = true;
      sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
      // listen before the session is read, so the PASSWORD_RECOVERY signal is not missed
      sb.auth.onAuthStateChange(ev => {
        if (ev === 'PASSWORD_RECOVERY') S.recovery = true;
        if (ev === 'SIGNED_OUT' && S.user) { S.user = null; viewLogin(); }
      });
      const { data } = await sb.auth.getSession();
      if (S.recovery && /access_token|type=recovery/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
      return data.session?.user || null;
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        const m = error.message || '';
        if (/invalid login/i.test(m)) throw new Error('E-mail or password is not correct. Check Caps Lock, or ask the administrator to set a new password for you (Users & rights → Set password).');
        if (/not confirmed/i.test(m)) throw new Error('This e-mail is not confirmed yet. The administrator can confirm it by setting a password for you (Users & rights → Set password), or in Supabase.');
        if (/rate limit|too many/i.test(m)) throw new Error('Too many tries. Wait a few minutes and try again.');
        throw error;
      }
      return data.user;
    },
    async deleteRequest(id, reason) {
      const { data, error } = await sb.rpc('delete_request', { p_id: id, p_reason: reason }); if (error) throw error;
      const paths = (data || []).filter(Boolean); if (paths.length) await sb.storage.from('specimens').remove(paths);
    },
    async getSetting(k) { const { data } = await sb.from('lab_settings').select('value').eq('key', k).maybeSingle(); return data ? data.value : null; },
    async setSetting(k, v) { return one(await sb.from('lab_settings').upsert({ key: k, value: v, updated_at: new Date().toISOString() }).select().single()); },
    async resultsFor(ids) { const out = []; for (let i = 0; i < ids.length; i += 100) { const { data, error } = await sb.from('test_results').select('sample_id,test_id,verdict,override').in('sample_id', ids.slice(i, i + 100)); if (error) throw error; out.push(...(data || [])); } return out; },
    async testsFor(ids) { const out = []; for (let i = 0; i < ids.length; i += 100) { const { data, error } = await sb.from('samples').select('id,tests').in('id', ids.slice(i, i + 100)); if (error) throw error; out.push(...(data || [])); } return out; },
    async deletedRequests() { const { data } = await sb.from('deleted_requests').select('*').order('deleted_at', { ascending: false }).limit(100); return data || []; },
    async uploadSignature(uid, blob) {
      const path = `signatures/${uid}-${Date.now()}.png`;
      const { error } = await sb.storage.from('specimens').upload(path, blob, { contentType: 'image/png' }); if (error) throw error;
      return path;
    },
    async setUserPassword(id, password) { const { error } = await sb.rpc('admin_set_password', { p_user: id, p_password: password }); if (error) throw error; },
    async userLogins() { const { data, error } = await sb.rpc('user_logins'); if (error) return {}; return Object.fromEntries((data || []).map(r => [r.id, r])); },
    async adminClear(what) {
      // remove the stored photos first, then the records
      const rows = what === 'reports' ? one(await sb.from('samples').select('photos')) : one(await sb.from('specifications').select('images'));
      const paths = rows.flatMap(r => (what === 'reports' ? r.photos : (r.images || []).map(i => i.path)) || []).filter(Boolean);
      for (let i = 0; i < paths.length; i += 100) await sb.storage.from('specimens').remove(paths.slice(i, i + 100));
      const { data, error } = await sb.rpc('admin_clear', { p_what: what }); if (error) throw error; return data;
    },
    async signOut() { await sb.auth.signOut(); },
    async resetPassword(email) { const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname }); if (error) throw error; },
    async updatePassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; },
    async profiles() { return one(await sb.from('profiles').select('*').order('full_name')); },
    async updateProfile(id, patch) { return one(await sb.from('profiles').update(patch).eq('id', id).select().single()); },
    async formats() { return one(await sb.from('buyer_formats').select('*')); },
    async saveFormat(f) { return one(await sb.from('buyer_formats').upsert(f).select().single()); },
    async deleteFormat(code) { one(await sb.from('buyer_formats').delete().eq('code', code)); },
    async methods() { return one(await sb.from('test_methods').select('*')); },
    async yarnRefs() { return one(await sb.from('yarn_refs').select('*').order('code')); },
    async saveYarnRef(r) { return one(await sb.from('yarn_refs').upsert(r).select().single()); },
    async deleteYarnRef(id) { one(await sb.from('yarn_refs').delete().eq('id', id)); },
    async specs() { return one(await sb.from('specifications').select('id,ref_no,description,buyer,status,data,created_at,created_by,updated_at').order('updated_at', { ascending: false })); },
    async getSpec(id) { return one(await sb.from('specifications').select('*').eq('id', id).single()); },
    async saveSpec(o) { return one(await sb.from('specifications').upsert({ ...o, updated_at: new Date().toISOString() }).select().single()); },
    async deleteSpec(id) { one(await sb.from('specifications').delete().eq('id', id)); },
    async saveMethod(m) { return one(await sb.from('test_methods').upsert(m).select().single()); },
    async deleteMethod(code) { one(await sb.from('test_methods').delete().eq('code', code)); },
    async listSamples(since) {
      let q = sb.from('samples').select(LIST_COLS).order('received_at', { ascending: false });
      q = since ? q.gte('received_at', since) : q.limit(500);
      return one(await q);
    },
    async getSample(id) { return one(await sb.from('samples').select('*').eq('id', id).single()); },
    async createSample(o) { return one(await sb.from('samples').insert(o).select().single()); },
    async updateSample(id, patch) { return one(await sb.from('samples').update(patch).eq('id', id).select().single()); },
    async results(id) { return one(await sb.from('test_results').select('*').eq('sample_id', id)); },
    async saveResult(r) { return one(await sb.from('test_results').upsert(r).select().single()); },
    async deleteResult(id, tid) { one(await sb.from('test_results').delete().eq('sample_id', id).eq('test_id', tid)); },
    async events(id) { return one(await sb.from('sample_events').select('*').eq('sample_id', id).order('created_at')); },
    async addEvent(sample_id, action, note) { await sb.from('sample_events').insert({ sample_id, action, note }); },
    async uploadPhoto(id, blob) {
      const path = `${id}/${Date.now()}.jpg`;
      const { error } = await sb.storage.from('specimens').upload(path, blob, { contentType: 'image/jpeg' });
      if (error) throw error; return path;
    },
    async photoUrls(paths) {
      if (!paths.length) return {};
      const { data } = await sb.storage.from('specimens').createSignedUrls(paths, 3600);
      return Object.fromEntries((data || []).map(d => [d.path, d.signedUrl]));
    },
    async removePhoto(path) { await sb.storage.from('specimens').remove([path]); },
    subscribe(cb) { const ch = sb.channel('samples-live').on('postgres_changes', { event: '*', schema: 'public', table: 'samples' }, cb).subscribe(); return () => sb.removeChannel(ch); },
    onAuth() { },
  };
}

function demoApi() {
  const KEY = 'naturub_lab_demo_v4';
  let mem = null;
  const load = () => { if (mem) return mem; try { mem = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* blocked */ } return (mem = mem || { samples: [], results: {}, events: [], formats: {}, methods: {}, people: null, seq: 0 }); };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* blocked */ } };
  const db = load();
  if (!db.people) db.people = Object.fromEntries(Object.entries(ROLE_LABEL).map(([k, v]) => ['demo-' + k, { id: 'demo-' + k, full_name: { technician: 'Ahmed Hassan', supervisor: 'Mona Adel', head: 'Dr. Karim Fathy', admin: 'Lab Administrator' }[k], role: k, active: true, rights: null }]));
  let me = null;
  try { me = JSON.parse(sessionStorage.getItem('naturub_demo_user')); } catch (e) { /* ignore */ }
  const api = {
    async init() { return me; },
    async signIn(role) { me = { id: 'demo-' + role }; try { sessionStorage.setItem('naturub_demo_user', JSON.stringify(me)); } catch (e) { /* ignore */ } return me; },
    async signOut() { me = null; try { sessionStorage.removeItem('naturub_demo_user'); } catch (e) { /* ignore */ } },
    async profiles() { return clone(Object.values(load().people)); },
    async updateProfile(id, patch) { Object.assign(load().people[id], patch); save(); return clone(load().people[id]); },
    async formats() { return clone(Object.values(load().formats)); },
    async saveFormat(f) { load().formats[f.code] = Object.assign({ updated_at: new Date().toISOString() }, f); save(); return f; },
    async deleteFormat(code) { delete load().formats[code]; save(); },
    async methods() { return clone(Object.values(load().methods || {})); },
    async yarnRefs() { const d = load(); if (!d.yarns) { d.yarns = window.LAB.YARN_SEED.map(y => ({ id: uid(), active: true, ...y })); save(); } return clone(d.yarns); },
    async saveYarnRef(r) { const d = load(); d.yarns = d.yarns || []; if (!r.id) r = { id: uid(), active: true, ...r }; const i = d.yarns.findIndex(x => x.id === r.id); if (i > -1) d.yarns[i] = { ...d.yarns[i], ...r }; else d.yarns.push(r); save(); return clone(r); },
    async deleteYarnRef(id) { const d = load(); d.yarns = (d.yarns || []).filter(x => x.id !== id); save(); },
    async specs() { const d = load(); if (!d.specs) { d.specs = seedSpecs(d); save(); } return clone(d.specs).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))); },
    async getSpec(id) { const s = (load().specs || []).find(x => x.id === id); if (!s) throw new Error('Not found'); return clone(s); },
    async saveSpec(o) { const d = load(); d.specs = d.specs || []; const now = new Date().toISOString(); let s = o.id && d.specs.find(x => x.id === o.id);
      if (s) Object.assign(s, o, { updated_at: now }); else { s = { id: uid(), created_at: now, created_by: me?.id, ...o, updated_at: now }; d.specs.push(s); } save(); return clone(s); },
    async deleteSpec(id) { const d = load(); d.specs = (d.specs || []).filter(x => x.id !== id); save(); },
    async saveMethod(m) { (load().methods = load().methods || {})[m.code] = Object.assign({ updated_at: new Date().toISOString() }, m); save(); return m; },
    async deleteMethod(code) { delete load().methods[code]; save(); },
    async listSamples(since) { return clone(load().samples).filter(s => !since || s.received_at >= since).sort((a, b) => b.received_at.localeCompare(a.received_at)); },
    async getSample(id) { const s = load().samples.find(x => x.id === id); if (!s) throw new Error('Not found'); return clone(s); },
    async createSample(o) {
      const d = load(), now = o.received_at || new Date().toISOString(), day = cairoDay(now).key;
      d.counters = d.counters || {}; d.counters[day] = (d.counters[day] || 0) + 1;
      const s = Object.assign({ id: uid(), report_no: makeReportNo(o.stage, now, d.counters[day]),
        status: 'received', photos: [], params: {}, received_by: me?.id, received_at: now }, o);
      d.samples.push(s); save(); return clone(s);
    },
    async updateSample(id, patch) {
      const s = load().samples.find(x => x.id === id);
      if (s.status === 'approved' && !can('reopen')) throw new Error('Report is approved and locked');
      const okAt = (v, min) => (v && new Date(v) <= new Date(Date.now() + 5 * 60e3) && (!min || new Date(v) >= new Date(+new Date(min) - 60e3)) ? v : new Date().toISOString());
      if (patch.status === 'submitted' && s.status !== 'submitted') { patch.tested_by = me.id; patch.tested_at = okAt(patch.tested_at, s.received_at); }
      if (patch.status === 'approved' && s.status !== 'approved') { patch.approved_by = me.id; patch.approved_at = okAt(patch.approved_at, patch.tested_at || s.tested_at || s.received_at); }
      const openNow = ['received', 'testing', 'returned'].includes(s.status);
      if ((['tested_at', 'approved_at'].some(k => k in patch && patch[k] !== s[k]) || ('received_at' in patch && patch.received_at !== s.received_at && !openNow)) && !patch.status && !FULL_ACCESS.includes(S.profile?.role)) throw new Error('Only the Head of Laboratory or the Administrator can correct dates');
      if ('received_at' in patch && openNow && cairoDay(patch.received_at).key !== cairoDay(s.received_at).key) {   // new day → new report number
        const d = load(), day = cairoDay(patch.received_at).key; d.counters = d.counters || {}; d.counters[day] = (d.counters[day] || 0) + 1;
        patch.report_no = makeReportNo(patch.stage || s.stage, patch.received_at, d.counters[day]);
      }
      Object.assign(s, patch, { updated_at: new Date().toISOString() }); save(); return clone(s);
    },
    async results(id) { return clone(Object.values(load().results[id] || {})); },
    async saveResult(r) {
      const d = load(), s = d.samples.find(x => x.id === r.sample_id);
      if ((s.status === 'approved' && !can('reopen')) || (s.status === 'submitted' && !can('approve') && !can('reopen'))) throw new Error('Results are locked: the report is ' + s.status);
      (d.results[r.sample_id] = d.results[r.sample_id] || {})[r.test_id] = Object.assign({}, r, { updated_by: me?.id, updated_at: new Date().toISOString() });
      save(); return r;
    },
    async deleteResult(id, tid) { const d = load(); if (d.results[id]) delete d.results[id][tid]; save(); },
    async events(id) { return clone(load().events.filter(e => e.sample_id === id)); },
    async addEvent(sample_id, action, note) { load().events.push({ sample_id, action, note, user_id: me?.id, created_at: new Date().toISOString() }); save(); },
    async uploadPhoto(id, blob) { return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); }); },
    async photoUrls(paths) { return Object.fromEntries(paths.map(p => [p, p])); },
    async removePhoto() { },
    subscribe() { return () => { }; },
    onAuth() { },
    async setUserPassword() { },
    async deleteRequest(id, reason) {
      const d = load(), s = d.samples.find(x => x.id === id);
      if (!can('delete_req')) throw new Error('You do not have the right to delete test requests');
      if (!OPEN.includes(s.status)) throw new Error(`Report ${s.report_no} is already submitted or approved and cannot be deleted`);
      (d.deleted = d.deleted || []).unshift({ report_no: s.report_no, stage: s.stage, reference_no: s.reference_no, buyer_name: s.buyer_name, item_description: s.item_description, status: s.status, reason, deleted_by: me?.id, deleted_at: new Date().toISOString() });
      d.samples = d.samples.filter(x => x.id !== id); delete d.results[id]; d.events = d.events.filter(e => e.sample_id !== id); save();
    },
    async deletedRequests() { return clone(load().deleted || []); },
    async getSetting(k) { return clone((load().settings || {})[k] ?? null); },
    async setSetting(k, v) { const d = load(); (d.settings = d.settings || {})[k] = clone(v); save(); return v; },
    async resultsFor(ids) { const d = load(); return clone(ids.flatMap(id => Object.values(d.results[id] || {}).map(r => ({ ...r, sample_id: id })))); },
    async testsFor(ids) { const d = load(); return clone(d.samples.filter(s => ids.includes(s.id)).map(s => ({ id: s.id, tests: s.tests }))); },
    async uploadSignature(uid, blob) { return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); }); },
    async adminClear(what) { const d = load(); let n;
      if (what === 'reports') { n = d.samples.length; d.samples = []; d.results = {}; d.events = []; d.counters = {}; d.cleared = true; }
      else { n = (d.specs || []).length; d.specs = []; }
      save(); return n; },
    async userLogins() { return {}; },
    hasData() { return load().samples.length > 0; },
    wasCleared() { return !!load().cleared; },
    seed() { seedDemo(load()); save(); },
  };
  return api;
}

/* demo only: about 60 days of realistic samples so reports have data */
function seedDemo(d) {
  const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
  const items = ['25 mm knitted elastic, black', '32 mm woven elastic, white', '12 mm picot elastic, nude', '40 mm waistband, navy', '8 mm strap elastic, pink', '18 mm plush back, grey', '55 mm jacquard waistband, red'];
  const codes = ['AATCC', 'PVH_CK', 'WALMART', 'PENTI', 'VS', 'ISO', 'POLO'];
  const ppl = Object.keys(d.people);
  const sup = 'demo-supervisor', head = 'demo-head';
  const valFor = (t, req, bad) => {
    switch (t.kind) {
      case 'hand': { req.claim = 20; const v = r3(bad ? 23.5 : 20 + rnd(-1.5, 1.5)); return [10, v]; }
      case 'text': return req.text || 'OK';
      case 'claim': case 'pair': {
        const base = { weight: 12, width: 25, ext: 160, picks: 30, hand: 120 }[t.id.split('__').pop()] ?? (t.unit === 'lbs' ? 3 : t.unit === 'g/m' ? 12 : t.unit === 'mm' ? 25 : 100);
        req.claim = base; const L = limits(t, req) || { min: base * 0.9, max: base * 1.1 };
        const mid = (L.min + L.max) / 2, span = (L.max - L.min) / 2;
        const v = r3(bad ? L.max + span * 0.3 : mid + rnd(-0.7, 0.7) * span);
        return t.kind === 'pair' ? [r3(v - span * 0.4), r3(v + span * 0.2)] : v;
      }
      case 'range': return r3(bad ? (num(req.min) ?? -5) - 1.2 : rnd(num(req.min) ?? -2, num(req.max) ?? 1) * 0.6);
      case 'min': return r3(bad ? (num(req.min) ?? 80) - 4 : (num(req.min) ?? 85) + rnd(1, 9));
      case 'max': return r3((num(req.max) ?? 5) - 1);
      case 'grade': return bad ? '3' : pick(['4', '4-5', '4-5', '5']);
      case 'stain': return Array(6).fill(0).map(() => (bad ? pick(['3', '3-4']) : pick(['4-5', '5', '4-5'])));
      case 'eval': return bad ? 'Not satisfactory' : 'Satisfactory';
      default: return r3(rnd(20, 60));
    }
  };
  const stages = Object.keys(STAGES);
  for (let i = 0; i < 64; i++) {
    const days = Math.floor(Math.pow(Math.random(), 1.3) * 60);
    const rec = new Date(Date.now() - days * 864e5 - rnd(0, 8) * 36e5);
    const stage = pick(stages), tape = STAGES[stage].tape, fmtCode = tape ? 'TAPE' : pick(codes);
    const f = tape ? { label: 'Tape Setting', buyer: '', testedBy: 'Laboratory Supervisor', style: 'tape', sections: METHODS.filter(m => m.code === (Math.random() < 0.7 ? 'TAPE_ASTM' : 'TAPE_ISO')) } : TEMPLATES[fmtCode];
    const used = new Set();
    const sections = (STAGES[stage].extra ? [...f.sections.filter(x => ['WEIGHT', 'HAND'].includes(x.code)), METHODS.find(m => m.code === 'STRETCH_ASTM')] : f.sections).map(m => snapMethod(m, used));
    const s = {
      id: uid(), report_no: '',
      stage, sample_type: STAGES[stage].type, template_code: fmtCode, buyer_name: f.buyer || pick(['Decathlon', 'H&M', 'Inditex']), customer_name: STAGES[stage].extra ? null : pick(['Delta Garments', 'Nile Apparel', 'Ismailia Knit', 'Canal Textiles']),
      job_po: STAGES[stage].job === 'none' ? '' : 'PO-' + (4400 + i), reference_no: 'REF-' + (900 + i), machine_no: STAGES[stage].machine ? 'M-' + (1 + (i % 14)) : null, sample_req_no: STAGES[stage].sreq ? 'SR-2026-' + String(140 + i).padStart(4, '0') : null, item_description: pick(items), color: '',
      priority: Math.random() < 0.15 ? 'Urgent' : 'Normal', due_date: null, notes: '', params: {}, photos: [],
      tests: { sections, testedBy: f.testedBy, gradeDecimal: !!f.gradeDecimal, style: f.style || '', formatLabel: f.label },
      received_by: pick(ppl), received_at: rec.toISOString(), status: 'received',
    };
    const age = days;
    const stageDone = age > 3 ? 'approved' : age > 1 ? pick(['approved', 'submitted', 'testing']) : pick(['testing', 'received']);
    const badTests = Math.random() < 0.22 ? 1 + Math.floor(Math.random() * 2) : 0;
    const rows = sections.flatMap(x => x.tests), res = {};
    if (stageDone !== 'received') {
      const badIdx = new Set(Array(badTests).fill(0).map(() => Math.floor(Math.random() * rows.length)));
      rows.forEach((t, ix) => {
        if (stageDone === 'testing' && ix > rows.length / 2) return;
        const req = clone(t.req || {}); const value = valFor(t, req, badIdx.has(ix));
        res[t.id] = { sample_id: s.id, test_id: t.id, req, value, verdict: evaluate(t, req, value), override: null, comment: '', updated_by: s.received_by, updated_at: rec.toISOString() };
      });
    }
    s.status = stageDone;
    if (['submitted', 'approved'].includes(stageDone)) {
      const ov = overallOf(rows, res); s.overall = ov; s.summary = summaryOf(sections, res);
      s.tested_by = sup; s.tested_at = new Date(rec.getTime() + rnd(4, 30) * 36e5).toISOString();
      if (stageDone === 'approved') { s.approved_by = head; s.approved_at = new Date(new Date(s.tested_at).getTime() + rnd(1, 20) * 36e5).toISOString(); }
    }
    d.samples.push(s); d.results[s.id] = res;
    d.events.push({ sample_id: s.id, action: 'Received', note: STAGES[stage].label, user_id: s.received_by, created_at: s.received_at });
  }
  // report numbers in the order received, counting per day
  d.counters = {};
  [...d.samples].sort((x, y) => x.received_at.localeCompare(y.received_at)).forEach(s => {
    if (s.report_no) return; const k = cairoDay(s.received_at).key; d.counters[k] = (d.counters[k] || 0) + 1; s.report_no = makeReportNo(s.stage, s.received_at, d.counters[k]);
  });
}
function seedSpecs(d) {
  if (!d.yarns) d.yarns = window.LAB.YARN_SEED.map(y => ({ id: uid(), active: true, ...y }));
  const cs = d.yarns.find(y => y.code === 'ECN001661'), now = new Date().toISOString();
  const base = specDefault();
  return [
    { id: uid(), ref_no: 'EKD001261', description: '6mm Knitted Elastic', buyer: 'Polo', status: 'Issued', created_at: now, updated_at: now, images: [],
      data: { ...base, construction: 'Knitted', width: { nominal: 6, tol: null, auto: true }, weight: { nominal: 1.587, tol: 5 }, picks: '32',
        modulus: { method: 'ASTM D 4964', load: '3.3', unit: 'lbf', tol: 25, points: [{ at: 30, nominal: 0.202 }, { at: 50, nominal: 0.322 }, { at: 70, nominal: 0.447 }] },
        extension: { method: 'ASTM D 4964', nominal: 176.5, tol: 10, tolType: '%' },
        yarns: [{ role: 'Warp', desc: '70D Stretch Nylon Raw White', material: 'Nylon', weight: 0.48 }, { role: 'Weft', desc: '70D 2 Ply Stretch Nylon Raw White', material: 'Nylon', weight: 0.679 }, { role: 'Elastane', desc: '840D Spandex', material: 'Spandex', weight: 0.428 }],
        composition: [{ fiber: 'Nylon', pct: 73 }, { fiber: 'Spandex', pct: 27 }],
        warp: '70D Stretch Nylon Raw White', weft: '70D 2 Ply Stretch Nylon Raw White', elastane: '840D Spandex', joints: 'Lay Form : 3 joints for 100 Mtr',
        fastness: 'ISO Standard', shrinkMethod: 'AATCC 135', shrinkage: '-5.0%', finishing: 'None', date: '2026-11-10' } },
    { id: uid(), ref_no: 'EJG002843', description: '30mm Jacquard Elastic', buyer: '', status: 'Issued', created_at: now, updated_at: now, images: [],
      data: { ...base, construction: 'Jacquard', width: { nominal: 30, tol: null, auto: true }, weight: { nominal: 19.044, tol: 5 }, picks: '68',
        modulus: { method: 'ISO 20932-3', load: '5.35', unit: 'kgf', tol: 25, points: [{ at: 40, nominal: 0.527 }] },
        extension: { method: 'ISO 20932-3', nominal: 126.33, tol: 20, tolType: 'abs' },
        yarns: [{ role: 'Warp', desc: '70D 2 Ply High Bulk Polyester Navy', material: 'Polyester', weight: 6 }, { role: 'Warp', desc: '70D 2 Ply High Bulk Polyester Grey', material: 'Polyester', weight: 6 },
          { role: 'Weft', desc: '75D AI Polyester Blue', material: 'Polyester', weight: 3.536 }, { role: 'Elastane', desc: '560D Covered Spandex', material: cs ? 'ref:' + cs.id : 'Spandex', weight: 3.508 }],
        composition: [{ fiber: 'Polyester', pct: 93 }, { fiber: 'Spandex', pct: 7 }],
        warp: '70D 2 Ply High Bulk Polyester Navy\n70D 2 Ply High Bulk Polyester Grey', weft: '75D AI Polyester Blue', elastane: '560D Covered Spandex', joints: 'Festone 5%',
        fastness: 'ISO Standards', shrinkMethod: 'ISO 6330-5N', shrinkage: 'Max 5.0%', finishing: 'Jacquard > Water Finish',
        logo: [{ label: 'Logo Repeat Length', value: '115mm ± 10%' }, { label: 'Logo Length', value: '60mm ± 10%' }], date: '2026-12-06' } },
  ];
}
/* verdict of each test method on a report: FAIL if any line fails, PASS if lines pass, DATA if only data */
function methodVerdicts(sections, R) {
  return sections.map(sec => { const vs = sec.tests.map(t => finalVerdict(R[t.id])).filter(Boolean);
    return { code: sec.code || '', title: sec.title, method: sec.method || '', v: vs.includes('FAIL') ? 'FAIL' : vs.includes('PASS') ? 'PASS' : vs.length ? 'DATA' : null }; });
}
/* test groups for the summary report (Summary reports → Test groups) */
const DEFAULT_TEST_GROUPS = [
  { name: 'Stretch & Recovery', codes: ['STRETCH_ASTM', 'STRETCH_ISO', 'STRETCH_LTD06', 'TAPE_ASTM', 'TAPE_ISO'] },
  { name: 'Dimensional stability & Shrinkage', codes: ['LAUNDER_AATCC135', 'LAUNDER_ISO6330', 'APPEAR_AATCC143'] },
];
async function loadTestGroups() { try { const g = await API.getSetting('test_groups'); return Array.isArray(g) ? g : clone(DEFAULT_TEST_GROUPS); } catch (e) { return clone(DEFAULT_TEST_GROUPS); } }
async function editTestGroups(groups) {
  let G = clone(groups);
  const all = m => m.active !== false;
  const html = () => `<h3>Test groups for the summary report</h3>
    <p class="muted small">Make a group, give it a name and tick the test methods that belong to it. The summary report counts how many of these tests passed or failed.</p>
    <div id="tgl">${G.map((g, gi) => `<section class="card tg"><div class="row-between"><label class="grow">Group name<input data-gn="${gi}" value="${esc(g.name)}"></label><button type="button" class="link bad" data-gdel="${gi}">Delete group</button></div>
      <div class="mlist">${methodChecklist('tg' + gi, all, m => g.codes.includes(m.code))}</div></section>`).join('')}</div>
    <button type="button" class="btn" id="tgadd">+ Add group</button>`;
  const res = await modal(`<div class="tgmodal">${html()}</div>`, d => {
    const box = d.querySelector('.tgmodal');
    return G.map((g, gi) => ({ name: (box.querySelector(`[data-gn="${gi}"]`)?.value || '').trim() || 'Group ' + (gi + 1), codes: [...box.querySelectorAll(`input[name=tg${gi}]:checked`)].map(x => x.value) }));
  }, d => {
    const box = d.querySelector('.tgmodal');
    const read = () => { G = G.map((g, gi) => ({ name: box.querySelector(`[data-gn="${gi}"]`)?.value ?? g.name, codes: [...box.querySelectorAll(`input[name=tg${gi}]:checked`)].map(x => x.value) })); };
    box.addEventListener('click', e => {
      if (e.target.id === 'tgadd') { read(); G.push({ name: 'New group', codes: [] }); box.innerHTML = html(); }
      const del = e.target.closest('[data-gdel]'); if (del) { read(); G.splice(+del.dataset.gdel, 1); box.innerHTML = html(); }
    });
  });
  if (!res) return null;
  await API.setSetting('test_groups', res); toast('Test groups saved'); return res;
}
async function groupStats(list, groups) {
  const done = list.filter(s => ['submitted', 'approved'].includes(s.status));
  const old = done.filter(s => !Array.isArray(s.summary?.methods)).map(s => s.id);   // reports submitted before version 20
  const per = {};
  done.forEach(s => { if (Array.isArray(s.summary?.methods)) per[s.id] = s.summary.methods; });
  if (old.length) {
    const [tests, res] = await Promise.all([API.testsFor(old), API.resultsFor(old)]);
    const R = {}; res.forEach(r => ((R[r.sample_id] = R[r.sample_id] || {})[r.test_id] = r));
    tests.forEach(t => (per[t.id] = methodVerdicts(t.tests?.sections || [], R[t.id] || {})));
  }
  // methods that are in no group are reported one by one (merged by test method, whatever name a buyer format gives them)
  const inGroup = new Set(groups.flatMap(g => g.codes));
  const loose = {};
  Object.values(per).forEach(ms => ms.forEach(m => { const k = m.code || 'title:' + m.title; if (m.code && inGroup.has(m.code)) return;
    if (!loose[k]) { const cm = S.methods[m.code]; loose[k] = { name: cm ? `${cm.title} [${cm.method}]` : m.title + (m.method ? ` [${m.method}]` : ''), codes: m.code ? [m.code] : [], key: k, loose: true }; } }));
  const all = [...groups.map(g => ({ ...g, key: 'g:' + g.name })), ...Object.values(loose).sort((x, y) => x.name.localeCompare(y.name))];
  return all.map(g => {
    const st = { name: g.name, codes: g.codes, loose: !!g.loose, tests: 0, pass: 0, fail: 0, data: 0, reports: 0, methods: {} };
    const match = m => (g.loose ? (m.code ? g.codes.includes(m.code) : g.key === 'title:' + m.title) : g.codes.includes(m.code));
    done.forEach(s => { let hit = false;
      (per[s.id] || []).forEach(m => { if (!match(m) || !m.v) return; hit = true; st.tests++; st[m.v.toLowerCase()]++;
        const k = m.title + (m.method ? ' [' + m.method + ']' : ''), x = st.methods[k] = st.methods[k] || { tests: 0, pass: 0, fail: 0, data: 0 }; x.tests++; x[m.v.toLowerCase()]++; });
      if (hit) st.reports++; });
    return st;
  });
}

function summaryOf(sections, R) {
  const rows = sections.flatMap(sec => sec.tests.map(t => ({ t, label: sec.title + (sec.tests.length > 1 || t.name !== sec.title ? ' – ' + t.name : '') })));
  const v = rows.map(x => finalVerdict(R[x.t.id]));
  return { total: rows.length, pass: v.filter(x => x === 'PASS').length, fail: v.filter(x => x === 'FAIL').length, data: v.filter(x => x === 'DATA').length,
    fails: rows.filter(x => finalVerdict(R[x.t.id]) === 'FAIL').map(x => x.label), methods: methodVerdicts(sections, R) };
}

/* --------------------------- buyer formats -------------------------- */
async function loadFormats() {
  const [rows, mrows] = await Promise.all([API.formats().catch(() => []), API.methods().catch(() => [])]);
  const F = {};
  Object.entries(TEMPLATES).forEach(([k, t]) => (F[k] = Object.assign(clone(t), { code: k, builtin: true, active: true })));
  rows.forEach(r => (F[r.code] = Object.assign({}, r.data, { code: r.code, label: r.label, active: r.active !== false, custom: true, builtin: !!TEMPLATES[r.code] })));
  S.formats = F;
  const Mx = {};
  METHODS.forEach(m => (Mx[m.code] = Object.assign(clone(m), { builtin: true, active: true })));
  mrows.forEach(r => (Mx[r.code] = Object.assign({}, r.data, { code: r.code, title: r.data.title || r.name, active: r.active !== false, custom: true, builtin: METHODS.some(m => m.code === r.code) })));
  S.methods = Mx;
}

/* ----------------------------- routing ----------------------------- */
const routes = [
  [/^#?\/?$/, viewDashboard],
  [/^#\/new$/, () => viewReceive()],
  [/^#\/new\/retest\/([\w-]+)$/, id => viewReceive(id)],
  [/^#\/s\/([\w-]+)$/, viewSample],
  [/^#\/r\/([\w-]+)$/, viewReport],
  [/^#\/reports$/, viewReports],
  [/^#\/formats$/, viewFormats],
  [/^#\/format\/([\w-]+)$/, viewFormatEdit],
  [/^#\/methods$/, viewMethods],
  [/^#\/groups$/, viewGroups],
  [/^#\/method\/([\w-]+)$/, viewMethodEdit],
  [/^#\/users$/, viewUsers],
  [/^#\/account$/, viewAccount],
  [/^#\/help$/, viewHelp],
  [/^#\/joints$/, viewJoints],
  [/^#\/specs$/, viewSpecs],
  [/^#\/spec\/([\w-]+)$/, viewSpecEdit],
  [/^#\/specp\/([\w-]+)$/, viewSpecPrint],
  [/^#\/yarns$/, viewYarns],
];
async function router() {
  if (S.unsub) { S.unsub(); S.unsub = null; }
  if (!S.user) return viewLogin();
  const h = location.hash || '#/';
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) { window.scrollTo(0, 0); setNav(h); const ap = $('#app'); if (ap) ap.oninput = ap.onchange = ap.onclick = null; try { await fn(...m.slice(1)); } catch (e) { console.error(e); page(`<div class="card bad">${esc(errMsg(e))}</div>`); } return; }
  }
  location.hash = '#/';
}
function setNav(h) {
  const key = h.startsWith('#/s/') || h.startsWith('#/r/') ? '#/' : h.startsWith('#/format') ? '#/formats' : h.startsWith('#/method') ? '#/methods' : /^#\/(spec|yarns)/.test(h) ? '#/specs' : h;
  $$('.nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === key));
}

const ICON = {
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-5-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9"/>',
};
const ic = n => `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">${ICON[n]}</svg>`;

function shell() {
  const items = [
    ['#/', 'list', 'Samples', true, ''],
    ['#/new', 'plus', 'Receive sample', can('receive'), ''],
    ['#/reports', 'chart', 'Reports', can('reports'), ''],
    ['#/specs', 'ruler', 'Specifications', true, 'wide-only'],
    ['#/formats', 'doc', 'Buyers', can('formats'), 'wide-only'],
    ['#/methods', 'flask', 'Test methods', can('formats'), 'wide-only'],
    ['#/groups', 'layers', 'Test groups', can('reports'), 'wide-only'],
    ['#/users', 'users', 'Users & rights', can('users'), 'wide-only'],
    ['#/help', 'help', 'Help', true, ''],
  ].filter(x => x[3]);
  const ini = (S.profile?.full_name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  document.body.innerHTML = `
  <div class="layout">
    <aside class="side">
      <a href="#/" class="brand"><img src="${esc(MARK)}" alt=""><span><b>NATURUB</b><small>Laboratory</small></span></a>
      <nav class="nav">
        <span class="navlbl wide-only">Menu</span>
        ${items.map(([h, i, l, , c]) => `<a href="${h}" class="${c}">${ic(i)}<span>${l}</span></a>`).join('')}
        <a href="#/account" class="narrow-only">${ic('user')}<span>More</span></a>
      </nav>
      <a href="#/account" class="me wide-only"><span class="av">${esc(ini)}</span><span><b>${esc(S.profile?.full_name || '')}</b><small>${esc(ROLE_LABEL[S.profile?.role] || '')}</small></span></a>
    </aside>
    <div class="main">
      ${DEMO ? '<div class="demo">Demo mode – data stays in this browser only. Add your Supabase keys in config.js to go live.</div>' : ''}
      <header class="mtop"><a href="#/" class="brand"><img src="${esc(MARK)}" alt=""><span><b>NATURUB</b><small>Laboratory</small></span></a><a href="#/account" class="av">${esc(ini)}</a></header>
      <main id="app"></main>
    </div>
  </div>
  <div id="toast" class="toast"></div>`;
}
// keep = true when an editor redraws itself: its handlers must stay attached
const page = (html, keep) => { const a = $('#app'); if (!keep) a.oninput = a.onchange = a.onclick = null; a.innerHTML = html; };

/* ------------------------------ login ------------------------------ */
function viewLogin() {
  document.body.innerHTML = `
  <div class="login">
    <div class="login-art"><div class="stripes"><i></i><i></i><i></i></div></div>
    <div class="login-card">
      <img src="${esc(LOGO)}" alt="Naturub" class="login-logo">
      <h1>Laboratory Test Results</h1>
      <p class="muted">${esc(CFG.COMPANY || '')}</p>
      ${DEMO ? `
        <p class="muted small">Demo – choose a role to try the app.</p>
        <div class="roles">${Object.entries(ROLE_LABEL).map(([k, v]) => `<button class="btn" data-role="${k}">${v}</button>`).join('')}</div>`
      : `
        <form id="lf">
          <label>E-mail<input name="email" type="email" autocomplete="username" required></label>
          <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
          <button class="btn primary wide">Sign in</button>
          <button type="button" class="link" id="forgot">Forgot password?</button>
        </form>`}
      <div id="lerr" class="err"></div>
    </div>
  </div><div id="toast" class="toast"></div>`;
  if (DEMO) {
    $$('[data-role]').forEach(b => b.onclick = async () => { S.user = await API.signIn(b.dataset.role); await afterLogin(); });
  } else {
    $('#lf').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      try { S.user = await API.signIn(f.get('email'), f.get('password')); await afterLogin(); }
      catch (er) { $('#lerr').textContent = errMsg(er); }
    };
    $('#forgot').onclick = async () => {
      const em = $('[name=email]').value; if (!em) return ($('#lerr').textContent = 'Type your e-mail first');
      try {
        await API.resetPassword(em);
        $('#lerr').innerHTML = '<span class="okmsg">If this e-mail has an account, a reset link is on its way. Open it on this device. No e-mail after 5 minutes (check spam)? Ask the administrator to set a new password for you – it is quicker.</span>';
      } catch (er) { $('#lerr').textContent = /rate limit/i.test(errMsg(er)) ? 'Too many reset e-mails were sent in the last hour. Ask the administrator to set a new password for you.' : errMsg(er); }
    };
  }
}

/* opened from a password-reset e-mail */
function viewSetPassword() {
  document.body.innerHTML = `<div class="login"><div class="login-art"><div class="stripes"><i></i><i></i><i></i></div></div>
    <div class="login-card"><img src="${esc(LOGO)}" alt="Naturub" class="login-logo"><h1>Set a new password</h1>
      <form id="spf"><label>New password (at least 6 characters)<input name="p1" type="password" autocomplete="new-password" minlength="6" required></label>
        <label>Type it again<input name="p2" type="password" autocomplete="new-password" minlength="6" required></label>
        <button class="btn primary wide">Save password and continue</button></form><div id="lerr" class="err"></div></div></div><div id="toast" class="toast"></div>`;
  $('#spf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    if (f.get('p1') !== f.get('p2')) { $('#lerr').textContent = 'The two passwords are not the same.'; return; }
    try { await API.updatePassword(f.get('p1')); S.recovery = false; toast('Password saved'); await afterLogin(); }
    catch (er) { $('#lerr').textContent = errMsg(er); }
  };
}

async function afterLogin() {
  const people = await API.profiles();
  S.people = Object.fromEntries(people.map(p => [p.id, p]));
  S.profile = S.people[S.user.id];
  if (!S.profile || S.profile.active === false) { await API.signOut(); S.user = null; viewLogin(); $('#lerr').textContent = 'Your account is not active. Ask the lab administrator.'; return; }
  if (DEMO && !API.hasData() && !API.wasCleared()) API.seed();
  await loadFormats();
  F.tab = can('approve') ? 'submitted' : 'open';
  shell(); router();
}

/* ---------------------------- dashboard ---------------------------- */
const F = { tab: 'open', stage: '', q: '' };
async function viewDashboard() {
  if (S.unsub) { S.unsub(); S.unsub = null; }
  page('<div class="loading">Loading…</div>');
  const list = await API.listSamples();
  const today = new Date().toDateString();
  const k = {
    today: list.filter(s => new Date(s.received_at).toDateString() === today).length,
    open: list.filter(s => OPEN.includes(s.status)).length,
    submitted: list.filter(s => s.status === 'submitted').length,
    approved: list.filter(s => s.status === 'approved' && s.approved_at && new Date(s.approved_at).getMonth() === new Date().getMonth() && new Date(s.approved_at).getFullYear() === new Date().getFullYear()).length,
  };
  const tabs = { open: 'Open', submitted: 'Awaiting approval', approved: 'Approved', all: 'All' };
  const stageCount = Object.fromEntries(Object.keys(STAGES).map(st => [st, list.filter(s => s.stage === st && OPEN.includes(s.status)).length]));
  const draw = () => {
    const q = F.q.trim().toLowerCase();
    const rows = list.filter(s =>
      (F.tab === 'all' || (F.tab === 'open' ? OPEN.includes(s.status) : s.status === F.tab)) &&
      (!F.stage || s.stage === F.stage) &&
      (!q || [s.report_no, s.retest_of, s.sample_req_no, s.job_po, s.reference_no, s.machine_no, s.item_description, s.buyer_name, s.customer_name, s.color].join(' ').toLowerCase().includes(q)));
    $('#list').innerHTML = rows.length ? rows.slice(0, 200).map(card).join('') : '<div class="empty">No samples here.</div>';
    $('#cnt').textContent = rows.length + ' sample' + (rows.length === 1 ? '' : 's');
    $$('[data-stage]').forEach(b => b.classList.toggle('on', b.dataset.stage === F.stage));
  };
  page(`
    <div class="hello"><div><h1>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc((S.profile.full_name || '').split(' ').find(w => !/^(dr|mr|mrs|ms|eng)\.?$/i.test(w)) || '')}</h1>
      <p class="muted">${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
      ${can('receive') ? `<a class="btn primary" href="#/new">${ic('plus')} Receive sample</a>` : ''}</div>
    <div class="kpis">
      <div class="kpi"><span class="kdot b"></span><b>${k.today}</b><span>Received today</span></div>
      <div class="kpi"><span class="kdot t"></span><b>${k.open}</b><span>Open / in testing</span></div>
      <div class="kpi"><span class="kdot w"></span><b>${k.submitted}</b><span>Awaiting approval</span></div>
      <div class="kpi"><span class="kdot g"></span><b>${k.approved}</b><span>Approved this month</span></div>
    </div>
    <div class="stagebar">${Object.entries(STAGES).map(([st, v]) => `<button data-stage="${st}" class="stg stage-${st}"><b>${stageCount[st]}</b><span>${v.label}</span></button>`).join('')}</div>
    <div class="toolbar">
      <div class="tabs">${Object.entries(tabs).map(([k2, v]) => `<button data-tab="${k2}" class="${F.tab === k2 ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="filters">
        <input id="fq" type="search" placeholder="Search report no, PO, reference, item, buyer…" value="${esc(F.q)}">
        <div class="fbtns"><button class="btn" id="csv">CSV</button><button class="btn" id="xls">${ic('doc')} Excel</button></div>
      </div>
    </div>
    <div class="row-between"><span class="muted small" id="cnt"></span>${F.stage ? '<button class="link" id="clrst">Show all stages</button>' : ''}</div>
    <div id="list" class="list"></div>`);
  $$('[data-tab]').forEach(b => b.onclick = () => { F.tab = b.dataset.tab; $$('[data-tab]').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $$('[data-stage]').forEach(b => b.onclick = () => { F.stage = F.stage === b.dataset.stage ? '' : b.dataset.stage; viewDashboard(); });
  $('#clrst') && ($('#clrst').onclick = () => { F.stage = ''; viewDashboard(); });
  $('#fq').oninput = e => { F.q = e.target.value; draw(); };
  $('#csv').onclick = () => downloadCsv(`lab-samples-${new Date().toISOString().slice(0, 10)}.csv`, sampleCsvRows(list));
  $('#xls').onclick = () => downloadXlsx(`lab-samples-${new Date().toISOString().slice(0, 10)}.xlsx`, [{ name: 'Samples', rows: sampleXlRows(list) }]);
  draw();
  S.unsub = API.subscribe(() => { if ((location.hash || '#/') === '#/') viewDashboard(); });
}

function card(s) {
  const st = STATUS[s.status];
  const late = dueOf(s) && OPEN.includes(s.status) && dueOf(s) < new Date();
  return `<a class="scard sl-${s.stage}" href="#/s/${s.id}">
    <div class="row-between"><b class="rno">${esc(s.report_no)}</b><span class="badge ${st.cls}">${st.label}</span></div>
    <div class="sub">${esc(s.item_description || '')}</div>
    <div class="chips"><span class="chip stage-${s.stage}">${esc(STAGES[s.stage]?.label)}</span>
      <span class="chip">${esc(s.buyer_name || S.formats[s.template_code]?.label || '')}</span>
      ${s.priority === 'Urgent' ? '<span class="chip urgent">Urgent</span>' : ''}
      ${late ? '<span class="chip urgent">Overdue</span>' : ''}
      ${s.overall ? `<span class="v v-${s.overall}">${s.overall}</span>` : ''}</div>
    <div class="muted small">${s.retest_of ? '<b class="rtag">Retest of ' + esc(s.retest_of) + '</b> · ' : ''}${s.job_po ? 'Job ' + esc(s.job_po) + ' · ' : ''}${s.reference_no ? 'Ref ' + esc(s.reference_no) + ' · ' : ''}${s.sample_req_no ? 'Request ' + esc(s.sample_req_no) + ' · ' : ''}${s.machine_no ? 'Machine ' + esc(s.machine_no) + ' · ' : ''}${fmtDT(s.received_at)}${dueOf(s) ? ' · Due ' + fmtDue(dueOf(s)) : ''}</div>
  </a>`;
}

function sampleCsvRows(list) {
  const cols = ['report_no', 'retest_of', 'sample_req_no', 'stage', 'sample_type', 'buyer_name', 'customer_name', 'job_po', 'reference_no', 'machine_no', 'item_description', 'color', 'priority', 'due_date', 'status', 'overall', 'received_at', 'tested_at', 'approved_at'];
  return [cols, ...list.map(s => cols.map(c => (c === 'stage' ? STAGES[s.stage]?.label : s[c])))];
}
function downloadCsv(name, rows) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = rows.map(r => r.map(q).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

/* ------------------------- receive a sample ------------------------ */
function viewReceive(retestId) {
  if (!can('receive')) { location.hash = '#/'; return; }
  const fmts = Object.values(S.formats).filter(f => f.active !== false && !f.stage);
  page(`
  <h1>Receive sample</h1>
  <form id="rf" class="form">
    <section class="card">
      <h2 class="step"><span>0</span>New test or retest?</h2>
      <div class="stages"><label class="stagebtn"><input type="radio" name="kind" value="new" checked><span>New test</span></label><label class="stagebtn"><input type="radio" name="kind" value="retest"><span>Retest of a previous report</span></label></div>
      <div id="rtwrap" hidden>
        <div class="grid2"><label class="span2">Find the previous report (job no., reference, report no., buyer)<input id="rtq" type="search" placeholder="e.g. JOB-77 or NAE26PR354004"></label></div>
        <div id="rtlist" class="mlist"></div>
        <div id="rtsel"></div>
      </div>
      <div id="rthint"></div>
    </section>
    <section class="card">
      <h2 class="step"><span>1</span>Received from</h2>
      <div class="stages">${Object.entries(STAGES).map(([k, v], i) => `<label class="stagebtn"><input type="radio" name="stage" value="${k}" ${i === 0 ? 'checked' : ''}><span class="stage-${k}">${v.label}</span></label>`).join('')}</div>
    </section>
    <section class="card">
      <h2 class="step"><span>2</span>Sample details</h2>
      <div class="grid2">
        <label>Sample / Production<select name="sample_type"><option>Sample</option><option>Production</option></select></label>
        <label id="fmtwrap">Buyer<select name="template_code">${fmts.map(f => `<option value="${esc(f.code)}">${esc(f.label)}</option>`).join('')}</select></label>
        <label>Buyer name<input name="buyer_name"></label>
        <label id="custwrap">Customer name<input name="customer_name"></label>
        <label id="jobwrap">Job / PO number <em class="reqstar" id="jobstar">*</em><input name="job_po"></label>
        <label id="refwrap">Reference / Format no. <em class="reqstar" id="refstar">*</em><input name="reference_no"></label>
        <label id="sreqwrap">Sample request no. <em class="reqstar">*</em><input name="sample_req_no" placeholder="e.g. SR-2026-0153"></label>
        <label id="machwrap">Machine number <em class="reqstar">*</em><input name="machine_no" placeholder="e.g. M-12"></label>
        <label class="span2">Item description<input name="item_description" required placeholder="e.g. 25 mm knitted elastic, black"></label>
        <label>Color<input name="color"></label>
        <label>Priority<select name="priority"><option>Normal</option><option>Urgent</option></select></label>
        <label>Received date &amp; time<input name="received_at" type="datetime-local" required></label>
        <label class="span2">Notes<textarea name="notes" rows="2"></textarea></label>
      </div>
      <p class="muted small">Received earlier? Pick the earlier date and time – the report number and due date follow that date.</p>
    </section>
    <section class="card" id="duecard">
      <h2 class="step"><span>4</span>Due date (from the testing TAT)</h2>
      <div class="duebox"><b id="duetxt">—</b><span class="muted small" id="duesub"></span></div>
      <details class="extra"><summary>How it was calculated</summary><ul id="duenotes" class="small"></ul></details>
      ${canDue() ? `<div class="grid2 mt"><label>Change due date (Head of Laboratory / Administrator)<input name="due_override" type="datetime-local"></label>
        <label>TAT extension reason <em class="reqstar">*</em><input name="due_reason" placeholder="required when the due date is changed"></label></div>` : ''}
    </section>
    <section class="card">
      <div class="row-between"><h2 class="step"><span>3</span>Test methods requested</h2><span class="pill" id="tcount"></span></div>
      <p class="hint" id="thint"></p>
      <div id="tpick"></div>
      <details class="extra" id="xwrap"><summary>+ Add more test methods</summary><div id="xpick"></div></details>
    </section>
    <div class="actions"><a class="btn" href="#/">Cancel</a><button class="btn primary">Save & start testing</button></div>
  </form>`);
  const f = $('#rf');
  $('#tpick').closest('section').after($('#duecard'));
  const nowLocal = toLocalInput(new Date());
  f.received_at.value = nowLocal; f.received_at.max = nowLocal;
  const curStage = () => f.querySelector('[name=stage]:checked').value;
  /* ---- retest: link to a previous report ---- */
  let prev = null, prevFails = null, allSamples = null;
  const samplesOnce = async () => (allSamples = allSamples || (await API.listSamples()));
  const isRetest = () => f.querySelector('[name=kind]:checked').value === 'retest';
  const rtRow = s => `<label class="chk mchk"><input type="radio" name="rtpick" value="${s.id}" ${prev?.id === s.id ? 'checked' : ''}><span><b>${esc(s.report_no)}</b> ${s.overall ? `<span class="v v-${s.overall}">${s.overall}</span>` : ''} · ${esc(s.job_po ? 'Job ' + s.job_po : s.reference_no || '')} · ${esc(s.buyer_name || '')}<br><small class="muted">${esc(s.item_description || '')} · ${esc(STAGES[s.stage]?.label || '')} · ${esc(STATUS[s.status]?.label || s.status)} · ${fmtDate(s.received_at)}</small></span></label>`;
  const drawRtList = async () => {
    const q = $('#rtq').value.trim().toLowerCase(), list = await samplesOnce();
    const hits = list.filter(s => !q || [s.report_no, s.job_po, s.reference_no, s.buyer_name, s.item_description, s.sample_req_no].join(' ').toLowerCase().includes(q)).slice(0, 25);
    $('#rtlist').innerHTML = hits.map(rtRow).join('') || '<p class="muted">No report found.</p>';
  };
  const setVal = (n, v) => { if (f.elements[n] && v != null) f.elements[n].value = v; };
  const choosePrev = async id => {
    prev = await API.getSample(id);
    const res = await API.results(id);
    prevFails = new Set(res.filter(r => finalVerdict(r) === 'FAIL').map(r => r.test_id));
    f.querySelector(`[name=stage][value="${prev.stage}"]`).checked = true;
    if (S.formats[prev.template_code] && f.template_code.querySelector(`option[value="${prev.template_code}"]`)) f.template_code.value = prev.template_code;
    drawStage();
    ['buyer_name', 'customer_name', 'job_po', 'reference_no', 'sample_req_no', 'machine_no', 'item_description', 'color', 'sample_type'].forEach(k => setVal(k, prev[k]));
    $('#rtsel').innerHTML = `<div class="alert info">Retest of <b>${esc(prev.report_no)}</b>${prev.overall ? ` (${prev.overall})` : ''}. The new report gets its own number and shows “Retest of ${esc(prev.report_no)}”.</div>
      <div class="checks"><b class="catlbl full">Tests for the retest</b>
        <label class="chk mchk"><input type="radio" name="rtmode" value="all" ${prevFails.size ? '' : 'checked'}><span><b>Same tests as ${esc(prev.report_no)}</b><br><small class="muted">${(prev.tests?.sections || []).length} test methods, same requirements and test names</small></span></label>
        <label class="chk mchk"><input type="radio" name="rtmode" value="fail" ${prevFails.size ? 'checked' : 'disabled'}><span><b>Only the failed tests</b><br><small class="muted">${prevFails.size ? prevFails.size + ' failed result' + (prevFails.size > 1 ? 's' : '') : 'no failed results in that report'}</small></span></label>
        <label class="chk mchk"><input type="radio" name="rtmode" value="choose"><span><b>Choose test methods below</b><br><small class="muted">as for a new test</small></span></label></div>`;
    drawMode();
  };
  const drawMode = () => {
    const m = isRetest() && prev ? (f.querySelector('[name=rtmode]:checked')?.value || 'all') : 'choose';
    $('#tpick').closest('section').classList.toggle('dim', m !== 'choose');
    $('#thint').textContent = m === 'all' ? `The tests of ${prev.report_no} are used (results are not copied). Choose “Choose test methods below” to change them.` : m === 'fail' ? `Only the failed tests of ${prev.report_no} are used.` : $('#thint').dataset.txt || $('#thint').textContent;
    upd();
  };
  const drawKind = async () => {
    const r = isRetest(); $('#rtwrap').hidden = !r; $('#rthint').hidden = r;
    if (r) await drawRtList(); else { prev = null; $('#rtsel').innerHTML = ''; }
    drawMode();
  };
  $$('[name=kind]', f).forEach(x => (x.onchange = drawKind));
  $('#rtq').oninput = drawRtList;
  f.addEventListener('change', e => { if (e.target.name === 'rtpick') choosePrev(e.target.value); if (e.target.name === 'rtmode') drawMode(); });
  // typing a job / reference that was tested before offers a retest
  const suggest = async () => {
    if (isRetest()) return;
    const job = f.job_po.value.trim().toLowerCase(), ref = f.reference_no.value.trim().toLowerCase(); if (!job && !ref) { $('#rthint').innerHTML = ''; return; }
    const hits = (await samplesOnce()).filter(s => (job && (s.job_po || '').toLowerCase() === job) || (!job && ref && (s.reference_no || '').toLowerCase() === ref)).slice(0, 5);
    $('#rthint').innerHTML = hits.length ? `<div class="alert info">${job ? 'Job ' + esc(f.job_po.value) : 'Reference ' + esc(f.reference_no.value)} was tested before: ${hits.map(s => `<button type="button" class="link" data-rt="${s.id}">${esc(s.report_no)}${s.overall ? ' (' + s.overall + ')' : ''}</button>`).join(', ')}. Click a report to receive this as a retest.</div>` : '';
  };
  f.job_po.addEventListener('change', suggest); f.reference_no.addEventListener('change', suggest);
  $('#rthint').onclick = async e => { const b = e.target.closest('[data-rt]'); if (!b) return; f.querySelector('[name=kind][value=retest]').checked = true; await drawKind(); await choosePrev(b.dataset.rt); $('#rtlist').innerHTML = rtRow(prev); };
  const lines = mLines;
  // the buyer's own version of a method (its requirements), else the catalogue one
  const fromBuyer = t => code => t.sections.find(x => x.code === code) || S.methods[code];
  const drawTests = () => {
    const st = STAGES[curStage()];
    if (st.tape) {
      $('#thint').textContent = 'Tape setting: Weight per meter and Hand stretch are ticked by default. Choose the stretch & recovery method (tolerance fixed for every buyer – ASTM D4964 ±5% of the claim, ISO 20932 ±10 from the claim), then add any other test methods requested.';
      const tm = Object.values(S.methods).filter(m => m.stage === 'tape_setting' && m.active !== false);
      const card = (m, input) => `<label class="chk mchk">${input}<span><b>${esc(m.title)}</b> <small>[${esc(m.method)}]</small><br><small class="muted">${esc(reqText(m.tests[0], m.tests[0].req, false))}</small></span></label>`;
      $('#tpick').innerHTML = `<div class="checks"><b class="catlbl full">Default tests</b>
        ${EXTRA.mandatory.map(c => S.methods[c]).filter(Boolean).map(m => card(m, `<input type="checkbox" name="td" value="${esc(m.code)}" checked>`)).join('')}
        <b class="catlbl full">Stretch &amp; recovery – choose the method</b>
        ${tm.map((m, i) => card(m, `<input type="radio" name="sr" value="${esc(m.code)}" ${i ? '' : 'checked'}>`)).join('')}
        <label class="chk mchk"><input type="radio" name="sr" value=""><span><b>Not requested</b></span></label></div>`;
      $('#xwrap').hidden = false; $('#xwrap').open = false;
      $('#xpick').innerHTML = methodChecklist('x', m => !m.stage && !EXTRA.mandatory.includes(m.code) && !EXTRA.stretch.includes(m.code));
    } else if (st.extra) {
      const t = S.formats[f.template_code.value];
      f.buyer_name.value = t.buyer || '';
      $('#thint').textContent = 'Extra duty: Weight per meter and Hand stretch are always tested. Choose the stretch & recovery method, then tick any other test methods in the request.';
      const fb = fromBuyer(t), def = EXTRA.stretch.find(c => t.sections.some(x => x.code === c)) || EXTRA.stretch[0];
      $('#tpick').innerHTML = `<div class="checks"><b class="catlbl full">Always tested</b>
        ${EXTRA.mandatory.map(c => fb(c)).filter(Boolean).map(m => `<label class="chk mchk fixed"><input type="checkbox" checked disabled><span><b>${esc(m.title)}</b> <small>[${esc(m.method)}]</small><br><small class="muted">${esc(reqText(m.tests[0], m.tests[0].req, false))}</small></span></label>`).join('')}
        <b class="catlbl full">Stretch &amp; recovery – choose the method</b>
        ${EXTRA.stretch.map(c => fb(c)).filter(Boolean).map(m => `<label class="chk mchk"><input type="radio" name="sr" value="${esc(m.code)}" ${m.code === def ? 'checked' : ''}><span><b>${esc(m.title)}</b> <small>[${esc(m.method)}]</small><br><small class="muted">${esc(reqText(m.tests[0], m.tests[0].req, false))}</small></span></label>`).join('')}
        <label class="chk mchk"><input type="radio" name="sr" value=""><span><b>Not requested</b></span></label></div>`;
      $('#xwrap').hidden = false;
      $('#xpick').innerHTML = methodChecklist('x', m => !m.stage && !EXTRA.mandatory.includes(m.code) && !EXTRA.stretch.includes(m.code));
      $('#xwrap').open = true;
    } else {
      const t = S.formats[f.template_code.value];
      f.buyer_name.value = t.buyer || '';
      $('#thint').textContent = 'All test methods of this buyer are ticked – untick any that were not requested. “+ Add more test methods” adds others.';
      let prev = '';
      $('#tpick').innerHTML = t.sections.length ? `<div class="checks">${t.sections.map((m, i) => { const head = m.cat && m.cat !== prev ? `<b class="catlbl full">${esc(m.cat)}</b>` : ''; prev = m.cat;
        return head + `<label class="chk mchk"><input type="checkbox" name="t" value="${i}" checked><span><b>${esc(m.title)}</b> <small>[${esc(m.method)}]</small>${lines(m) ? `<br><small class="muted">${lines(m)}</small>` : ''}</span></label>`; }).join('')}</div>`
        : '<p class="muted">This buyer has no fixed test methods – pick them below.</p>';
      $('#xwrap').hidden = false;
      $('#xpick').innerHTML = methodChecklist('x', m => !m.stage);
      $('#xwrap').open = !t.sections.length;
    }
    $('#thint').dataset.txt = $('#thint').textContent;
    upd();
  };
  const drawStage = () => {
    const st = STAGES[curStage()];
    f.sample_type.value = st.type;
    $('#fmtwrap').hidden = !!st.tape;
    if (st.tape) f.buyer_name.value = '';
    $('#jobwrap').hidden = st.job === 'none';
    f.job_po.required = st.job === 'required'; $('#jobstar').hidden = st.job !== 'required';
    f.reference_no.required = st.ref === 'required'; $('#refstar').hidden = st.ref !== 'required';
    $('#custwrap').hidden = !!st.extra;
    $('#machwrap').hidden = !st.machine; f.machine_no.required = !!st.machine;
    $('#sreqwrap').hidden = !st.sreq; f.sample_req_no.required = !!st.sreq;
    drawTests();
  };
  const rtSections = () => {   // the tests copied from the previous report
    const m = isRetest() && prev ? (f.querySelector('[name=rtmode]:checked')?.value || 'all') : 'choose';
    if (m === 'choose') return null;
    const secs = clone(prev.tests?.sections || []);
    return m === 'all' ? secs : secs.map(sc => ({ ...sc, tests: sc.tests.filter(t => prevFails.has(t.id)) })).filter(sc => sc.tests.length);
  };
  let dueCalc = null;
  const chosenSections = () => {
    const rs = rtSections(); if (rs) return rs;
    const st = STAGES[curStage()], fd = new FormData(f);
    const t = st.tape ? null : S.formats[fd.get('template_code')];
    const fb = c => (t && t.sections.find(x => x.code === c)) || S.methods[c];
    return (st.tape ? [...fd.getAll('td'), ...(fd.get('sr') ? [fd.get('sr')] : []), ...fd.getAll('x')].map(c => S.methods[c])
      : st.extra ? [...EXTRA.mandatory.map(fb), ...(fd.get('sr') ? [fb(fd.get('sr'))] : []), ...fd.getAll('x').map(c => S.methods[c])]
      : [...fd.getAll('t').map(i => t.sections[+i]), ...fd.getAll('x').map(c => S.methods[c])]).filter(Boolean);
  };
  const drawDue = () => {
    const rv = f.received_at.value ? new Date(f.received_at.value) : new Date();
    const secs = chosenSections();
    if (!secs.length && !STAGES[curStage()].tape) { dueCalc = null; $('#duetxt').textContent = '—'; $('#duesub').textContent = 'select the test methods'; $('#duenotes').innerHTML = ''; return; }
    dueCalc = calcDue(rv, curStage(), secs);
    const ov = f.due_override?.value;
    $('#duetxt').textContent = fmtDue(ov ? new Date(ov) : dueCalc.due);
    $('#duesub').textContent = ov ? `changed (calculated: ${fmtDue(dueCalc.due)})` : 'calculated automatically';
    $('#duenotes').innerHTML = dueCalc.notes.map(n => `<li>${esc(n)}</li>`).join('');
  };
  const upd = () => { setTimeout(drawDue, 0); const rs = rtSections(); const n = rs ? rs.length : $$('input[name=t]:checked, input[name=x]:checked, input[name=tp]:checked, input[name=td]:checked, input[name=sr]:checked:not([value=""]), .mchk.fixed input', f).length; $('#tcount').textContent = n + ' method' + (n === 1 ? '' : 's') + ' selected'; };
  f.addEventListener('change', e => { if (['t', 'x', 'tp', 'td', 'sr'].includes(e.target.name)) upd(); if (['received_at', 'due_override'].includes(e.target.name)) drawDue(); });
  f.template_code.onchange = drawTests;
  $$('[name=stage]', f).forEach(r => r.onchange = drawStage);
  drawStage();
  if (retestId) { f.querySelector('[name=kind][value=retest]').checked = true; drawKind().then(() => choosePrev(retestId)).then(() => { $('#rtlist').innerHTML = rtRow(prev); }).catch(er => toast(errMsg(er), true)); }

  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f), stage = fd.get('stage'), st = STAGES[stage];
    const t = st.tape ? { code: 'TAPE', label: 'Tape Setting', testedBy: 'Laboratory Supervisor', gradeDecimal: false, style: 'tape', sections: [] } : S.formats[fd.get('template_code')];
    const fb = fromBuyer(t);
    const chosen = st.tape ? [...fd.getAll('td'), ...(fd.get('sr') ? [fd.get('sr')] : []), ...fd.getAll('x')].map(c => S.methods[c]).filter(Boolean)
      : st.extra ? [...EXTRA.mandatory.map(fb), ...(fd.get('sr') ? [fb(fd.get('sr'))] : []), ...fd.getAll('x').map(c => S.methods[c])].filter(Boolean)
      : [...fd.getAll('t').map(i => t.sections[+i]), ...fd.getAll('x').map(c => S.methods[c])];
    if (isRetest() && !prev) return toast('Choose the previous report for this retest', true);
    const recv = f.received_at.value ? new Date(f.received_at.value) : new Date();
    if (recv > new Date(Date.now() + 5 * 60e3)) return toast('The received date cannot be in the future', true);
    const over = f.due_override?.value ? new Date(f.due_override.value) : null, why = (f.due_reason?.value || '').trim();
    if (over && !why) { f.due_reason.focus(); return toast('Enter the TAT extension reason for the changed due date', true); }
    const copied = rtSections();
    if (!copied && !chosen.length) return toast('Select at least one test method', true);
    const used = new Set(), sections = copied || chosen.map(m => snapMethod(m, used));
    if (copied && !sections.length) return toast('No tests to retest', true);
    let specApplied = null;
    const spec = await findSpec(fd.get('reference_no'), fd.get('buyer_name'));
    if (spec) { const r = applySpecClaims(sections, spec, t => (t.req = t.req || {})); if (r.fields.length) specApplied = { id: spec.id, ref_no: spec.ref_no, buyer: spec.buyer || '', status: spec.status, fields: r.fields }; }
    const params = {};
    sections.forEach(s => (s.params || []).forEach(p => { if (p.def) (params[s.id] = params[s.id] || {})[p.key] = p.def; }));
    const btn = f.querySelector('button.primary'); btn.disabled = true;
    try {
      const s = await API.createSample({
        stage, sample_type: fd.get('sample_type'), template_code: t.code,
        buyer_name: fd.get('buyer_name'), customer_name: st.extra ? null : fd.get('customer_name'), job_po: st.job === 'none' ? null : fd.get('job_po'),
        ...(st.machine ? { machine_no: fd.get('machine_no') } : {}),
        ...(st.sreq ? { sample_req_no: fd.get('sample_req_no') } : {}),
        reference_no: fd.get('reference_no'), item_description: fd.get('item_description'), color: fd.get('color'),
        priority: fd.get('priority'), notes: fd.get('notes'),
        ...(() => { const d = over || calcDue(recv, stage, sections).due; return { due_at: d.toISOString(), due_date: toLocalInput(d).slice(0, 10), due_reason: over ? why : null }; })(),
        ...(Math.abs(recv - Date.now()) > 10 * 60e3 ? { received_at: recv.toISOString() } : {}),
        ...(prev ? { retest_of: prev.report_no, retest_of_id: prev.id } : {}),
        tests: { sections, testedBy: t.testedBy, gradeDecimal: !!t.gradeDecimal, style: t.style || '', formatLabel: t.label, specApplied,
          ...(prev ? { retest: { of: prev.report_no, id: prev.id, mode: f.querySelector('[name=rtmode]:checked')?.value || 'all' } } : {}) },
        params: copied ? clone(prev.params || {}) : params,
      });
      await API.addEvent(s.id, prev ? 'Received – retest' : 'Received', st.label + (prev ? ` · retest of ${prev.report_no}` : '') + (specApplied ? ` · claims from specification ${specApplied.ref_no}` : '')
        + (s.received_at && Math.abs(new Date(s.received_at) - Date.now()) > 10 * 60e3 ? ` · received ${fmtDue(s.received_at)} (registered later)` : '') + ` · due ${fmtDue(s.due_at)}` + (s.due_reason ? ` (TAT extension: ${s.due_reason})` : ''));
      if (prev) API.addEvent(prev.id, 'Retest received', `New report ${s.report_no}`).catch(() => { });
      toast('Sample ' + s.report_no + ' received' + (specApplied ? ` – claims (${specApplied.fields.join(', ')}) taken from specification ${specApplied.ref_no}` : ''));
      location.hash = '#/s/' + s.id;
    } catch (er) { toast(errMsg(er), true); btn.disabled = false; }
  };
}

/* ------------------------- test result entry ----------------------- */
async function viewSample(id) {
  page('<div class="loading">Loading…</div>');
  const [s, res, ev] = await Promise.all([API.getSample(id), API.results(id), API.events(id)]);
  const R = Object.fromEntries(res.map(r => [r.test_id, r]));
  const dec = s.tests.gradeDecimal;
  // AATCC methods always use decimal grades (5.0, 4.5, 4.0 …) for every buyer
  const decT = t => !!dec || /AATCC/i.test(t.method || s.tests.sections.find(x => x.tests.some(y => y.id === t.id))?.method || '');
  const ensure = t => { if (!R[t.id]) R[t.id] = { sample_id: id, test_id: t.id, req: clone(t.req || {}), value: null, verdict: null, override: null, comment: '' }; return R[t.id]; };
  allRows(s).forEach(ensure);
  const approving = s.status === 'submitted' && can('approve');   // Head of Lab may correct anything before approving
  const editable = (OPEN.includes(s.status) && can('enter')) || approving;
  const editReq = editable && (can('edit_req') || approving);
  const canReg = (OPEN.includes(s.status) && (can('receive') || can('edit_req'))) || approving;
  const st = STATUS[s.status];
  const findRow = tid => { for (const sec of s.tests.sections) { const i = sec.tests.findIndex(t => t.id === tid); if (i > -1) return { sec, i, t: sec.tests[i] }; } return {}; };

  const valueInput = t => {
    const v = R[t.id].value, a = `data-t="${t.id}" ${editable ? '' : 'disabled'}`;
    switch (t.kind) {
      case 'grade': return gradeSel(v, `${a} data-v="v" class="big"`, decT(t));
      case 'stain': return `<div class="stain">${STAIN.map((f, i) => `<label>${f}${gradeSel(Array.isArray(v) ? v[i] : '', `${a} data-v="${i}"`, decT(t))}</label>`).join('')}</div>`;
      case 'eval': return `<div class="seg">${['Satisfactory', 'Not satisfactory'].map(o => `<label><input type="radio" name="ev-${t.id}" ${a} data-v="v" value="${o}" ${v === o ? 'checked' : ''}><span>${o}</span></label>`).join('')}</div>`;
      case 'hand': return `<div class="pair hand"><input ${a} data-v="0" inputmode="decimal" title="Relaxed length" value="${esc(Array.isArray(v) && v[0] != null ? v[0] : (R[t.id].req?.from ?? 10))}"><span>–</span><input ${a} data-v="1" inputmode="decimal" placeholder="stretched to" value="${esc(Array.isArray(v) ? v[1] ?? '' : '')}"><em>${esc(t.unit || 'cm')}</em></div>`;
      case 'text': return `<input ${a} data-v="v" class="big" placeholder="Result (text)" value="${esc(v ?? '')}">`;
      case 'fiber': {
        const claim = Array.isArray(R[t.id].req?.claim) ? R[t.id].req.claim : [];
        const rows = Array.isArray(v) && v.length ? v : (claim.length ? claim.map(c => ({ fiber: c.fiber, pct: null })) : [{ fiber: '', pct: null }]);
        const tot = fibList(v).reduce((x, c) => x + num(c.pct), 0);
        const crow = claim.length ? claim : [{ fiber: '', pct: null }];
        const ctot = fibList(claim).reduce((x, c) => x + num(c.pct), 0);
        return `<div class="fibgrid">
          <div class="fibbox claimbox"><span class="lbl">Claim fiber <small class="muted">(as per item)</small></span>${crow.map((c, i) => `<div class="fibrow"><input ${a} data-fc="${i}" data-k="fiber" list="fibers" placeholder="Fiber e.g. Polyamide" value="${esc(c.fiber ?? '')}"><input ${a} data-fc="${i}" data-k="pct" inputmode="decimal" placeholder="Claim %" value="${esc(c.pct ?? '')}"><span>%</span>${editable ? `<button type="button" class="link bad" data-act="fcdel" data-t="${t.id}" data-i="${i}">Remove</button>` : ''}</div>`).join('')}
            <div class="row-between">${editable ? `<button type="button" class="btn small" data-act="fcadd" data-t="${t.id}">+ Add claim fiber</button>` : '<span></span>'}<span class="muted small" id="fct-${t.id}">${ctot ? 'Total ' + r3(ctot) + '%' : ''}</span></div></div>
          <div class="fibbox"><span class="lbl">Result fiber</span>${rows.map((c, i) => `<div class="fibrow"><input ${a} data-fv="${i}" data-k="fiber" list="fibers" placeholder="Fiber" value="${esc(c.fiber ?? '')}"><input ${a} data-fv="${i}" data-k="pct" inputmode="decimal" placeholder="Result %" class="big" value="${esc(c.pct ?? '')}"><span>%</span>${editable ? `<button type="button" class="link bad" data-act="fvdel" data-t="${t.id}" data-i="${i}">Remove</button>` : ''}</div>`).join('')}
            <div class="row-between">${editable ? `<button type="button" class="btn small" data-act="fvadd" data-t="${t.id}">+ Add result fiber</button>` : '<span></span>'}<span class="muted small" id="ft-${t.id}">${tot ? 'Total ' + r3(tot) + '%' : ''}</span></div></div></div>`;
      }
      case 'pair': return `<div class="pair"><input ${a} data-v="0" inputmode="decimal" placeholder="from" value="${esc(Array.isArray(v) ? v[0] ?? '' : '')}"><span>–</span><input ${a} data-v="1" inputmode="decimal" placeholder="to (optional)" value="${esc(Array.isArray(v) ? v[1] ?? '' : '')}"><em>${esc(t.unit)}</em></div>`;
      case 'data': return `<div class="unitin"><input ${a} data-v="v" class="big" placeholder="Result" value="${esc(v ?? '')}"><em>${esc(t.unit)}</em></div>`;
      default: return `<div class="unitin"><input ${a} data-v="v" class="big" inputmode="decimal" placeholder="Result" value="${esc(v ?? '')}"><em>${esc(t.unit)}</em></div>`;
    }
  };
  const needReq = t => (['claim'].includes(t.kind) && num(R[t.id].req?.claim) === null && (effTol(R[t.id].req) !== null || R[t.id].req?.auto)) || (t.kind === 'hand' && num(R[t.id].req?.claim) === null);
  const testRow = t => {
    const r = R[t.id], fv = finalVerdict(r), hasReq = !['eval', 'data'].includes(t.kind);
    return `<div class="trow" id="row-${t.id}">
      <div class="thead"><div><b id="nm-${t.id}">${esc(t.name)}</b>${editable ? ` <button type="button" class="iconbtn" data-act="rename" data-t="${t.id}" title="Rename this test" aria-label="Rename ${esc(t.name)}">✎</button>` : ''} <small id="mt-${t.id}">[${esc(t.method)}]${t.unit ? ' (' + esc(t.unit) + ')' : ''}</small></div>
        <span class="v ${fv ? 'v-' + fv : 'v-none'}" id="vd-${t.id}">${fv || '—'}</span></div>
      <div class="req"><span class="muted">Requirement</span> <span id="rq-${t.id}" class="rqtext">${esc(sheetReqText(t, r.req, decT(t)))}</span>
        ${editReq ? `<button type="button" class="link" data-act="edit" data-t="${t.id}">Edit</button><button type="button" class="link bad" data-act="remove" data-t="${t.id}">Remove</button>` : ''}</div>
      ${editReq ? `<div class="reqed ${needReq(t) ? 'open' : ''}" id="re-${t.id}">
        ${hasReq ? `<div class="grid3">${reqFields(t, r.req, `data-t="${t.id}"`, decT(t))}</div>` : ''}
        <details><summary>Test details (name, method, unit, result type)</summary><div class="grid2">${defFields(t, `data-t="${t.id}"`)}</div>
          <button type="button" class="link bad" data-act="remove" data-t="${t.id}">Remove this test</button></details>
      </div>` : ''}
      <div class="val">${valueInput(t)}</div>
      <div class="more">
        <input data-t="${t.id}" data-f2="comment" placeholder="Comment" value="${esc(r.comment || '')}" ${editable ? '' : 'disabled'}>
        ${can('submit') ? `<select data-t="${t.id}" data-f2="override" ${editable ? '' : 'disabled'} title="Override the automatic verdict"><option value="">Auto verdict</option>${['PASS', 'FAIL', 'DATA'].map(o => `<option ${r.override === o ? 'selected' : ''}>${o}</option>`).join('')}</select>` : ''}
      </div>
      <div class="saved muted small" id="sv-${t.id}">${r.updated_at ? 'Saved ' + fmtDT(r.updated_at) + (who(r.updated_by) ? ' · ' + esc(who(r.updated_by)) : '') : ''}</div>
    </div>`;
  };
  const secHtml = sec => `
    <section class="card sec" id="sec-${sec.id}">
      <div class="sechead"><div>${sec.cat ? `<span class="catlbl">${esc(sec.cat)}</span>` : ''}<h2>${esc(sec.title)} ${sec.method ? `<small>[${esc(sec.method)}]</small>` : ''}</h2></div>
        ${editReq ? `<div><button type="button" class="link" data-act="secedit" data-sec="${sec.id}">Edit conditions</button><button type="button" class="link bad" data-act="delsec" data-sec="${sec.id}">Remove method</button></div>` : ''}</div>
      ${editReq ? `<div class="secedit" id="se-${sec.id}">
        <div class="grid2"><label>Test method name<input data-sec="${sec.id}" data-sd="title" value="${esc(sec.title)}"></label><label>Standard<input data-sec="${sec.id}" data-sd="method" value="${esc(sec.method || '')}"></label></div>
        <p class="muted small">Test conditions</p>
        ${(sec.params || []).map(p => `<div class="condrow"><input data-sec="${sec.id}" data-pl="${p.key}" value="${esc(p.label)}"><button type="button" class="link bad" data-act="delcond" data-sec="${sec.id}" data-key="${p.key}">Remove</button></div>`).join('')}
        <button type="button" class="btn small" data-act="addcond" data-sec="${sec.id}">+ Add condition</button>
      </div>` : ''}
      ${(sec.params || []).length ? `<div class="params">${sec.params.map(p => `<label><span id="pl-${sec.id}-${p.key}">${esc(p.label)}</span><input data-sec="${sec.id}" data-p="${p.key}" value="${esc(s.params?.[sec.id]?.[p.key] ?? '')}" ${editable ? '' : 'disabled'}></label>`).join('')}</div>` : ''}
      ${sec.tests.map(testRow).join('')}
      ${editReq ? `<button type="button" class="btn addbtn" data-act="addtest" data-sec="${sec.id}">+ Add test${/stretch|elong/i.test(sec.id + sec.title + (sec.cat || '')) && !sec.code?.startsWith('TAPE') ? ' (modulus point, recovery time…)' : /laund|care|appear|dimens/i.test(sec.id + sec.title + (sec.cat || '')) ? ' (appearance item, shrinkage…)' : ''}</button>` : ''}
    </section>`;

  page(`
  <div class="row-between"><a href="#/" class="link">← Samples</a><a class="btn" href="#/r/${id}">${ic('doc')} View / print report</a></div>
  <div class="card head">
    <div class="row-between"><div><span class="muted small">${esc(s.tests.formatLabel || S.formats[s.template_code]?.label || '')}</span><h1>${esc(s.report_no)}</h1></div><span class="badge ${st.cls}">${st.label}</span></div>
    <div class="chips"><span class="chip stage-${s.stage}">${esc(STAGES[s.stage].label)}</span><span class="chip">${esc(s.sample_type)}</span>
      ${s.priority === 'Urgent' ? '<span class="chip urgent">Urgent</span>' : ''}${s.retest_of ? '<span class="chip rtag">Retest</span>' : ''}${s.overall ? `<span class="v v-${s.overall}">${s.overall}</span>` : ''}</div>
    ${s.retest_of ? `<div class="alert info">Retest of report <a href="#/s/${esc(s.retest_of_id || '')}"><b>${esc(s.retest_of)}</b></a></div>` : ''}
    <div id="retests"></div>
    <dl class="info">
      <dt>Buyer</dt><dd>${esc(s.buyer_name)}</dd>${STAGES[s.stage].extra ? '' : `<dt>Customer</dt><dd>${esc(s.customer_name)}</dd>`}${STAGES[s.stage].machine || s.machine_no ? `<dt>Machine no.</dt><dd>${esc(s.machine_no)}</dd>` : ''}${STAGES[s.stage].sreq || s.sample_req_no ? `<dt>Sample request no.</dt><dd>${esc(s.sample_req_no)}</dd>` : ''}
      ${s.job_po || STAGES[s.stage].job !== 'none' ? `<dt>Job / PO</dt><dd>${esc(s.job_po)}</dd>` : ''}<dt>Reference</dt><dd>${esc(s.reference_no)}</dd>
      <dt>Item</dt><dd>${esc(s.item_description)}</dd><dt>Color</dt><dd>${esc(s.color)}</dd>
      <dt>Received</dt><dd>${fmtDT(s.received_at)} ${who(s.received_by) ? '· ' + esc(who(s.received_by)) : ''}</dd>
      <dt>Due</dt><dd>${fmtDue(dueOf(s))}${s.due_reason ? `<br><small class="muted">TAT extension: ${esc(s.due_reason)}</small>` : ''}</dd>
    </dl>
    ${s.notes ? `<p class="note">${esc(s.notes)}</p>` : ''}
    <div class="fbtns">${canReg ? `<button type="button" class="btn" data-act="editreg">${ic('edit')} Edit registration (details & test methods)</button>` : ''}${can('receive') && s.status !== 'received' ? `<a class="btn" href="#/new/retest/${s.id}">${ic('plus')} Retest</a>` : ''}</div>
    ${approving ? '<div class="alert info">Approval stage: you can still correct results, requirements, test names, test methods and registration details. Every change is saved and logged in the history.</div>' : ''}
    ${s.status === 'returned' && s.return_note ? `<div class="alert">Returned by Head of Lab: ${esc(s.return_note)}</div>` : ''}
    <div class="specbar">${s.tests.specApplied ? `${ic('ruler')} <span>Claims (${esc(s.tests.specApplied.fields.join(', '))}) from specification <a href="#/specp/${esc(s.tests.specApplied.id)}"><b>${esc(s.tests.specApplied.ref_no)}</b></a>${s.tests.specApplied.buyer ? ' · ' + esc(s.tests.specApplied.buyer) : ''} (${esc(s.tests.specApplied.status)})</span>` : `<span class="muted">${ic('ruler')} No specification linked</span>`}
      ${editable ? '<button type="button" class="btn small" data-act="specclaims">Take claims from specification</button>' : ''}</div>
    <div class="progress"><div id="pbar"></div></div><div class="muted small" id="ptext"></div>
  </div>
  <datalist id="fibers">${['Polyamide', 'Elastane', 'Polyester', 'Elastodiene (rubber)', 'Cotton', 'Polypropylene', 'Viscose', 'Acrylic', 'Wool', 'Metallic'].map(f => `<option value="${f}">`).join('')}</datalist>
  <div id="secs">${s.tests.sections.map(secHtml).join('')}</div>
  ${editReq ? '<button type="button" class="btn addbtn big" data-act="addmethod">+ Add test method</button>' : ''}
  <section class="card">
    <h2>Tested specimens (photos)</h2>
    <div class="photos" id="photos"></div>
    ${editable ? '<label class="btn"><input type="file" accept="image/*" capture="environment" id="ph" hidden multiple> + Add photo</label>' : ''}
  </section>
  <section class="card">
    <h2>Remarks</h2>
    <textarea id="remarks" rows="3" ${editable ? '' : 'disabled'}>${esc(s.remarks || '')}</textarea>
  </section>
  <section class="card actions-card" id="acts"></section>
  <section class="card"><h2>History</h2><ul class="hist">${ev.map(e => `<li><b>${esc(e.action)}</b>${e.note ? ' – ' + esc(e.note) : ''}<span class="muted small"> · ${fmtDT(e.created_at)} · ${esc(who(e.user_id))}</span></li>`).join('') || '<li class="muted">No history</li>'}</ul></section>
  `);
  API.listSamples().then(all => { const r = all.filter(x => x.retest_of_id === id); const box = $('#retests');
    if (box && r.length) box.innerHTML = `<div class="alert info">Retested in: ${r.map(x => `<a href="#/s/${x.id}"><b>${esc(x.report_no)}</b></a>${x.overall ? ' (' + x.overall + ')' : ''}`).join(', ')}</div>`; }).catch(() => { });

  const redrawSecs = () => { const y = window.scrollY; $('#secs').innerHTML = s.tests.sections.map(secHtml).join(''); window.scrollTo(0, y); progress(); };

  /* --- progress & actions --- */
  const progress = () => {
    const rows = allRows(s);
    const done = rows.filter(t => finalVerdict(R[t.id])).length;
    $('#pbar').style.width = (rows.length ? 100 * done / rows.length : 0) + '%';
    const ov = overallOf(rows, R);
    $('#ptext').textContent = `${done} of ${rows.length} tests entered` + (ov ? ` · overall result: ${ov}` : '');
    drawActions(rows.length && done === rows.length, ov);
  };
  const drawActions = (complete, ov) => {
    const key = `${complete}|${ov}|${OPEN.includes(s.status) ? 'open' : s.status}`, box = $('#acts'); if (!box) return;
    if (box.dataset.k === key) return;   // unchanged: keep the buttons (a tap may be in progress)
    box.dataset.k = key;
    let h = '';
    if (OPEN.includes(s.status)) {
      h = can('submit')
        ? `<button class="btn primary" id="submit" ${complete ? '' : 'disabled'}>Submit for approval${ov ? ' · ' + ov : ''}</button>${complete ? '' : '<span class="muted small">Enter all results to submit.</span>'}`
        : '<span class="muted">Results save automatically. A Lab Supervisor submits the report for approval.</span>';
      if (can('delete_req')) h += '<button class="btn bad" id="delreq">Delete request</button>';
    } else if (s.status === 'submitted') {
      h = can('approve')
        ? `<button class="btn ok" id="approve" ${complete ? '' : 'disabled'}>Approve report · ${esc(ov || s.overall)}</button><button class="btn bad" id="ret">Return for correction</button>`
        : `<span class="muted">Submitted by ${esc(who(s.tested_by))} on ${fmtDT(s.tested_at)} – waiting for the Head of the Laboratory.</span>`;
    } else if (s.status === 'approved') {
      h = `<span>Approved by <b>${esc(who(s.approved_by))}</b> on ${fmtDT(s.approved_at)}.</span>${can('reopen') ? '<button class="btn" id="reopen">Re-open</button>' : ''}`;
    }
    if (['submitted', 'approved'].includes(s.status) && canDue()) h += `<button class="btn" id="fixdates">${ic('edit')} Correct dates</button>`;
    $('#acts').innerHTML = h;
    $('#submit') && ($('#submit').onclick = async () => {
      const w = await askWhen(`Submit ${esc(s.report_no)} for approval – overall ${esc(ov)}? Results will be locked.`, 'Testing completed on', s.received_at ? new Date(s.received_at) : null, 'the received date');
      if (!w) return;
      await flushAll();
      await changeStatus({ status: 'submitted', overall: ov, remarks: $('#remarks').value, summary: summaryOf(s.tests.sections, R), tests: s.tests, tested_at: w.toISOString() }, 'Submitted for approval', ov + whenNote(w));
    });
    $('#delreq') && ($('#delreq').onclick = async () => {
      const reason = await modal(`<h3>Delete test request ${esc(s.report_no)}?</h3><p class="muted small">The request, its results, photos and history are removed. Only requests not yet submitted for approval can be deleted. The deletion and your reason are kept in the deletion log.</p>
        <label>Reason <em class="reqstar">*</em><textarea id="dreason" rows="2" placeholder="e.g. Received twice, wrong buyer selected"></textarea></label>`,
        d => { const v = d.querySelector('#dreason').value.trim(); if (!v) { d.querySelector('#dreason').focus(); return undefined; } return v; });
      if (!reason) return;
      try { await API.deleteRequest(id, reason); toast(`Test request ${s.report_no} deleted`); location.hash = '#/'; } catch (er) { toast(errMsg(er), true); }
    });
    $('#approve') && ($('#approve').onclick = async () => {
      const o = ov || s.overall;
      const ds = await askDates(`Approve report ${esc(s.report_no)} (${esc(o)})?`,
        [['received_at', 'Received on', s.received_at ? new Date(s.received_at) : null], ['tested_at', 'Testing completed on', s.tested_at ? new Date(s.tested_at) : null], ['approved_at', 'Report approved on', null]],
        'For today\'s approval just press OK. For a past report, set the real dates – the testing date can be corrected here too.');
      if (!ds) return;
      const w = ds.approved_at, ch = [];
      const patch = { status: 'approved', overall: o, remarks: $('#remarks').value, summary: summaryOf(s.tests.sections, R), tests: s.tests, approved_at: w.toISOString() };
      if (s.tested_at && Math.abs(ds.tested_at - new Date(s.tested_at)) > 60e3) { patch.tested_at = ds.tested_at.toISOString(); ch.push(`testing date ${fmtDue(s.tested_at)} → ${fmtDue(ds.tested_at)}`); }
      if (s.received_at && Math.abs(ds.received_at - new Date(s.received_at)) > 60e3) { patch.received_at = ds.received_at.toISOString(); ch.push(`received date ${fmtDue(s.received_at)} → ${fmtDue(ds.received_at)}`); }
      await flushAll();
      await changeStatus(patch, 'Approved', o + whenNote(w) + (ch.length ? ' · ' + ch.join(' · ') : ''));
    });
    $('#fixdates') && ($('#fixdates').onclick = async () => {
      const rows = [['received_at', 'Received on', new Date(s.received_at)], ['tested_at', 'Testing completed on', s.tested_at ? new Date(s.tested_at) : new Date(s.received_at)]];
      if (s.status === 'approved') rows.push(['approved_at', 'Report approved on', s.approved_at ? new Date(s.approved_at) : new Date()]);
      const ds = await askDates(`Correct the dates of ${esc(s.report_no)}`, rows, 'Head of Laboratory / Administrator: use this for reports entered after the work was done. The report number does not change.');
      if (!ds) return;
      const patch = {}, ch = [];
      const lbl = { received_at: 'Received', tested_at: 'Testing completed', approved_at: 'Approved' };
      Object.entries(ds).forEach(([k, v]) => { if (!s[k] || Math.abs(v - new Date(s[k])) > 60e3) { patch[k] = v.toISOString(); ch.push(`${lbl[k]}: ${fmtDue(s[k])} → ${fmtDue(v)}`); } });
      if (!ch.length) return toast('Nothing changed');
      await changeStatus(patch, 'Dates corrected', ch.join(' · '));
    });
    $('#ret') && ($('#ret').onclick = async () => { const n = await ask('What needs to be corrected?', true); if (n) await changeStatus({ status: 'returned', return_note: n }, 'Returned', n); });
    $('#reopen') && ($('#reopen').onclick = async () => { const n = await ask('Reason for re-opening?', true); if (n) await changeStatus({ status: 'testing' }, 'Re-opened', n); });
  };
  /* confirm Submit / Approve with the date & time it was done (earlier dates allowed for entering past reports) */
  const askWhen = async (title, label, notBefore, notBeforeLbl) => {
    const nowV = toLocalInput(new Date()), due = dueOf(s);
    const out = await modal(`<h3>${title}</h3>
      <label>${label}<input type="datetime-local" id="when" value="${nowV}" max="${nowV}" ${notBefore ? `min="${toLocalInput(notBefore)}"` : ''}></label>
      <p class="muted small">Leave it as now for today's work. For a report done earlier, pick the real date and time – the turnaround (TAT) is counted from it.${notBefore ? ` Not earlier than ${notBeforeLbl} (${fmtDue(notBefore)}).` : ''}</p>
      ${due && due < new Date() ? `<button type="button" class="btn small" id="usedue">Use the due date: ${esc(fmtDue(due))}</button>` : ''}`,
      d => { const v = d.querySelector('#when').value; if (!v) return undefined; const w = new Date(v);
        if (w > new Date(Date.now() + 5 * 60e3)) { toast('The date cannot be in the future', true); return undefined; }
        if (notBefore && w < new Date(+notBefore - 60e3)) { toast(`Not earlier than ${notBeforeLbl}: ${fmtDue(notBefore)}`, true); return undefined; }
        return w; },
      d => { const b = d.querySelector('#usedue'); if (b) b.onclick = () => { d.querySelector('#when').value = toLocalInput(due); }; });
    return out || null;
  };
  // dates dialog: rows = [[key, label, value]] in time order; each date not before the one above, none in the future
  const askDates = async (title, rows, intro) => {
    const nowV = toLocalInput(new Date()), due = dueOf(s);
    const out = await modal(`<h3>${title}</h3>${intro ? `<p class="muted small">${intro}</p>` : ''}
      ${rows.map(([k, l, v]) => `<label>${l}<input type="datetime-local" data-dk="${k}" value="${v ? toLocalInput(v) : nowV}" max="${nowV}"></label>`).join('')}
      <p class="muted small">Each date must be on or after the one above it, and not in the future. The turnaround (TAT) is counted from these dates.</p>
      ${due && due < new Date() && rows.some(r => r[0] === 'approved_at') ? `<button type="button" class="btn small" id="usedue">Approval = due date: ${esc(fmtDue(due))}</button>` : ''}`,
      d => {
        const vals = rows.map(([k, l]) => [k, l, d.querySelector(`[data-dk="${k}"]`).value]);
        if (vals.some(x => !x[2])) return undefined;
        let prevD = null, prevL = '';
        for (const [k, l, v] of vals) { const w = new Date(v);
          if (w > new Date(Date.now() + 5 * 60e3)) { toast('Dates cannot be in the future', true); return undefined; }
          if (prevD && w < new Date(+prevD - 60e3)) { const nm = { 'Received on': 'received date', 'Testing completed on': 'testing date', 'Report approved on': 'approval date' }; toast(`The ${nm[l] || l} cannot be before the ${nm[prevL] || prevL}`, true); return undefined; }
          prevD = w; prevL = l; }
        return Object.fromEntries(vals.map(([k, , v]) => [k, new Date(v)]));
      },
      d => { const b = d.querySelector('#usedue'); if (b) b.onclick = () => { d.querySelector('[data-dk="approved_at"]').value = toLocalInput(due); }; });
    return out || null;
  };
  const whenNote = w => (Math.abs(w - Date.now()) > 10 * 60e3 ? ` · done on ${fmtDue(w)} (entered later)` : '');
  const changeStatus = async (patch, action, note) => {
    try { await API.updateSample(id, patch); await API.addEvent(id, action, note); toast(action); viewSample(id); }
    catch (er) { toast(errMsg(er), true); }
  };

  /* --- edit registration (back to the receiving step) --- */
  const editRegistration = async () => {
    // the received time can be corrected while the request is open; after submission only by the Head / Administrator
    const canRecvEdit = OPEN.includes(s.status) || canDue();
    const tape = s.stage === 'tape_setting';
    const filter = m => (tape ? (m.stage === 'tape_setting' || !m.stage) : !m.stage);
    const codesNow = new Set(s.tests.sections.map(x => x.code).filter(Boolean));
    const stOpts = Object.entries(STAGES).filter(([k, v]) => tape ? v.tape : !v.tape).map(([k, v]) => `<option value="${k}" ${k === s.stage ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
    const fld = (n, label, v, x = '') => `<label id="rg-${n}">${label}<input name="${n}" value="${esc(v ?? '')}" ${x}></label>`;
    const out = await modal(`<h3>Edit registration – ${esc(s.report_no)}</h3>
      <p class="muted small">Change the receiving details or tick / untick test methods. Results of methods you keep stay as they are. The report number does not change.</p>
      <form class="grid2" id="rgf">
        <label>Stage<select name="stage">${stOpts}</select></label>
        <label>Sample / Production<select name="sample_type">${['Sample', 'Production'].map(o => `<option ${s.sample_type === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
        ${fld('buyer_name', 'Buyer name', s.buyer_name)}${fld('customer_name', 'Customer name', s.customer_name)}
        ${fld('sample_req_no', 'Sample request no.', s.sample_req_no)}${fld('job_po', 'Job / PO number', s.job_po)}
        ${fld('reference_no', 'Reference number', s.reference_no)}${fld('machine_no', 'Machine number', s.machine_no)}
        ${canRecvEdit ? fld('received_at', 'Received date &amp; time', toLocalInput(new Date(s.received_at)), `type="datetime-local" max="${toLocalInput(new Date())}"`) : `<label>Received<input value="${esc(fmtDue(s.received_at))}" disabled></label>`}
        ${fld('item_description', 'Item description', s.item_description)}${fld('color', 'Color', s.color)}
        <label>Priority<select name="priority">${['Normal', 'Urgent'].map(o => `<option ${s.priority === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
        ${canDue() ? fld('due_at', 'Due date &amp; time', dueOf(s) ? toLocalInput(dueOf(s)) : '', 'type="datetime-local"') + fld('due_reason', 'TAT extension reason (required when the due date changes)', s.due_reason || '') : `<label>Due<input value="${esc(fmtDue(dueOf(s)))}" disabled></label>`}
        <label class="span2">Notes<textarea name="notes" rows="2">${esc(s.notes || '')}</textarea></label>
      </form>
      <h3 class="mt">Test methods</h3><div class="mlist">${methodChecklist('rgm', filter, m => codesNow.has(m.code))}</div>`,
      d => {
        const f = d.querySelector('#rgf'), v = Object.fromEntries(new FormData(f)), st2 = STAGES[v.stage];
        const need = [[st2.job === 'required', 'job_po', 'Job / PO number'], [st2.ref === 'required', 'reference_no', 'Reference number'], [!!st2.machine, 'machine_no', 'Machine number'], [!!st2.sreq, 'sample_req_no', 'Sample request no.']];
        for (const [req, k, label] of need) if (req && !String(v[k] || '').trim()) { toast(label + ' is required for ' + st2.label, true); f.elements[k].focus(); return undefined; }
        if (canRecvEdit && v.received_at) { const rv = new Date(v.received_at);
          if (rv > new Date(Date.now() + 5 * 60e3)) { toast('The received date cannot be in the future', true); f.elements.received_at.focus(); return undefined; }
          if (s.tested_at && rv > new Date(s.tested_at)) { toast('The received date cannot be after the testing date (' + fmtDue(s.tested_at) + ')', true); f.elements.received_at.focus(); return undefined; } }
        if (canDue() && v.due_at && dueOf(s) && toLocalInput(dueOf(s)) !== v.due_at && !String(v.due_reason || '').trim()) { toast('Enter the TAT extension reason for the new due date', true); f.elements.due_reason.focus(); return undefined; }
        return { v, codes: [...d.querySelectorAll('input[name=rgm]:checked')].map(x => x.value) };
      },
      d => {   // show only the fields the chosen stage uses
        const f = d.querySelector('#rgf');
        const sync = () => { const st2 = STAGES[f.elements.stage.value];
          d.querySelector('#rg-job_po').hidden = st2.job === 'none' && !f.elements.job_po.value; d.querySelector('#rg-machine_no').hidden = !st2.machine && !f.elements.machine_no.value;
          d.querySelector('#rg-sample_req_no').hidden = !st2.sreq && !f.elements.sample_req_no.value; d.querySelector('#rg-customer_name').hidden = !!st2.extra && !f.elements.customer_name.value; };
        f.elements.stage.onchange = sync; sync();
      });
    if (!out) return;
    const { v, codes } = out, st2 = STAGES[v.stage];
    const patch = {}, changes = [];
    const LBL = { stage: 'Stage', sample_type: 'Sample / Production', buyer_name: 'Buyer', customer_name: 'Customer', sample_req_no: 'Sample request no.', job_po: 'Job / PO', reference_no: 'Reference', machine_no: 'Machine no.', item_description: 'Item', color: 'Color', priority: 'Priority', notes: 'Notes' };
    Object.keys(LBL).forEach(k => {
      let nv = String(v[k] ?? '').trim(); if (k === 'due_date' && !nv) nv = null;
      if (k === 'job_po' && st2.job === 'none' && !nv) nv = null;
      const ov2 = s[k] == null || s[k] === '' ? (k === 'due_date' ? null : '') : String(s[k]).slice(0, k === 'due_date' ? 10 : undefined);
      if ((nv ?? '') !== (ov2 ?? '')) { patch[k] = nv === '' ? null : nv; changes.push(`${LBL[k]}: ${k === 'stage' ? STAGES[s[k]].label + ' → ' + st2.label : (ov2 || '—') + ' → ' + (nv || '—')}`); }
    });
    let newRecv = null;
    if (canRecvEdit && v.received_at && toLocalInput(new Date(s.received_at)) !== v.received_at) {
      newRecv = new Date(v.received_at); patch.received_at = newRecv.toISOString();
      changes.push(`Received: ${fmtDue(s.received_at)} → ${fmtDue(newRecv)}`);
    }
    const removed = s.tests.sections.filter(x => x.code && filter(S.methods[x.code] || {}) && !codes.includes(x.code));
    const added = codes.filter(c => !codesNow.has(c));
    const withResults = removed.filter(x => x.tests.some(t => R[t.id] && R[t.id].value != null && R[t.id].value !== ''));
    if (withResults.length && !await ask(`These test methods already have results that will be deleted: ${withResults.map(x => x.title).join(', ')}. Continue?`)) return;
    if (!changes.length && !newRecv && !removed.length && !added.length && !(canDue() && v.due_at && (!dueOf(s) || toLocalInput(dueOf(s)) !== v.due_at))) { toast('Nothing changed'); return; }
    const tests = clone(s.tests), params = clone(s.params || {});
    tests.sections = tests.sections.filter(x => !removed.some(r => r.id === x.id));
    const used = new Set(tests.sections.map(x => x.id));
    added.forEach(c => { const sc = snapMethod(S.methods[c], used); tests.sections.push(sc); sc.params.forEach(p => { if (p.def) (params[sc.id] = params[sc.id] || {})[p.key] = p.def; }); });
    if (removed.length) changes.push('Removed: ' + removed.map(x => x.title).join(', '));
    if (added.length) changes.push('Added: ' + added.map(c => S.methods[c]?.title || c).join(', '));
    // due date: changed by Head / Administrator with a reason, else recalculated when the tests or stage change
    const oldDue = dueOf(s);
    if (canDue() && v.due_at && (!oldDue || toLocalInput(oldDue) !== v.due_at)) {
      const nd = new Date(v.due_at); Object.assign(patch, { due_at: nd.toISOString(), due_date: toLocalInput(nd).slice(0, 10), due_reason: String(v.due_reason).trim() });
      changes.push(`Due date: ${fmtDue(oldDue)} → ${fmtDue(nd)} (TAT extension: ${String(v.due_reason).trim()})`);
    } else if ((removed.length || added.length || patch.stage || newRecv) && !s.due_reason) {
      const nd = calcDue(newRecv || s.received_at, v.stage, tests.sections).due;
      if (!oldDue || +nd !== +oldDue) { Object.assign(patch, { due_at: nd.toISOString(), due_date: toLocalInput(nd).slice(0, 10) }); changes.push(`Due date recalculated: ${fmtDue(oldDue)} → ${fmtDue(nd)}`); }
    }
    try {
      await flushAll();
      await API.updateSample(id, { ...patch, tests, params });
      removed.forEach(x => x.tests.forEach(t => API.deleteResult(id, t.id).catch(() => { })));
      const after = await API.getSample(id);
      if (after.report_no !== s.report_no) changes.push(`Report number ${s.report_no} → ${after.report_no} (new received day)`);
      await API.addEvent(id, approving ? 'Registration changed during approval' : 'Registration changed', changes.join(' · '));
      if (after.report_no !== s.report_no) toast(`New report number ${after.report_no} for the new received day`);
      toast('Registration updated'); viewSample(id);
    } catch (er) { toast('Not saved: ' + errMsg(er), true); }
  };

  /* --- saving --- */
  const timers = {}, pending = {};
  let started = s.status !== 'received';
  const markStarted = async () => { if (!started) { started = true; s.status = 'testing'; await API.updateSample(id, { status: 'testing' }); await API.addEvent(id, 'Testing started'); } };
  let apLogged = false;
  const apLog = () => { if (approving && !apLogged) { apLogged = true; API.addEvent(id, 'Changed during approval', 'Results / requirements corrected by ' + (S.profile?.full_name || '')).catch(() => { }); } };
  const doSave = async tid => {
    const r = R[tid]; if (!r) return; apLog();
    const sv = $('#sv-' + tid); if (sv) sv.textContent = 'Saving…';
    try {
      const out = await API.saveResult({ sample_id: id, test_id: tid, req: r.req, value: r.value, verdict: r.verdict, override: r.override || null, comment: r.comment || null });
      if ($('#sv-' + tid)) $('#sv-' + tid).textContent = 'Saved ' + fmtDT(out.updated_at || new Date());
      await markStarted();
    } catch (er) { if ($('#sv-' + tid)) $('#sv-' + tid).textContent = 'NOT saved: ' + errMsg(er); toast(errMsg(er), true); }
  };
  const save = tid => { clearTimeout(timers[tid]); pending[tid] = true; timers[tid] = setTimeout(() => { delete pending[tid]; doSave(tid); }, 600); };
  const later = (key, fn) => { clearTimeout(timers[key]); timers[key] = setTimeout(() => fn().catch(er => toast(errMsg(er), true)), 700); };
  const saveTests = () => { apLog(); later('_tests', () => API.updateSample(id, { tests: s.tests })); };
  const flushAll = () => Promise.all(Object.keys(pending).map(tid => { clearTimeout(timers[tid]); delete pending[tid]; return doSave(tid); }));

  const recompute = tid => {
    const { t } = findRow(tid), r = R[tid]; if (!t) return;
    r.verdict = evaluate(t, r.req, r.value);
    $('#rq-' + tid).textContent = sheetReqText(t, r.req, decT(t));
    const fv = finalVerdict(r), el = $('#vd-' + tid);
    el.textContent = fv || '—'; el.className = 'v ' + (fv ? 'v-' + fv : 'v-none');
    progress();
  };
  const redrawRow = tid => {
    const { t } = findRow(tid), old = $('#row-' + tid); if (!t || !old) return;
    old.outerHTML = testRow(t); $('#re-' + tid)?.classList.add('open'); recompute(tid);
  };

  const app = $('#app');
  app.oninput = app.onchange = e => {
    const el = e.target;
    if (e.type === 'input' && (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio')) return;
    if (el.id === 'remarks') return later('_r', () => API.updateSample(id, { remarks: el.value }));
    const secId = el.dataset.sec;
    if (secId) {
      const sec = s.tests.sections.find(x => x.id === secId);
      if (el.dataset.p) { const p = s.params || (s.params = {}); (p[secId] = p[secId] || {})[el.dataset.p] = el.value; return later('_p', () => API.updateSample(id, { params: s.params })); }
      if (el.dataset.sd) { sec[el.dataset.sd] = el.value; const h = $('#sec-' + secId + ' .sechead h2'); if (h) h.innerHTML = `${esc(sec.title)} ${sec.method ? `<small>[${esc(sec.method)}]</small>` : ''}`; return saveTests(); }
      if (el.dataset.pl) { sec.params.find(p => p.key === el.dataset.pl).label = el.value; const l = $(`#pl-${secId}-${el.dataset.pl}`); if (l) l.textContent = el.value; return saveTests(); }
      return;
    }
    const tid = el.dataset.t; if (!tid) return;
    if (el.dataset.fv !== undefined || el.dataset.fc !== undefined) {
      const rf = R[tid], readRows = sel => { const m = {}; $$(sel).forEach(x => { const i = x.dataset.fv ?? x.dataset.fc; (m[i] = m[i] || {})[x.dataset.k] = x.dataset.k === 'pct' ? num(x.value) : x.value.trim(); });
        return Object.keys(m).sort((p, q) => p - q).map(i => ({ fiber: m[i].fiber || '', pct: m[i].pct ?? null })); };
      if (el.dataset.fv !== undefined) { rf.value = readRows(`#row-${tid} .val [data-fv]`); const tot = fibList(rf.value).reduce((x, c) => x + num(c.pct), 0); const ft = $('#ft-' + tid); if (ft) ft.textContent = tot ? 'Total ' + r3(tot) + '%' : ''; }
      else {
        rf.req = { ...rf.req, claim: readRows(`#row-${tid} .val [data-fc]`) };
        const ct = fibList(rf.req.claim).reduce((x, c) => x + num(c.pct), 0), fct = $('#fct-' + tid); if (fct) fct.textContent = ct ? 'Total ' + r3(ct) + '%' : '';
        const vbox = $(`#row-${tid} .val`), fr = findRow(tid);   // fill the result rows with the claimed fibers while no result is entered
        if (e.type === 'change' && el.dataset.k === 'fiber' && vbox && fr.t && !$$(`#row-${tid} .val [data-fv]`).some(x => x.value.trim() && x.dataset.k === 'pct')) { rf.value = null; const y = window.scrollY; vbox.innerHTML = valueInput(fr.t); window.scrollTo(0, y); }
      }
      if (e.type === 'change' || el.dataset.k === 'pct') { recompute(tid); save(tid); }
      return;
    }
    const { t } = findRow(tid), r = R[tid];
    if (el.dataset.f) {
      const f = el.dataset.f;
      r.req = { ...r.req };
      if (f === 'auto') { r.req.auto = el.checked ? 'width' : null; if (!el.checked) r.req.tol = effTol({ ...r.req, auto: 'width' }) ?? r.req.tol; recompute(tid); redrawRow(tid); save(tid); return; }
      r.req[f] = el.tagName === 'SELECT' ? el.value : (el.value === '' ? null : el.value);
      if (f === 'claim' && r.req.auto === 'width') { const tolEl = $(`#re-${tid} [data-f="tol"]`); if (tolEl) tolEl.value = effTol(r.req) ?? ''; }
    } else if (el.dataset.d) {
      const f = el.dataset.d;
      if (f === 'kind') {
        if (t.kind === el.value) return;
        t.kind = el.value; t.req = defaultReq(t.kind); r.req = clone(t.req); r.value = null; r.override = null;
        saveTests(); redrawRow(tid); save(tid); return;
      }
      t[f] = el.value;
      $('#nm-' + tid).textContent = t.name; $('#mt-' + tid).textContent = `[${t.method}]${t.unit ? ' (' + t.unit + ')' : ''}`;
      saveTests(); recompute(tid); return;
    } else if (el.dataset.f2) r[el.dataset.f2] = el.value || null;
    else if (el.dataset.v !== undefined) {
      if (t.kind === 'stain' || t.kind === 'pair' || t.kind === 'hand') {
        const arr = Array.isArray(r.value) ? [...r.value] : (t.kind === 'stain' ? Array(6).fill(null) : t.kind === 'hand' ? [num(r.req?.from) ?? 10, null] : [null, null]);
        arr[+el.dataset.v] = el.value === '' ? null : el.value; r.value = arr;
      } else r.value = el.value === '' ? null : el.value;
    }
    recompute(tid); save(tid);
  };
  app.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, tid = b.dataset.t, secId = b.dataset.sec;
    const sec = secId && s.tests.sections.find(x => x.id === secId);
    if (act === 'edit') $('#re-' + tid).classList.toggle('open');
    if (['fcadd', 'fcdel', 'fvadd', 'fvdel'].includes(act)) {
      const rf = R[tid], i = +b.dataset.i;
      const shownC = $$(`#row-${tid} .val [data-fc]`).reduce((m, x) => { (m[x.dataset.fc] = m[x.dataset.fc] || {})[x.dataset.k] = x.dataset.k === 'pct' ? num(x.value) : x.value.trim(); return m; }, {});
      const curC = Object.keys(shownC).sort((p, q) => p - q).map(k => ({ fiber: shownC[k].fiber || '', pct: shownC[k].pct ?? null }));
      if (act === 'fcadd') rf.req = { ...rf.req, claim: [...curC, { fiber: '', pct: null }] };
      if (act === 'fcdel') rf.req = { ...rf.req, claim: curC.filter((_, j) => j !== i) };
      const shown = $$(`#row-${tid} .val [data-fv]`).reduce((m, x) => { (m[x.dataset.fv] = m[x.dataset.fv] || {})[x.dataset.k] = x.dataset.k === 'pct' ? num(x.value) : x.value.trim(); return m; }, {});
      const cur = Object.keys(shown).sort((p, q) => p - q).map(k => ({ fiber: shown[k].fiber || '', pct: shown[k].pct ?? null }));
      if (act === 'fvadd') rf.value = [...cur, { fiber: '', pct: null }];
      if (act === 'fvdel') rf.value = cur.filter((_, j) => j !== i);
      const wasOpen = $('#re-' + tid)?.classList.contains('open'); redrawRow(tid); if (!wasOpen) $('#re-' + tid)?.classList.remove('open'); save(tid); return;
    }
    if (act === 'rename') {
      const { t } = findRow(tid);
      const nn = await modal(`<h3>Rename this test</h3><p class="muted small">For example Modulus at 30% → Modulus at 20%. The requirement and result stay.</p><label>Test name<input id="rnm" value="${esc(t.name)}"></label>`,
        d => { const v = d.querySelector('#rnm').value.trim(); return v || undefined; });
      if (!nn || nn === t.name) return;
      const old = t.name; t.name = nn;
      $('#nm-' + tid).textContent = nn; const dn = $(`#re-${tid} [data-d=name]`); if (dn) dn.value = nn;
      try { await API.updateSample(id, { tests: s.tests }); await API.addEvent(id, 'Test renamed', `${old} → ${nn}`); toast('Renamed'); } catch (er) { toast(errMsg(er), true); }
    }
    if (act === 'specclaims') {
      const spec = await findSpec(s.reference_no, s.buyer_name);
      if (!spec) { toast(`No specification with reference no. “${s.reference_no || '—'}”${s.buyer_name ? ' and buyer “' + s.buyer_name + '”' : ''}`, true); return; }
      const r = applySpecClaims(s.tests.sections, spec, t => { const rr = R[t.id]; if (!rr) return null; rr.req = { ...rr.req }; return rr.req; });
      if (!r.fields.length) { toast(`Specification ${spec.ref_no} has no claims for these tests`, true); return; }
      s.tests.specApplied = { id: spec.id, ref_no: spec.ref_no, buyer: spec.buyer || '', status: spec.status, fields: r.fields };
      r.touched.forEach(tid2 => { const { t: tt } = findRow(tid2); R[tid2].verdict = evaluate(tt, R[tid2].req, R[tid2].value); });
      await Promise.all(r.touched.map(tid2 => doSave(tid2)));
      await API.updateSample(id, { tests: s.tests }); await API.addEvent(id, 'Claims from specification', spec.ref_no + ' – ' + r.fields.join(', '));
      toast(`Claims (${r.fields.join(', ')}) taken from specification ${spec.ref_no}`); viewSample(id);
    }
    if (act === 'secedit') $('#se-' + secId).classList.toggle('open');
    if (act === 'editreg') return editRegistration();
    if (act === 'remove') {
      const { sec: sc, i, t } = findRow(tid);
      if (!await ask(`Remove "${t.name}" from this report?`)) return;
      const keep = clone(s.tests);
      sc.tests.splice(i, 1);
      if (!sc.tests.length) s.tests.sections = s.tests.sections.filter(x => x !== sc);
      try { clearTimeout(timers[tid]); delete pending[tid]; await API.updateSample(id, { tests: s.tests }); }
      catch (er) { s.tests = keep; toast('Not removed: ' + errMsg(er), true); viewSample(id); return; }
      delete R[tid]; API.deleteResult(id, tid).catch(() => { }); apLog();
      API.addEvent(id, 'Test removed', t.name).catch(() => { });
      redrawSecs(); toast('Test removed');
    }
    if (act === 'addtest') {
      const row = await pickTest(sec); if (!row) return;
      sec.tests.push(row); ensure(row);
      await API.updateSample(id, { tests: s.tests });
      redrawSecs(); $('#re-' + row.id)?.classList.add('open');
      $('#row-' + row.id)?.scrollIntoView({ block: 'center' }); toast('Test added');
    }
    if (act === 'delsec') {
      if (!await ask(`Remove the test method "${sec.title}" and all its results from this report?`)) return;
      const left = s.tests.sections.filter(x => x !== sec);
      try { sec.tests.forEach(t => { clearTimeout(timers[t.id]); delete pending[t.id]; }); await API.updateSample(id, { tests: { ...s.tests, sections: left } }); }
      catch (er) { toast('Not removed: ' + errMsg(er), true); return; }
      s.tests.sections = left; apLog();
      sec.tests.forEach(t => { delete R[t.id]; API.deleteResult(id, t.id).catch(() => { }); });
      API.addEvent(id, 'Test method removed', sec.title).catch(() => { });
      redrawSecs(); toast('Test method removed');
    }
    if (act === 'addmethod') {
      const codes = await pickMethods('Add test methods to ' + s.report_no, m => (s.stage === 'tape_setting' ? (m.stage === 'tape_setting' || !m.stage) : !m.stage)); if (!codes?.length) return;
      const used = new Set(s.tests.sections.map(x => x.id)); s.params = s.params || {};
      codes.forEach(c => { const sc = snapMethod(S.methods[c], used); s.tests.sections.push(sc); sc.tests.forEach(ensure); sc.params.forEach(p => { if (p.def) (s.params[sc.id] = s.params[sc.id] || {})[p.key] = p.def; }); });
      try { await API.updateSample(id, { tests: s.tests, params: s.params }); } catch (er) { toast('Not added: ' + errMsg(er), true); viewSample(id); return; }
      apLog(); API.addEvent(id, 'Test method added', codes.map(c => S.methods[c]?.title || c).join(', ')).catch(() => { });
      redrawSecs(); toast(codes.length + ' test method' + (codes.length > 1 ? 's' : '') + ' added');
    }
    if (act === 'addcond') {
      const label = await ask('Name of the condition (e.g. Water temperature, Cycles)', true); if (!label) return;
      (sec.params = sec.params || []).push({ key: uid(), label });
      await API.updateSample(id, { tests: s.tests }); redrawSecs(); $('#se-' + secId)?.classList.add('open');
    }
    if (act === 'delcond') {
      sec.params = sec.params.filter(p => p.key !== b.dataset.key);
      await API.updateSample(id, { tests: s.tests }); redrawSecs(); $('#se-' + secId)?.classList.add('open');
    }
  };

  /* --- photos --- */
  const drawPhotos = async () => {
    const urls = await API.photoUrls(s.photos || []);
    $('#photos').innerHTML = (s.photos || []).map((p, i) => `<figure><img src="${esc(urls[p] || '')}" alt="Specimen ${i + 1}"><figcaption>Specimen ${i + 1}${editable ? ` <button class="link bad" data-rmph="${i}">remove</button>` : ''}</figcaption></figure>`).join('') || '<p class="muted">No photos yet. Take a photo of each tested specimen.</p>';
    $$('[data-rmph]').forEach(b => b.onclick = async () => {
      if (!await ask('Remove this photo?')) return;
      const [p] = s.photos.splice(+b.dataset.rmph, 1);
      await API.updateSample(id, { photos: s.photos }); API.removePhoto(p); drawPhotos();
    });
  };
  $('#ph') && ($('#ph').onchange = async e => {
    for (const file of e.target.files) {
      try {
        toast('Uploading photo…');
        const blob = await shrink(file, DEMO ? 900 : 1600);
        const p = await API.uploadPhoto(id, blob);
        s.photos = [...(s.photos || []), p];
        await API.updateSample(id, { photos: s.photos });
      } catch (er) { toast(errMsg(er), true); }
    }
    e.target.value = ''; drawPhotos(); toast('Photo added');
  });

  drawPhotos(); progress();
}

function shrinkPng(file, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => (b ? res(b) : rej(new Error('Could not read image'))), 'image/png'); URL.revokeObjectURL(img.src); };
    img.onerror = () => rej(new Error('Could not read image')); img.src = URL.createObjectURL(file);
  });
}
function shrink(file, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => (b ? res(b) : rej(new Error('Could not read image'))), 'image/jpeg', 0.8);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => rej(new Error('Could not read image'));
    img.src = URL.createObjectURL(file);
  });
}

/* ----------------------------- report ------------------------------ */
function rangeBar(t, req, val) {
  const L = limits(t, req); const vs = (Array.isArray(val) ? val : [val]).map(num).filter(x => x !== null);
  if (!L || !vs.length) return '';
  const span = (L.max - L.min) || 1, lo = Math.min(L.min - span * 0.6, ...vs), hi = Math.max(L.max + span * 0.6, ...vs);
  const pct = x => ((x - lo) / (hi - lo) * 100).toFixed(1);
  return `<div class="rbar"><div class="band" style="left:${pct(L.min)}%;width:${(pct(L.max) - pct(L.min)).toFixed(1)}%"></div>
    ${vs.map(v => `<i class="${v >= L.min && v <= L.max ? 'in' : 'out'}" style="left:${pct(v)}%"></i>`).join('')}
    <span class="lo" style="left:${pct(L.min)}%">${L.min}</span><span class="hi" style="left:${pct(L.max)}%">${L.max}</span></div>`;
}

async function viewReport(id) {
  page('<div class="loading">Loading…</div>');
  const [s, res] = await Promise.all([API.getSample(id), API.results(id)]);
  const R = Object.fromEntries(res.map(r => [r.test_id, r])), dec0 = s.tests.gradeDecimal, tape = s.tests.style === 'tape' || s.stage === 'tape_setting';
  const decT = (t, sec) => !!dec0 || /AATCC/i.test(t.method || (sec || s.tests.sections.find(x => x.tests.some(y => y.id === t.id)))?.method || '');
  // technician = the person who entered most of the results
  const cnt = {}; res.forEach(r => { if (r.updated_by && r.value !== null && r.value !== undefined) cnt[r.updated_by] = (cnt[r.updated_by] || 0) + 1; });
  const tech = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const sigPaths = [tech, s.tested_by, s.approved_by].map(u => u && S.people[u]?.signature).filter(Boolean);
  const urls = await API.photoUrls([...(s.photos || []), ...sigPaths]);
  const signBox = (title, uid, when, how) => { const sig = uid && when && S.people[uid]?.signature;
    return `<div><span>${esc(title)}</span>${sig ? `<img class="sigimg" src="${esc(urls[sig] || '')}" alt="Signature of ${esc(who(uid))}">` : '<i class="sigspace"></i>'}<b>${esc(who(uid) || ' ')}</b><small>${when ? how + ' · ' + fmtDate(when) : 'Signature / Date'}</small></div>`; };
  const rows = allRows(s), sm = summaryOf(s.tests.sections, R), ov = s.overall || overallOf(rows, R);
  const P = (sec, k) => s.params?.[sec]?.[k];
  const job = STAGES[s.stage].job !== 'none';
  const keyRows = tape ? rows.filter(t => ['claim', 'pair', 'min', 'range'].includes(t.kind)) : [];
  page(`
  <div class="noprint row-between"><a class="link" href="#/s/${id}">← Back to results</a><button class="btn primary" id="prt">Print / Save PDF</button></div>
  ${s.status !== 'approved' ? `<div class="noprint alert">Draft – this report is not approved yet (${STATUS[s.status].label}).</div>` : ''}
  <article class="report ${tape ? 'tape' : ''}">
    <header class="rh">
      <img src="${esc(LOGO)}" alt="Naturub" class="rlogo">
      <div class="rco"><h1>${esc(CFG.COMPANY)}</h1><p>${esc(CFG.COMPANY_LINE)}</p></div>
      <table class="rdoc"><tr><th>Doc No</th><td>${esc(CFG.DOC_NO)}</td></tr><tr><th>Issue date</th><td>${esc(CFG.ISSUE_DATE || '—')}</td></tr><tr><th>Revision</th><td>${esc(CFG.REVISION)}</td></tr></table>
    </header>
    <div class="rtitle"><div><h2>${tape ? 'Tape Setting Test Report' : 'Laboratory Test Report'}${s.retest_of ? ' – Retest' : ''}</h2><p>${esc(s.tests.formatLabel || '')}${s.buyer_name ? ' · ' + esc(s.buyer_name) : ''}</p></div>
      <div class="stamp s-${ov || 'none'}"><small>Overall result</small><b>${ov || 'PENDING'}</b></div></div>
    <div class="rinfo">
      ${[['Report number', s.report_no], ...(s.retest_of ? [['Retest of report no.', s.retest_of]] : []), ['Date checked', fmtDate(s.tested_at || s.received_at)], ['Stage', STAGES[s.stage].label], ['Sample / Production', s.sample_type],
         ...(job ? [['Job / PO number', s.job_po]] : []), ['Reference / Format no.', s.reference_no], ['Buyer', s.buyer_name], ...(STAGES[s.stage].extra ? [] : [['Customer', s.customer_name]]), ...(STAGES[s.stage].machine || s.machine_no ? [['Machine number', s.machine_no]] : []), ...(STAGES[s.stage].sreq || s.sample_req_no ? [['Sample request no.', s.sample_req_no]] : []),
         ['Item description', s.item_description + (s.color ? ' – ' + s.color : '')], ['Received', fmtDate(s.received_at)]]
        .map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v || '—')}</b></div>`).join('')}
    </div>
    ${tape && keyRows.length ? `<div class="keys">${keyRows.map(t => { const r = R[t.id] || {}, fv = finalVerdict(r);
      return `<div class="key k-${fv || 'none'}"><div class="row-between"><span>${esc(t.name)}</span><em>${fv || '—'}</em></div><b>${esc(valueText(t, r.value, decT(t)) || '—')} <small>${esc(t.unit)}</small></b><small class="muted">${esc(reqText(t, r.req || t.req, decT(t)))}</small>${rangeBar(t, r.req || t.req, r.value)}</div>`; }).join('')}</div>` : ''}
    <div class="rsum"><span><b>${sm.total}</b> tests</span><span class="g"><b>${sm.pass}</b> pass</span><span class="r"><b>${sm.fail}</b> fail</span><span class="d"><b>${sm.data}</b> data</span></div>
    <table class="rt tests">
      <thead><tr><th>Test</th><th>Method</th><th>Requirement</th><th>Result</th><th>Verdict</th></tr></thead>
      <tbody>${s.tests.sections.map((sec, si) => `${sec.cat && sec.cat !== s.tests.sections[si - 1]?.cat ? `<tr class="catrow"><td colspan="5">${esc(sec.cat)}</td></tr>` : ''}
        <tr class="secrow"><td colspan="5"><b>${esc(sec.title)}</b>${sec.method ? ` <span>[${esc(sec.method)}]</span>` : ''}
          ${(sec.params || []).map(p => `<span class="cond">${esc(p.label)}: <b>${esc(P(sec.id, p.key) || '—')}</b></span>`).join('')}</td></tr>
        ${sec.tests.map(t => {
          const r = R[t.id] || { req: t.req }, fv = finalVerdict(r);
          return `<tr><td>${esc(t.name)}${t.unit ? ` <small>(${esc(t.unit)})</small>` : ''}${t.kind === 'stain' ? '<br><small>Ace / Cot / Nyl / Pol / Acr / Wool</small>' : ''}${r.comment ? `<br><small class="cm">${esc(r.comment)}</small>` : ''}</td>
            <td>${esc(t.method || sec.method)}</td><td>${esc(reqText(t, r.req || t.req, decT(t, sec)))}</td><td class="res">${esc(valueText(t, r.value, decT(t, sec)))}</td>
            <td>${fv ? `<span class="v v-${fv}">${fv}</span>` : ''}</td></tr>`;
        }).join('')}`).join('')}
      </tbody>
    </table>
    ${(s.photos || []).length ? `<div class="rbox"><h3>Tested specimens</h3><div class="rphotos">${s.photos.map((p, i) => `<figure><img src="${esc(urls[p] || '')}"><figcaption>Specimen ${i + 1}</figcaption></figure>`).join('')}</div></div>` : ''}
    <div class="rbox"><h3>Remarks</h3><p>${esc(s.remarks || '—')}</p></div>
    <div class="sign">
      ${signBox('Tested by – Laboratory Technician', tech, s.tested_at, 'Signed electronically')}
      ${signBox('Approved by – Head of the Laboratory', s.approved_by, s.approved_at, 'Approved electronically')}
    </div>
    <footer class="rfoot">The results relate only to the items tested. This report shall not be reproduced except in full without the written approval of the laboratory. · ${esc(s.report_no)} · Printed ${fmtDT(new Date())}</footer>
  </article>`);
  $('#prt').onclick = () => printAs([s.report_no, s.buyer_name, s.reference_no].map(safeName).filter(Boolean).join('_'));
}

/* -------------------------- summary reports ------------------------ */
const RP = { range: '30', group: 'day', stage: '', buyer: '', from: '', to: '' };
async function viewReports() {
  if (!can('reports')) { location.hash = '#/'; return; }
  page('<div class="loading">Loading…</div>');
  const startOf = () => {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    if (RP.range === 'custom') return RP.from ? new Date(RP.from) : new Date(d.getTime() - 30 * 864e5);
    if (RP.range === 'today') return d;
    if (RP.range === 'week') { const k = (d.getDay() + 6) % 7; return new Date(d.getTime() - k * 864e5); }
    if (RP.range === 'month') return new Date(d.getFullYear(), d.getMonth(), 1);
    if (RP.range === 'year') return new Date(d.getFullYear(), 0, 1);
    return new Date(d.getTime() - (+RP.range - 1) * 864e5);
  };
  const from = startOf(), to = RP.range === 'custom' && RP.to ? new Date(new Date(RP.to).getTime() + 864e5) : new Date(Date.now() + 864e5);
  const all = await API.listSamples(from.toISOString());
  const list = all.filter(s => new Date(s.received_at) < to && (!RP.stage || s.stage === RP.stage) && (!RP.buyer || (s.buyer_name || '') === RP.buyer));
  const buyers = [...new Set(all.map(s => s.buyer_name || '').filter(Boolean))].sort();

  const keyOf = dt => {
    const d = new Date(dt); d.setHours(0, 0, 0, 0);
    if (RP.group === 'month') return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    if (RP.group === 'week') { const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); }
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const labelOf = k => {
    if (RP.group === 'month') return new Date(k + '-01').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    const d = new Date(k); return (RP.group === 'week' ? 'Wk of ' : '') + d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  };
  const periods = {};
  for (let d = new Date(from); d < to && d <= new Date(); d = new Date(d.getTime() + 864e5)) periods[keyOf(d)] = { rec: 0, pass: 0, fail: 0, data: 0, appr: 0 };
  const done = list.filter(s => s.overall && ['submitted', 'approved'].includes(s.status));
  list.forEach(s => { const p = periods[keyOf(s.received_at)]; if (!p) return; p.rec++; if (s.overall && ['submitted', 'approved'].includes(s.status)) p[s.overall.toLowerCase()]++; if (s.status === 'approved') p.appr++; });
  const appr = list.filter(s => s.status === 'approved' && s.approved_at);
  const tat = appr.length ? appr.reduce((a, s) => a + (new Date(s.approved_at) - new Date(s.received_at)), 0) / appr.length / 36e5 : null;
  const pass = done.filter(s => s.overall === 'PASS').length, fail = done.filter(s => s.overall === 'FAIL').length;
  const rate = pass + fail ? Math.round(100 * pass / (pass + fail)) : null;
  const pending = list.filter(s => s.status !== 'approved').length;
  const group = (keyFn) => {
    const m = {};
    list.forEach(s => { const k = keyFn(s) || '—'; const g = m[k] = m[k] || { rec: 0, appr: 0, pass: 0, fail: 0, data: 0, tat: 0 };
      g.rec++; if (s.status === 'approved') { g.appr++; g.tat += (new Date(s.approved_at) - new Date(s.received_at)) / 36e5; }
      if (s.overall && ['submitted', 'approved'].includes(s.status)) g[s.overall.toLowerCase()]++; });
    return Object.entries(m).sort((a, b) => b[1].rec - a[1].rec);
  };
  // most failed – counted by test group (and by test method for methods in no group)
  const topFailsOf = arr => arr.filter(g => g.fail).sort((x, y) => y.fail - x.fail).slice(0, 10).map(g => [g.name, g.fail, g.tests]);
  const people = {}; list.forEach(s => { if (s.tested_by) { const p = people[s.tested_by] = people[s.tested_by] || { sub: 0, appr: 0 }; p.sub++; } if (s.approved_by) { const p = people[s.approved_by] = people[s.approved_by] || { sub: 0, appr: 0 }; p.appr++; } });
  const pk = Object.entries(periods), maxRec = Math.max(1, ...pk.map(([, p]) => p.rec));
  const TG = await loadTestGroups(), GSall = await groupStats(list, TG);
  const GS = GSall.filter(g => !g.loose), GL = GSall.filter(g => g.loose && g.tests);
  const topFails = topFailsOf(GSall);
  const fmtTat = h => (h === null ? '—' : h < 48 ? h.toFixed(1) + ' h' : (h / 24).toFixed(1) + ' days');
  const pr = (p, f) => (p + f ? Math.round(100 * p / (p + f)) + '%' : '—');
  const tbl = (title, rows, name) => `<section class="card"><h2>${title}</h2><div class="scroll"><table class="dtable"><thead><tr><th>${name}</th><th>Received</th><th>Approved</th><th>Pass</th><th>Fail</th><th>Data</th><th>Pass rate</th><th>Avg turnaround</th></tr></thead>
    <tbody>${rows.map(([k, g]) => `<tr><td>${esc(k)}</td><td>${g.rec}</td><td>${g.appr}</td><td class="g">${g.pass}</td><td class="r">${g.fail}</td><td>${g.data}</td><td><div class="minibar"><i style="width:${g.pass + g.fail ? 100 * g.pass / (g.pass + g.fail) : 0}%"></i></div>${pr(g.pass, g.fail)}</td><td>${fmtTat(g.appr ? g.tat / g.appr : null)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No data</td></tr>'}</tbody></table></div></section>`;

  page(`
  <div class="row-between"><h1>Summary reports</h1><div class="noprint fbtns"><button class="btn" id="rcsv">CSV</button><button class="btn" id="rxls">${ic('doc')} Excel</button><button class="btn" id="rprint">Print</button></div></div>
  <div class="card rfilters noprint">
    <div class="tabs">${[['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']].map(([k, v]) => `<button data-g="${k}" class="${RP.group === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="grid4">
      <label>Period<select id="rr">${[['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['year', 'This year'], ['custom', 'Custom dates']].map(([k, v]) => `<option value="${k}" ${RP.range === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      ${RP.range === 'custom' ? `<label>From<input type="date" id="rfrom" value="${esc(RP.from)}"></label><label>To<input type="date" id="rto" value="${esc(RP.to)}"></label>` : ''}
      <label>Stage<select id="rst"><option value="">All stages</option>${Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${RP.stage === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label>Buyer<select id="rbu"><option value="">All buyers</option>${buyers.map(b => `<option ${RP.buyer === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
    </div>
  </div>
  <p class="muted small">${fmtDate(from)} – ${fmtDate(new Date(Math.min(to - 864e5, Date.now())))} · by date received</p>
  <div class="kpis six">
    <div class="kpi"><span class="kdot b"></span><b>${list.length}</b><span>Samples received</span></div>
    <div class="kpi"><span class="kdot g"></span><b>${appr.length}</b><span>Reports approved</span></div>
    <div class="kpi"><span class="kdot w"></span><b>${pending}</b><span>Still in progress</span></div>
    <div class="kpi"><span class="kdot g"></span><b>${rate === null ? '—' : rate + '%'}</b><span>Pass rate</span></div>
    <div class="kpi"><span class="kdot r"></span><b>${fail}</b><span>Failed reports</span></div>
    <div class="kpi"><span class="kdot t"></span><b>${fmtTat(tat)}</b><span>Avg turnaround</span></div>
  </div>
  <section class="card"><div class="row-between"><h2>${{ day: 'Daily', week: 'Weekly', month: 'Monthly' }[RP.group]} trend</h2>
    <div class="legend"><span><i class="lg-rec"></i>Received</span><span><i class="lg-p"></i>Pass</span><span><i class="lg-f"></i>Fail</span><span><i class="lg-d"></i>Data</span></div></div>
    <div class="trend">${pk.map(([k, p]) => `<div class="tcol" title="${esc(labelOf(k))}: ${p.rec} received, ${p.pass} pass, ${p.fail} fail, ${p.data} data">
      <div class="tbars"><div class="trec" style="height:${100 * p.rec / maxRec}%"><span>${p.rec || ''}</span></div>
      <div class="tres" style="height:${100 * (p.pass + p.fail + p.data) / maxRec}%"><i class="p" style="flex:${p.pass}"></i><i class="f" style="flex:${p.fail}"></i><i class="d" style="flex:${p.data}"></i></div></div>
      <small>${esc(labelOf(k))}</small></div>`).join('')}</div>
  </section>
  <section class="card" id="tgcard"><div class="row-between"><h2>Tests by test group – pass / fail</h2><a class="btn noprint" href="#/groups">${ic('edit')} Arrange test groups</a></div>
    <p class="muted small">Submitted and approved reports in the period. Each test method on a report counts once: FAIL if any of its results failed. Methods that are in no group are listed after the groups.</p>
    <div class="scroll"><table class="dtable tgtable"><thead><tr><th>Test group</th><th>Reports</th><th>Tests</th><th>Pass</th><th>Fail</th><th>Data</th><th>Pass rate</th></tr></thead>
    <tbody>${GS.map(g => `<tr class="tgrow"><td><b>${esc(g.name)}</b><br><small class="muted">${g.codes.length} test method${g.codes.length === 1 ? '' : 's'}</small></td><td>${g.reports}</td><td>${g.tests}</td><td class="g">${g.pass}</td><td class="r">${g.fail}</td><td>${g.data}</td><td><div class="minibar"><i style="width:${g.pass + g.fail ? 100 * g.pass / (g.pass + g.fail) : 0}%"></i></div>${pr(g.pass, g.fail)}</td></tr>
      ${Object.entries(g.methods).map(([k, x]) => `<tr class="tgsub"><td>${esc(k)}</td><td></td><td>${x.tests}</td><td class="g">${x.pass}</td><td class="r">${x.fail}</td><td>${x.data}</td><td>${pr(x.pass, x.fail)}</td></tr>`).join('')}`).join('') || '<tr><td colspan="7" class="muted">No test groups yet – press Arrange test groups.</td></tr>'}
    ${GL.length ? `<tr class="tghead"><td colspan="7">Not in a group</td></tr>${GL.map(g => `<tr class="tgloose"><td>${esc(g.name)}</td><td>${g.reports}</td><td>${g.tests}</td><td class="g">${g.pass}</td><td class="r">${g.fail}</td><td>${g.data}</td><td>${pr(g.pass, g.fail)}</td></tr>`).join('')}` : ''}</tbody></table></div>
  </section>
  ${tbl('By stage', group(s => STAGES[s.stage]?.label), 'Stage')}
  ${tbl('By buyer', group(s => s.buyer_name), 'Buyer')}
  <div class="two">
    <section class="card"><h2>Most failed tests <small class="muted">(by test group)</small></h2>${topFails.length ? `<div class="hbars">${topFails.map(([n, c, t]) => `<div title="${c} of ${t} tests failed"><span>${esc(n)}</span><div><i style="width:${100 * c / topFails[0][1]}%"></i><b>${c}</b></div></div>`).join('')}</div>` : '<p class="muted">No failed tests in this period.</p>'}</section>
    <section class="card"><h2>Work by person</h2><table class="dtable"><thead><tr><th>Name</th><th>Submitted</th><th>Approved</th></tr></thead><tbody>${Object.entries(people).map(([id, p]) => `<tr><td>${esc(who(id) || id)}</td><td>${p.sub}</td><td>${p.appr}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No data</td></tr>'}</tbody></table></section>
  </div>`);
  const re = () => viewReports();

  $$('[data-g]').forEach(b => b.onclick = () => { RP.group = b.dataset.g; re(); });
  $('#rr').onchange = e => { RP.range = e.target.value; if (RP.range === 'year' && RP.group === 'day') RP.group = 'month'; re(); };
  $('#rst').onchange = e => { RP.stage = e.target.value; re(); };
  $('#rbu').onchange = e => { RP.buyer = e.target.value; re(); };
  $('#rfrom') && ($('#rfrom').onchange = e => { RP.from = e.target.value; re(); });
  $('#rto') && ($('#rto').onchange = e => { RP.to = e.target.value; re(); });
  $('#rxls').onclick = () => {
    const g = rows => rows.map(([k, x]) => [k, x.rec, x.appr, x.pass, x.fail, x.data, x.pass + x.fail ? Math.round(100 * x.pass / (x.pass + x.fail)) / 100 : '', x.appr ? Math.round(10 * x.tat / x.appr) / 10 : '']);
    const gh = n => [n, 'Received', 'Approved', 'Pass', 'Fail', 'Data', 'Pass rate', 'Avg turnaround (h)'];
    downloadXlsx(`lab-summary-${RP.group}-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      { name: 'Summary', rows: [['Naturub Lab – summary report'], ['Period', `${fmtDate(from)} – ${fmtDate(new Date(Math.min(to - 864e5, Date.now())))}`], ['Grouped', RP.group], ['Stage', RP.stage ? STAGES[RP.stage].label : 'All'], ['Buyer', RP.buyer || 'All'], [],
        ['Samples received', list.length], ['Reports approved', appr.length], ['Still in progress', pending], ['Pass rate', rate === null ? '' : rate / 100], ['Failed reports', fail], ['Avg turnaround (h)', tat === null ? '' : Math.round(tat * 10) / 10]] },
      { name: { day: 'Daily', week: 'Weekly', month: 'Monthly' }[RP.group], rows: [['Period', 'Received', 'Approved', 'Pass', 'Fail', 'Data'], ...pk.map(([k, p]) => [labelOf(k), p.rec, p.appr, p.pass, p.fail, p.data])] },
      { name: 'Test groups', rows: [['Test group / test method', 'Reports', 'Tests', 'Pass', 'Fail', 'Data', 'Pass rate'],
        ...[...GS, ...GL.map(x => ({ ...x, name: x.name + ' (not in a group)', methods: {} }))].flatMap(x => [[x.name, x.reports, x.tests, x.pass, x.fail, x.data, x.pass + x.fail ? Math.round(100 * x.pass / (x.pass + x.fail)) / 100 : ''],
          ...Object.entries(x.methods).map(([k, m]) => ['   ' + k, '', m.tests, m.pass, m.fail, m.data, m.pass + m.fail ? Math.round(100 * m.pass / (m.pass + m.fail)) / 100 : ''])])] },
      { name: 'By stage', rows: [gh('Stage'), ...g(group(s => STAGES[s.stage]?.label))] },
      { name: 'By buyer', rows: [gh('Buyer'), ...g(group(s => s.buyer_name))] },
      { name: 'Failed tests', rows: [['Test group / test method', 'Times failed', 'Tests'], ...topFails] },
      { name: 'By person', rows: [['Name', 'Submitted', 'Approved'], ...Object.entries(people).map(([id, p]) => [who(id) || id, p.sub, p.appr])] },
      { name: 'Samples', rows: sampleXlRows(list) },
    ]);
  };
  $('#rprint').onclick = () => { try { window.print(); } catch (e) { toast('Printing is not available here', true); } };
  $('#rcsv').onclick = () => downloadCsv(`lab-summary-${RP.group}-${new Date().toISOString().slice(0, 10)}.csv`,
    [['Period', 'Received', 'Approved', 'Pass', 'Fail', 'Data'], ...pk.map(([k, p]) => [labelOf(k), p.rec, p.appr, p.pass, p.fail, p.data]), [], ['Samples'], ...sampleCsvRows(list)]);
}

/* ------------------ shared editor for a test method ----------------- */
function catList() {
  const cats = new Set([...window.LAB.CATS, ...Object.values(S.methods).map(m => m.cat).filter(Boolean)]);
  return `<datalist id="catlist">${[...cats].map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
}
function secEditorHtml(sec, si, dec, list) {
  return `<section class="card sec">
    <div class="sechead"><div><span class="catlbl">${esc(sec.cat || '')}</span><h2 id="sh-${si}">${esc(sec.title)} ${sec.method ? `<small>[${esc(sec.method)}]</small>` : ''}</h2></div>
      ${list ? `<div class="fbtns"><button class="btn small" data-mv="${si}" data-dir="-1" ${si ? '' : 'disabled'} title="Move up">↑</button><button class="btn small" data-mv="${si}" data-dir="1" ${si < list - 1 ? '' : 'disabled'} title="Move down">↓</button>
        <button class="btn small bad" data-delsec="${si}">Remove</button></div>` : ''}</div>
    <div class="grid3"><label>Test method name<input data-s="${si}" data-sf="title" value="${esc(sec.title)}"></label>
      <label>Standard / method no.<input data-s="${si}" data-sf="method" value="${esc(sec.method || '')}"></label>
      <label>Category (report heading)<input data-s="${si}" data-sf="cat" list="catlist" value="${esc(sec.cat || '')}"></label></div>
    ${!list ? (() => { const tt = tatOf(sec); return `<div class="grid3"><label>TAT – testing time (hours)<input data-s="${si}" data-sf="tat" inputmode="decimal" value="${esc(sec.tat ?? tt.h)}"></label>
      <label>Overnight test<select data-s="${si}" data-sf="overnight"><option value="" ${tt.overnight ? '' : 'selected'}>No – runs in lab hours</option><option value="1" ${tt.overnight ? 'selected' : ''}>Yes – counted as one whole day</option></select></label>
      <p class="muted small">Used to set the due date when a request is received (lab 07:00–19:00, closed Friday, +1 h administration).</p></div>`; })() : ''}
    <p class="muted small">Test conditions (name – default value)</p>
    ${(sec.params || []).map((p, pi) => `<div class="condrow"><input data-s="${si}" data-pi="${pi}" data-pf="label" value="${esc(p.label)}"><input data-s="${si}" data-pi="${pi}" data-pf="def" placeholder="default" value="${esc(p.def || '')}"><button class="link bad" data-delp="${si}_${pi}">Remove</button></div>`).join('')}
    <button class="btn small" data-addp="${si}">+ Add condition</button>
    <p class="muted small" style="margin-top:.9rem">Result lines</p>
    <div class="ftests">${sec.tests.map((t, ti) => `<div class="ftest">
      <div class="row-between"><b id="tn-${si}_${ti}">${esc(t.name)}</b><span class="fbtns"><button class="btn small" data-tmv="${si}_${ti}" data-dir="-1" ${ti ? '' : 'disabled'}>↑</button><button class="btn small" data-tmv="${si}_${ti}" data-dir="1" ${ti < sec.tests.length - 1 ? '' : 'disabled'}>↓</button><button class="btn small bad" data-tdel="${si}_${ti}">Remove</button></span></div>
      <div class="muted small" id="rqe-${si}_${ti}">Requirement: ${esc(reqText(t, t.req, dec))}</div>
      <div class="grid4">${defFields(t, `data-st="${si}_${ti}"`)}${reqFields(t, t.req, `data-st="${si}_${ti}"`, dec)}</div></div>`).join('')}</div>
    <button class="btn addbtn" data-addt="${si}">+ Add result line</button>
  </section>`;
}
/* handles edits in secEditorHtml; returns true when the event was its own */
async function secEditorChange(e, secs, draw) {
  // text edits update the page in place: redrawing here would swallow a click on Save
  const el = e.target, val = el.type === 'checkbox' ? el.checked : el.value, d = el.dataset;
  if (d.sf) {
    const sec = secs[+d.s]; sec[d.sf] = d.sf === 'tat' ? num(val) : d.sf === 'overnight' ? !!val : val;
    const h = $('#sh-' + d.s); if (h) h.innerHTML = `${esc(sec.title)} ${sec.method ? `<small>[${esc(sec.method)}]</small>` : ''}`;
    return true;
  }
  if (d.pf) { secs[+d.s].params[+d.pi][d.pf] = val; return true; }
  if (d.st) {
    const [si, ti] = d.st.split('_').map(Number), t = secs[si].tests[ti];
    if (d.d) { t[d.d] = val; if (d.d === 'kind') { t.req = defaultReq(val); draw(); return true; } }
    if (d.f) { t.req = { ...t.req }; if (d.f === 'auto') { t.req.auto = val ? 'width' : null; draw(); return true; } t.req[d.f] = val === '' ? null : val; }
    const n = $('#tn-' + d.st); if (n) n.textContent = t.name;
    const q = $('#rqe-' + d.st); if (q) q.textContent = 'Requirement: ' + reqText(t, t.req, false);
    return true;
  }
  return false;
}
async function secEditorClick(b, secs, draw) {
  const d = b.dataset;
  if (d.mv !== undefined) { const i = +d.mv, j = i + +d.dir; [secs[i], secs[j]] = [secs[j], secs[i]]; draw(); return true; }
  if (d.delsec !== undefined) { if (await ask(`Remove "${secs[+d.delsec].title}" from this buyer?`)) { secs.splice(+d.delsec, 1); draw(); } return true; }
  if (d.addp !== undefined) { const sec = secs[+d.addp]; (sec.params = sec.params || []).push({ key: uid(), label: 'New condition' }); draw(); return true; }
  if (d.delp !== undefined) { const [si, pi] = d.delp.split('_').map(Number); secs[si].params.splice(pi, 1); draw(); return true; }
  if (d.tmv !== undefined) { const [si, ti] = d.tmv.split('_').map(Number), a = secs[si].tests, j = ti + +d.dir; [a[ti], a[j]] = [a[j], a[ti]]; draw(); return true; }
  if (d.tdel !== undefined) { const [si, ti] = d.tdel.split('_').map(Number); secs[si].tests.splice(ti, 1); draw(); return true; }
  if (d.addt !== undefined) { const row = await pickTest(secs[+d.addt]); if (row) { row.method = row.method || secs[+d.addt].method; secs[+d.addt].tests.push(row); draw(); } return true; }
  return false;
}

/* result lines of a method, unless it has one line named like the method */
const mLines = m => (m.tests.length === 1 && m.tests[0].name === m.title ? '' : m.tests.map(t => esc(t.name)).join(' · '));

/* choose test methods from the list (grouped by category) */
function methodChecklist(name, filter, checked = () => false) {
  const ms = Object.values(S.methods).filter(m => m.active !== false && filter(m));
  const cats = [...new Set([...window.LAB.CATS, ...ms.map(m => m.cat || 'OTHER')])];
  return cats.map(c => {
    const g = ms.filter(m => (m.cat || 'OTHER') === c); if (!g.length) return '';
    return `<div class="tsec"><b class="catlbl">${esc(c)}</b><div class="checks">${g.map(m => `<label class="chk mchk"><input type="checkbox" name="${name}" value="${esc(m.code)}" ${checked(m) ? 'checked' : ''}>
      <span><b>${esc(m.title)}</b> <small>[${esc(m.method)}]</small>${mLines(m) ? `<br><small class="muted">${mLines(m)}</small>` : ''}</span></label>`).join('')}</div></div>`;
  }).join('');
}
function pickMethods(title, filter) {
  return modal(`<h3>${esc(title)}</h3><div class="mlist">${methodChecklist('pm', filter)}</div>`,
    d => [...d.querySelectorAll('input[name=pm]:checked')].map(x => x.value));
}
const codeFrom = (txt, taken) => {
  let c = String(txt).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'NEW';
  const base = c; let n = 2; while (taken[c]) c = base + '_' + n++; return c;
};

/* --------------------------- buyer formats -------------------------- */
async function viewFormats() {
  if (!can('formats')) { location.hash = '#/'; return; }
  await loadFormats();
  const list = Object.values(S.formats).filter(f => !f.stage);
  page(`<div class="row-between"><h1>Buyers & report formats</h1><div class="fbtns"><a class="btn" href="#/methods">${ic('flask')} Test methods</a><a class="btn primary" href="#/format/new">+ Register new buyer</a></div></div>
  <p class="muted">Each buyer uses a list of test methods with that buyer's requirements. Changes apply to samples received after saving – reports already received keep their tests.</p>
  <div class="flist">${list.map(f => `<div class="card fcard ${f.active === false ? 'off' : ''}">
    <div class="row-between"><div><b>${esc(f.label)}</b><div class="muted small">${f.sections.length} test methods · ${f.custom ? (f.builtin ? 'customised' : 'registered in app') : 'built-in'}${f.active === false ? ' · hidden' : ''}</div></div>
    <div class="fbtns"><a class="btn small" href="#/format/${esc(f.code)}">Edit</a><button class="btn small" data-dup="${esc(f.code)}">Copy</button></div></div>
    <div class="chips">${f.sections.map(x => `<span class="chip">${esc(x.title)}${x.method ? ' · ' + esc(x.method) : ''}</span>`).join('')}</div></div>`).join('')}</div>`);
  $$('[data-dup]').forEach(b => b.onclick = async () => {
    const name = await ask('Buyer name for the copy', true); if (!name) return;
    const src = clone(S.formats[b.dataset.dup]), code = codeFrom(name, S.formats);
    try {
      await API.saveFormat({ code, label: name, active: true, data: { buyer: name, testedBy: src.testedBy, gradeDecimal: !!src.gradeDecimal, sections: src.sections } });
      location.hash = '#/format/' + code;
    } catch (er) { toast(errMsg(er), true); }
  });
}

async function viewFormatEdit(code) {
  if (!can('formats')) { location.hash = '#/'; return; }
  await loadFormats();
  if (code === 'new') return registerBuyer();
  const src = S.formats[code]; if (!src) { location.hash = '#/formats'; return; }
  const f = clone(src);
  const draw = () => {
    const y = window.scrollY;
    page(`<div class="row-between"><a class="link" href="#/formats">← Buyers</a><div class="fbtns"><button class="btn" id="fcancel">Cancel</button><button class="btn primary" id="fsave">Save buyer format</button></div></div>
    ${catList()}
    <section class="card"><h1>${esc(f.label)}</h1>
      <div class="grid4">
        <label>Format name<input data-ff="label" value="${esc(f.label)}"></label>
        <label>Buyer name<input data-ff="buyer" value="${esc(f.buyer || '')}"></label>
        <label>Tested by<select data-ff="testedBy">${['Laboratory Supervisor', 'Laboratory Assistant'].map(o => `<option ${f.testedBy === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
        <label>Grade style<select data-ff="gradeDecimal"><option value="1" ${f.gradeDecimal ? 'selected' : ''}>Decimal (3.5)</option><option value="" ${!f.gradeDecimal ? 'selected' : ''}>Half grade (3-4)</option></select></label>
      </div>
      <label class="chk inline"><input type="checkbox" data-ff="active" ${f.active !== false ? 'checked' : ''}> Show this buyer when receiving samples</label>
      ${f.custom && f.builtin ? '<button class="link bad" id="freset">Reset to the built-in version</button>' : ''}
      ${f.custom && !f.builtin ? '<button class="link bad" id="fdel">Delete this buyer format</button>' : ''}
    </section>
    <div class="row-between"><h2>Test methods for this buyer (${f.sections.length})</h2><button class="btn" id="addm">+ Add test methods</button></div>
    ${f.sections.map((sec, si) => secEditorHtml(sec, si, f.gradeDecimal, f.sections.length)).join('') || '<div class="card empty">No test methods yet – press “+ Add test methods”.</div>'}
    <button class="btn wide" id="addm2">+ Add test methods</button>`, true);
    window.scrollTo(0, y);
  };
  const app = $('#app');
  const addMethods = async () => {
    const codes = await pickMethods('Add test methods to ' + f.label, m => !m.stage); if (!codes?.length) return;
    const used = new Set(f.sections.map(x => x.id));
    codes.forEach(c => f.sections.push(snapMethod(S.methods[c], used, true)));
    draw(); toast(codes.length + ' test method' + (codes.length > 1 ? 's' : '') + ' added');
  };
  draw();
  app.onchange = async e => {
    const el = e.target, val = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.ff) { f[el.dataset.ff] = el.dataset.ff === 'gradeDecimal' ? !!val : val; if (el.dataset.ff === 'label') $('h1').textContent = val; return; }
    await secEditorChange(e, f.sections, () => afterPointer(draw));
  };
  app.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'fcancel') { location.hash = '#/formats'; return; }
    if (b.id === 'addm' || b.id === 'addm2') return addMethods();
    if (b.id === 'fsave') {
      const { code: c, label, active, custom, builtin, ...data } = f;
      try { await API.saveFormat({ code, label: f.label, data, active: f.active !== false }); await loadFormats(); toast('Buyer format saved'); location.hash = '#/formats'; } catch (er) { toast(errMsg(er), true); }
      return;
    }
    if (b.id === 'freset') { if (await ask('Remove your changes and go back to the built-in version?')) { await API.deleteFormat(code); await loadFormats(); location.hash = '#/formats'; } return; }
    if (b.id === 'fdel') { if (await ask('Delete this buyer format? Reports already made with it are kept.')) { await API.deleteFormat(code); await loadFormats(); location.hash = '#/formats'; } return; }
    await secEditorClick(b, f.sections, draw);
  };
}

function registerBuyer() {
  page(`<div class="row-between"><a class="link" href="#/formats">← Buyers</a></div>
  <form id="rb" class="form">
    <section class="card"><h1>Register new buyer</h1>
      <h2 class="step"><span>1</span>Buyer</h2>
      <div class="grid4">
        <label class="span2">Buyer name <em class="reqstar">*</em><input name="buyer" required placeholder="e.g. Decathlon"></label>
        <label>Tested by<select name="testedBy"><option>Laboratory Supervisor</option><option>Laboratory Assistant</option></select></label>
        <label>Grade style<select name="gradeDecimal"><option value="">Half grade (3-4)</option><option value="1">Decimal (3.5)</option></select></label>
      </div>
    </section>
    <section class="card">
      <div class="row-between"><h2 class="step"><span>2</span>Select the test methods this buyer needs</h2><span class="pill" id="mcount">0 selected</span></div>
      <p class="hint">Missing a method? <a href="#/methods">Create a new test method</a> (you can copy an existing one), then come back.</p>
      ${methodChecklist('m', m => !m.stage)}
    </section>
    <div class="actions"><a class="btn" href="#/formats">Cancel</a><button class="btn primary">Register buyer & set requirements →</button></div>
  </form>`);
  const f = $('#rb');
  f.onchange = () => { const n = $$('input[name=m]:checked', f).length; $('#mcount').textContent = n + ' selected'; };
  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f), buyer = fd.get('buyer').trim(), codes = fd.getAll('m');
    if (!codes.length) return toast('Select at least one test method', true);
    const used = new Set(), code = codeFrom(buyer, S.formats);
    const data = { buyer, testedBy: fd.get('testedBy'), gradeDecimal: !!fd.get('gradeDecimal'), sections: codes.map(c => snapMethod(S.methods[c], used, true)) };
    try { await API.saveFormat({ code, label: buyer, data, active: true }); await loadFormats(); toast('Buyer registered – now check the requirements'); location.hash = '#/format/' + code; }
    catch (er) { toast(errMsg(er), true); }
  };
}

/* ---------------------------- test methods --------------------------- */
/* ---- Test groups: how test methods are combined in charts and summary reports ---- */
async function viewGroups() {
  if (!(can('reports') || can('formats'))) { location.hash = '#/'; return; }
  await loadFormats();
  const G = await loadTestGroups();
  const used = new Set(G.flatMap(g => g.codes));
  const name = c => S.methods[c] ? `${S.methods[c].title} [${S.methods[c].method}]` : c;
  const free = Object.values(S.methods).filter(m => m.active !== false && !used.has(m.code));
  const twice = [...new Set(G.flatMap(g => g.codes).filter((c, i, arr) => arr.indexOf(c) !== i))];
  page(`<div class="row-between"><h1>Test groups</h1><div class="fbtns"><a class="btn" href="#/reports">${ic('chart')} Summary reports</a>${can('reports') ? `<button class="btn primary" id="tgedit">${ic('edit')} Arrange test groups</button>` : ''}</div></div>
  <p class="muted">Test groups decide how tests are combined in the charts and summary reports (“Most failed tests”, “Tests by test group”). Put similar test methods in one group – e.g. every Stretch &amp; Recovery method – and they are counted together, whatever name a buyer format gives them.</p>
  ${twice.length ? `<div class="alert warn">These test methods are in more than one group and are counted in each: ${twice.map(c => esc(name(c))).join(', ')}</div>` : ''}
  <div class="tggrid">${G.map(g => `<section class="card"><h2>${esc(g.name)} <small class="muted">· ${g.codes.length} method${g.codes.length === 1 ? '' : 's'}</small></h2>
    <div class="chips">${g.codes.map(c => `<span class="chip">${esc(name(c))}</span>`).join('') || '<span class="muted">No test methods yet</span>'}</div></section>`).join('') || '<section class="card muted">No test groups yet.</section>'}</div>
  <section class="card"><h2>Not in a group <small class="muted">· shown one by one in reports</small></h2>
    <div class="chips">${free.map(m => `<span class="chip ghost">${esc(m.title)} [${esc(m.method)}]</span>`).join('') || '<span class="muted">Every test method is in a group.</span>'}</div></section>`);
  $('#tgedit') && ($('#tgedit').onclick = async () => { if (await editTestGroups(G)) viewGroups(); });
}

async function viewMethods() {
  if (!can('formats')) { location.hash = '#/'; return; }
  await loadFormats();
  const ms = Object.values(S.methods);
  const cats = [...new Set([...window.LAB.CATS, ...ms.map(m => m.cat || 'OTHER')])];
  page(`<div class="row-between"><h1>Test methods</h1><div class="fbtns"><a class="btn" href="#/formats">${ic('doc')} Buyers</a><a class="btn" href="#/groups">${ic('layers')} Test groups</a><button class="btn primary" id="newm">+ New test method</button></div></div>
  <p class="muted">These are the methods you choose from when registering a buyer or receiving a sample. To make a new one, copy the closest method and adjust it.</p>
  ${cats.map(c => { const g = ms.filter(m => (m.cat || 'OTHER') === c); return g.length ? `<h2 class="cathead">${esc(c)}</h2><div class="flist">${g.map(m => `<div class="card fcard ${m.active === false ? 'off' : ''}">
    <div class="row-between"><div><b>${esc(m.title)}</b> <span class="muted">[${esc(m.method)}]</span><div class="muted small">${m.tests.length} result line${m.tests.length > 1 ? 's' : ''} · ${m.custom ? (m.builtin ? 'customised' : 'made in app') : 'built-in'}${m.stage ? ' · tape setting only' : ''}${m.active === false ? ' · hidden' : ''}</div></div>
    <div class="fbtns"><a class="btn small" href="#/method/${esc(m.code)}">Edit</a><button class="btn small" data-copy="${esc(m.code)}">Copy</button></div></div>
    <div class="muted small">${m.tests.map(t => esc(t.name) + ': ' + esc(reqText(t, t.req, false))).join(' · ')}</div></div>`).join('')}</div>` : ''; }).join('')}`);
  $('#newm').onclick = () => newMethod('');
  $$('[data-copy]').forEach(b => b.onclick = () => newMethod(b.dataset.copy));
}

async function newMethod(from) {
  const src = from ? S.methods[from] : null;
  const opts = Object.values(S.methods).map(m => `<option value="${esc(m.code)}" ${m.code === from ? 'selected' : ''}>${esc(m.title)} [${esc(m.method)}]</option>`).join('');
  const r = await modal(`<h3>New test method</h3>
    <label>Copy from<select id="nmf"><option value="">Start empty</option>${opts}</select></label>
    <label>Test method name<input id="nmt" value="${esc(src ? src.title : '')}" placeholder="e.g. CF to Dry Cleaning"></label>
    <label>Standard / method no.<input id="nms" placeholder="e.g. ISO 105-D01"></label>`, d => {
    const t = d.querySelector('#nmt').value.trim(), s = d.querySelector('#nms').value.trim();
    if (!t || !s) { (t ? d.querySelector('#nms') : d.querySelector('#nmt')).focus(); return undefined; }
    return { from: d.querySelector('#nmf').value, title: t, method: s };
  });
  if (!r) return;
  const base = r.from ? clone(S.methods[r.from]) : { cat: '', params: [], tests: [] };
  const code = codeFrom(r.title + '_' + r.method, S.methods);
  const data = { cat: base.cat || 'OTHER', title: r.title, method: r.method, params: base.params || [], tests: (base.tests || []).map(t => ({ ...t, method: r.method })) };
  try { await API.saveMethod({ code, name: r.title, data, active: true }); await loadFormats(); location.hash = '#/method/' + code; } catch (er) { toast(errMsg(er), true); }
}


async function viewMethodEdit(code) {
  if (!can('formats')) { location.hash = '#/'; return; }
  await loadFormats();
  const src = S.methods[code]; if (!src) { location.hash = '#/methods'; return; }
  const m = clone(src), secs = [m];
  const draw = () => {
    const y = window.scrollY;
    page(`<div class="row-between"><a class="link" href="#/methods">← Test methods</a><div class="fbtns"><button class="btn" id="mcopy">Copy as new method</button><button class="btn" id="mcancel">Cancel</button><button class="btn primary" id="msave">Save test method</button></div></div>
    ${catList()}
    ${m.stage ? '<div class="hint">Tape setting method – its tolerance is fixed for every buyer.</div>' : ''}
    ${secEditorHtml(m, 0, false, 0)}
    <section class="card"><label class="chk inline"><input type="checkbox" id="mact" ${m.active !== false ? 'checked' : ''}> Show this method in the selection lists</label>
      <p class="muted small">Buyers that already use this method keep their own copy and requirements. To update a buyer, open it under Buyers, remove the method and add it again.</p>
      ${m.custom && m.builtin ? '<button class="link bad" id="mreset">Reset to the built-in version</button>' : ''}
      ${m.custom && !m.builtin ? '<button class="link bad" id="mdel">Delete this test method</button>' : ''}</section>`, true);
    window.scrollTo(0, y);
  };
  draw();
  const app = $('#app');
  app.onchange = async e => { if (e.target.id === 'mact') { m.active = e.target.checked; return; } await secEditorChange(e, secs, () => afterPointer(draw)); };
  app.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'mcancel') { location.hash = '#/methods'; return; }
    if (b.id === 'mcopy') { await newMethod(code); return; }
    if (b.id === 'msave') {
      const data = { cat: m.cat, title: m.title, method: m.method, params: m.params || [], tests: m.tests, ...(m.stage ? { stage: m.stage } : {}), ...(m.tat != null ? { tat: num(m.tat) } : {}), ...(m.overnight !== undefined ? { overnight: !!m.overnight } : {}) };
      try { await API.saveMethod({ code, name: m.title, data, active: m.active !== false }); await loadFormats(); toast('Test method saved'); location.hash = '#/methods'; } catch (er) { toast(errMsg(er), true); }
      return;
    }
    if (b.id === 'mreset' || b.id === 'mdel') { if (await ask(b.id === 'mdel' ? 'Delete this test method?' : 'Go back to the built-in version?')) { await API.deleteMethod(code); await loadFormats(); location.hash = '#/methods'; } return; }
    await secEditorClick(b, secs, draw);
  };
}

/* ------------------------------ users ------------------------------ */
async function viewUsers() {
  if (!can('users')) { location.hash = '#/'; return; }
  const [people, logins] = await Promise.all([API.profiles(), API.userLogins()]);
  S.people = Object.fromEntries(people.map(p => [p.id, p]));
  const loginInfo = p => { const l = logins[p.id]; if (!l) return '';
    return `<div class="ulogin"><b>${esc(l.email)}</b> · ${l.confirmed ? 'e-mail confirmed' : '<span class="warn">e-mail NOT confirmed</span>'} · ${l.last_sign_in ? 'last sign-in ' + fmtDT(l.last_sign_in) : 'never signed in'}</div>`; };
  page(`<h1>Users & rights</h1>
  <div class="card"><p class="muted">${DEMO ? 'In the live app you add people in Supabase → Authentication → Users → <b>Add user</b>.' : 'To add a person: Supabase Dashboard → Authentication → Users → <b>Add user</b> (e-mail + password). They appear here as Technician.'}
  Choose a role to give its usual rights, then switch single rights on or off if needed.</p></div>
  <div class="ulist">${people.map(p => `<div class="card ucard ${p.active === false ? 'off' : ''}">
    <div class="row-between">${loginInfo(p) || '<span></span>'}<button class="btn small" data-setpw="${p.id}">Set password</button></div>
    <div class="sigrow"><span class="muted small">E-signature</span><span class="sigbox" id="sig-${p.id}">${p.signature ? '' : '<span class="muted small">none yet</span>'}</span>
      <label class="btn small"><input type="file" accept="image/*" data-sigup="${p.id}" hidden>${p.signature ? 'Replace' : 'Upload'} signature</label>
      ${p.signature ? `<button class="link bad" data-sigdel="${p.id}">Remove</button>` : ''}</div>
    <div class="grid3"><label>Name<input data-u="${p.id}" data-k="full_name" value="${esc(p.full_name)}"></label>
      <label>Role<select data-u="${p.id}" data-k="role">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="chk inline"><input type="checkbox" data-u="${p.id}" data-k="active" ${p.active !== false ? 'checked' : ''}> Active (can sign in)</label></div>
    <div class="rights">${RIGHTS.map(([r, l]) => { const on = hasRight({ ...p, active: true }, r), custom = p.rights && r in p.rights, full = FULL_ACCESS.includes(p.role);
      return `<label class="rt-chip ${on ? 'on' : ''} ${custom && !full ? 'custom' : ''}"><input type="checkbox" data-u="${p.id}" data-r="${r}" ${on ? 'checked' : ''} ${full ? 'disabled' : ''}>${l}</label>`; }).join('')}</div>
    ${FULL_ACCESS.includes(p.role) ? `<span class="muted small">${esc(ROLE_LABEL[p.role])}: full access to everything</span>` : p.rights && Object.keys(p.rights).length ? `<button class="link" data-reset="${p.id}">Reset to ${esc(ROLE_LABEL[p.role])} defaults</button>` : `<span class="muted small">Using ${esc(ROLE_LABEL[p.role])} defaults</span>`}
  </div>`).join('')}</div>`);
  const upd = async (id, patch) => {
    try { const p = await API.updateProfile(id, patch); S.people[p.id] = p; if (p.id === S.profile.id) S.profile = p; toast('Saved'); viewUsers(); }
    catch (er) { toast(errMsg(er), true); viewUsers(); }
  };
  $$('[data-u]').forEach(el => el.onchange = () => {
    const id = el.dataset.u, p = S.people[id];
    if (el.dataset.r) {
      const rights = { ...(p.rights || {}) }, def = (ROLE_RIGHTS[p.role] || []).includes(el.dataset.r);
      if (el.checked === def) delete rights[el.dataset.r]; else rights[el.dataset.r] = el.checked;
      return upd(id, { rights: Object.keys(rights).length ? rights : null });
    }
    upd(id, { [el.dataset.k]: el.type === 'checkbox' ? el.checked : el.value });
  });
  $$('[data-reset]').forEach(b => b.onclick = () => upd(b.dataset.reset, { rights: null }));
  // signatures
  const sigUrls = await API.photoUrls(people.map(p => p.signature).filter(Boolean));
  people.forEach(p => { if (p.signature) $('#sig-' + p.id).innerHTML = `<img src="${esc(sigUrls[p.signature] || '')}" alt="Signature of ${esc(p.full_name)}">`; });
  $$('[data-sigup]').forEach(inp => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try { toast('Uploading signature…'); const blob = await shrinkPng(f, 600); const old = S.people[inp.dataset.sigup].signature;
      const path = await API.uploadSignature(inp.dataset.sigup, blob); await upd(inp.dataset.sigup, { signature: path }); if (old && !DEMO) API.removePhoto(old); }
    catch (er) { toast(errMsg(er), true); }
  });
  $$('[data-sigdel]').forEach(b => b.onclick = async () => { if (!await ask('Remove this signature?')) return; const old = S.people[b.dataset.sigdel].signature; await upd(b.dataset.sigdel, { signature: null }); if (old && !DEMO) API.removePhoto(old); });
  // log of deleted test requests
  const dels = await API.deletedRequests();
  $('#app').insertAdjacentHTML('beforeend', `<section class="card"><h2>Deleted test requests</h2>${dels.length ? `<div class="scroll"><table class="dtable"><thead><tr><th>Report no.</th><th>Stage</th><th>Reference</th><th>Buyer</th><th>Status then</th><th>Reason</th><th>Deleted by</th><th>When</th></tr></thead><tbody>
    ${dels.map(x => `<tr><td>${esc(x.report_no)}</td><td>${esc(STAGES[x.stage]?.label || x.stage)}</td><td>${esc(x.reference_no || '')}</td><td>${esc(x.buyer_name || '')}</td><td>${esc(STATUS[x.status]?.label || x.status)}</td><td style="white-space:normal">${esc(x.reason)}</td><td>${esc(who(x.deleted_by))}</td><td>${fmtDT(x.deleted_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No test requests have been deleted.</p>'}</section>`);
  if (FULL_ACCESS.includes(S.profile.role)) {
    $('#app').insertAdjacentHTML('beforeend', `<section class="card danger"><h2>Clear data (Head of Laboratory / Administrator only)</h2>
      <p class="muted">Deletes for everyone and cannot be undone. Download the Excel files first if you want a copy (Samples → Excel, Specifications → Excel).</p>
      <div class="fbtns"><button class="btn bad" data-clear="reports">Delete all test reports</button><button class="btn bad" data-clear="specs">Delete all specifications</button></div>
      <p class="muted small">Test reports: all samples, results, photos and history; report numbering starts again at 001. Specifications: all sheets and their images. Buyers, test methods, covered yarn references and users stay.</p></section>`);
    $$('[data-clear]').forEach(b => b.onclick = async () => {
      const what = b.dataset.clear, label = what === 'reports' ? 'ALL test reports' : 'ALL specifications';
      const ok = await modal(`<h3>Delete ${label}?</h3><p>This cannot be undone. Type <b>DELETE</b> to confirm.</p><input id="cfm" autocomplete="off">`,
        d => (d.querySelector('#cfm').value.trim() === 'DELETE' ? true : (d.querySelector('#cfm').focus(), undefined)));
      if (!ok) return;
      try { const n = await API.adminClear(what); toast(`${n} ${what === 'reports' ? 'test report' : 'specification'}${n === 1 ? '' : 's'} deleted`); }
      catch (er) { toast(errMsg(er), true); }
    });
  }
  $$('[data-setpw]').forEach(b => b.onclick = async () => {
    const p = S.people[b.dataset.setpw];
    const pw = await modal(`<h3>Set a new password for ${esc(p.full_name)}</h3>
      <p class="muted small">Give this password to the person; they can change it later under More → My account. This also confirms their e-mail.</p>
      <label>New password (at least 6 characters)<input id="npw" type="text" autocomplete="off" minlength="6"></label>`,
      d => { const v = d.querySelector('#npw').value; if (v.length < 6) { d.querySelector('#npw').focus(); return undefined; } return v; });
    if (!pw) return;
    try { await API.setUserPassword(p.id, pw); toast('Password set for ' + p.full_name); viewUsers(); }
    catch (er) { toast(/function|does not exist|schema cache/i.test(errMsg(er)) ? 'Run the new supabase/schema.sql in Supabase first (SQL Editor).' : errMsg(er), true); }
  });
}

/* run fn after a press ends, so redrawing never swallows a button click */
let ptrDown = false;
document.addEventListener('pointerdown', () => { ptrDown = true; }, true);
document.addEventListener('pointerup', () => setTimeout(() => { ptrDown = false; }, 0), true);
function afterPointer(fn) {
  if (!ptrDown) return fn();
  const h = () => { document.removeEventListener('pointerup', h, true); setTimeout(fn, 60); };
  document.addEventListener('pointerup', h, true);
}

/* print with a chosen PDF file name (the browser uses the page title) */
function printAs(name) {
  const t = document.title; document.title = name;
  const back = () => { document.title = t; window.removeEventListener('afterprint', back); };
  window.addEventListener('afterprint', back);
  try { window.print(); } catch (e) { toast('Printing is not available here', true); }
  setTimeout(back, 60000);
}
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
async function loadPdfjs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  const srcs = (window.__INLINE__ ? [] : [['vendor/pdf.min.js', 'vendor/pdf.worker.min.js']])
    .concat([['https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js']]);
  for (const [s, w] of srcs) { try { await loadScript(s); if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = w; return window.pdfjsLib; } } catch (e) { /* next */ } }
  throw new Error('Could not load the PDF reader – check the internet connection');
}
/* text of a PDF as lines (top to bottom) and as positioned phrases (pieces that touch are joined) */
async function readPdf(file) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines = [], items = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent(), rows = {}, off = (doc.numPages - p) * 10000;
    tc.items.forEach(it => { if (it.str === undefined) return; const y = Math.round(it.transform[5]); (rows[y] = rows[y] || []).push({ x: it.transform[4], w: it.width || 0, s: it.str }); });
    Object.keys(rows).map(Number).sort((a, b) => b - a).forEach(y => {
      const row = rows[y].sort((a, b) => a.x - b.x), phrases = [];
      row.forEach(it => { const last = phrases[phrases.length - 1];
        if (last && it.x - (last.x + last.w) < 2.5) { last.s += it.s; last.w = it.x + it.w - last.x; } else phrases.push({ ...it }); });
      phrases.forEach(ph => { ph.s = ph.s.replace(/\s+/g, ' ').trim(); if (ph.s) items.push({ str: ph.s, x: Math.round(ph.x), y: y + off }); });
      const line = phrases.map(ph => ph.s).filter(Boolean).join(' ').trim(); if (line) lines.push(line);
    });
  }
  return { lines, items };
}

/* ------------------------------ excel ------------------------------- */
async function loadXlsx() {
  if (window.XLSX) return window.XLSX;
  // the app's own copy first (vendor/), the public CDN as a fallback
  for (const src of (window.__INLINE__ ? [] : ['vendor/xlsx.full.min.js']).concat('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js')) {
    try { await loadScript(src); if (window.XLSX) return window.XLSX; } catch (e) { /* try next */ }
  }
  throw new Error('Could not load the Excel tool – check the internet connection');
}
/* sheets: [{ name, rows: [[header…], [values…]…] }] → one .xlsx file */
async function downloadXlsx(file, sheets) {
  try {
    toast('Preparing Excel file…');
    const X = await loadXlsx(), wb = X.utils.book_new();
    sheets.forEach(({ name, rows }) => {
      const ws = X.utils.aoa_to_sheet(rows.length ? rows : [['No data']]);
      ws['!cols'] = (rows[0] || ['']).map((_, i) => ({ wch: Math.min(50, Math.max(8, ...rows.map(r => String(r[i] ?? '').length + 1))) }));
      if (rows.length > 1) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: rows[0].length - 1 } }) };
      X.utils.book_append_sheet(wb, ws, name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    });
    X.writeFile(wb, file);
  } catch (e) { toast(errMsg(e), true); }
}
const xlDate = d => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
function sampleXlRows(list) {
  return [['Report no.', 'Retest of', 'Sample request no.', 'Stage', 'Sample / Production', 'Buyer', 'Customer', 'Job / PO', 'Reference', 'Machine no.', 'Item', 'Color', 'Priority', 'Due date', 'Status', 'Overall result', 'Tests', 'Pass', 'Fail', 'Data', 'Failed tests', 'Received', 'Received by', 'Submitted', 'Tested by', 'Approved', 'Approved by'],
    ...list.map(s => [s.report_no, s.retest_of || '', s.sample_req_no || '', STAGES[s.stage]?.label, s.sample_type, s.buyer_name, s.customer_name, s.job_po, s.reference_no, s.machine_no, s.item_description, s.color, s.priority, s.due_date || '',
      STATUS[s.status]?.label, s.overall || '', s.summary?.total ?? '', s.summary?.pass ?? '', s.summary?.fail ?? '', s.summary?.data ?? '', (s.summary?.fails || []).join('; '),
      xlDate(s.received_at), who(s.received_by), xlDate(s.tested_at), who(s.tested_by), xlDate(s.approved_at), who(s.approved_by)])];
}

/* ------------------------ covered yarn references -------------------- */
async function loadYarns() { S.yarnRefs = (await API.yarnRefs().catch(() => [])).sort((a, b) => String(a.code).localeCompare(String(b.code))); }
const yarnLabel = r => `${r.code}${r.description ? ' (' + r.description + ')' : ''} – ${r.fiber} ${+r.fiber_pct}% / ${r.elastane} ${+r.elastane_pct}%`;

async function viewYarns() {
  await loadYarns();
  const edit = can('specs'), FIB = window.LAB.FIBERS;
  const dup = {}; S.yarnRefs.forEach(r => (dup[r.code] = (dup[r.code] || 0) + 1));
  const fiberSel = (val, attrs) => `<input ${attrs} list="fibers" value="${esc(val ?? '')}">`;
  page(`<div class="row-between"><div><a class="link" href="#/specs">← Specifications</a><h1>Covered yarn references</h1></div>
    <div class="fbtns"><button class="btn" id="yxl">${ic('doc')} Excel</button>${edit ? '<button class="btn primary" id="yadd">+ Add reference</button>' : ''}</div></div>
  <p class="muted">Covered spandex and covered rubber yarns with their fiber split. The composition calculator on a specification uses these %. ${edit ? 'Changes save as you type.' : ''}</p>
  <datalist id="fibers">${FIB.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
  <input id="yq" type="search" placeholder="Search code, fiber, description…" class="hsearch">
  <div class="card scroll"><table class="dtable ytable"><thead><tr><th>Code</th><th>Description</th><th>Covering fiber</th><th>%</th><th>Core (elastane)</th><th>%</th><th>Covering yarn</th><th>Core yarn</th><th>Notes</th><th>Check</th>${edit ? '<th></th>' : ''}</tr></thead>
  <tbody>${S.yarnRefs.map(r => { const sum = (+r.fiber_pct || 0) + (+r.elastane_pct || 0), d = edit ? '' : 'disabled', a = k => `data-y="${r.id}" data-k="${k}" ${d}`;
    return `<tr data-q="${esc([r.code, r.description, r.fiber, r.elastane, r.fiber_desc, r.notes].join(' ').toLowerCase())}">
      <td><input ${a('code')} value="${esc(r.code)}" class="w8"></td><td><input ${a('description')} value="${esc(r.description || '')}"></td>
      <td>${fiberSel(r.fiber, a('fiber'))}</td><td><input ${a('fiber_pct')} inputmode="decimal" value="${esc(r.fiber_pct)}" class="w4"></td>
      <td>${fiberSel(r.elastane, a('elastane'))}</td><td><input ${a('elastane_pct')} inputmode="decimal" value="${esc(r.elastane_pct)}" class="w4"></td>
      <td><input ${a('fiber_desc')} value="${esc(r.fiber_desc || '')}"></td><td><input ${a('elastane_desc')} value="${esc(r.elastane_desc || '')}"></td>
      <td><input ${a('notes')} value="${esc(r.notes || '')}"></td>
      <td>${Math.abs(sum - 100) > 0.01 ? `<span class="v v-FAIL">sum ${sum}%</span>` : dup[r.code] > 1 ? '<span class="v v-DATA">code twice</span>' : '<span class="v v-PASS">OK</span>'}</td>
      ${edit ? `<td><button class="link bad" data-ydel="${r.id}">Delete</button></td>` : ''}</tr>`; }).join('')}</tbody></table></div>`);
  $('#yq').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.ytable tbody tr').forEach(tr => (tr.hidden = q && !tr.dataset.q.includes(q))); };
  $('#yxl').onclick = () => downloadXlsx(`covered-yarn-references-${new Date().toISOString().slice(0, 10)}.xlsx`, [{ name: 'Covered yarns',
    rows: [['Code', 'Description', 'Covering fiber', 'Fiber %', 'Core (elastane)', 'Elastane %', 'Covering yarn', 'Core yarn', 'Notes'], ...S.yarnRefs.map(r => [r.code, r.description, r.fiber, +r.fiber_pct, r.elastane, +r.elastane_pct, r.fiber_desc, r.elastane_desc, r.notes])] }]);
  if (!edit) return;
  $('#yadd').onclick = async () => {
    try { await API.saveYarnRef({ code: 'ECN', description: '', fiber: 'Polyester', fiber_pct: 60, elastane: 'Spandex', elastane_pct: 40 }); await viewYarns(); const i = $$('.ytable [data-k=code]').find(x => x.value === 'ECN'); i?.focus(); i?.select(); }
    catch (er) { toast(errMsg(er), true); }
  };
  $('#app').onchange = async e => {
    const el = e.target; if (!el.dataset.y) return;
    const r = S.yarnRefs.find(x => x.id === el.dataset.y), k = el.dataset.k;
    r[k] = /_pct$/.test(k) ? num(el.value) : el.value;
    if (k === 'fiber_pct' && num(el.value) !== null && num(el.value) <= 100) { r.elastane_pct = r3(100 - num(el.value)); const o = $(`[data-y="${r.id}"][data-k=elastane_pct]`); if (o) o.value = r.elastane_pct; }
    try { const { updated_at, updated_by, ...row } = r; await API.saveYarnRef(row); toast('Saved'); } catch (er) { toast(errMsg(er), true); }
  };
  $('#app').onclick = async e => {
    const b = e.target.closest('[data-ydel]'); if (!b) return;
    const r = S.yarnRefs.find(x => x.id === b.dataset.ydel);
    if (!await ask(`Delete ${r.code}? Specifications that already used it keep their composition.`)) return;
    try { await API.deleteYarnRef(r.id); viewYarns(); } catch (er) { toast(errMsg(er), true); }
  };
}

/* ---------------------------- specifications -------------------------- */
/* the spec's stretch & recovery block follows one Stretch & Recovery test method */
const stretchMethods = () => Object.values(S.methods).filter(m => m.active !== false && !m.stage && (m.cat === 'ELONGATION & MODULUS' || /^STRETCH/.test(m.code || '')));
const loadUnit = m => { const p = (m.params || []).find(x => x.key === 'load'); const u = p && /\(([^)]+)\)/.exec(p.label); return u ? u[1].replace(/^lbs$/, 'lbf') : 'lbf'; };
/* ISO 20932: the extension range on a specification is nominal ± points (120 ± 20 = 100 – 140 %), never a % of the nominal */
const SPEC_ISO_EXT_TOL = 20;
const isIsoExt = (st, l) => /ISO\s*20932/i.test(st?.method || '') && /extension|stretch/i.test(l.name) && (l.unit || '%') === '%' && l.kind === 'claim';
function isoExtFix(st) {
  (st?.lines || []).forEach(l => { if (isIsoExt(st, l) && l.tolType !== 'abs') { l.tolType = 'abs'; l.tol = SPEC_ISO_EXT_TOL; } if (isIsoExt(st, l) && num(l.tol) === null) l.tol = SPEC_ISO_EXT_TOL; });
  return st;
}
function stretchFromMethod(m, old) {
  const prev = Object.fromEntries((old?.lines || []).map(l => [l.name, l]));
  return { code: m.code || '', method: m.method, title: m.title, load: old?.load ?? '', unit: old && old.code === m.code ? old.unit : loadUnit(m),
    lines: m.tests.map(t => { const o = prev[t.name];
      return { name: t.name, unit: t.unit, kind: t.kind === 'min' ? 'min' : t.kind === 'claim' ? 'claim' : 'data', nominal: o?.nominal ?? null,
        tol: (old && old.code === m.code ? o?.tol : undefined) ?? (/ISO\s*20932/i.test(m.method) && t.kind === 'claim' && t.unit === '%' ? SPEC_ISO_EXT_TOL : num(t.req?.tol)), tolType: t.req?.tolType || '%', min: t.kind === 'min' ? (o?.min ?? num(t.req?.min)) : null }; }) };
}
function lineRange(l) {
  if (l.kind !== 'claim') return null;
  const n = num(l.nominal), t = num(l.tol); if (n === null || t === null) return null;
  const d = /modulus/i.test(l.name) ? 3 : 2;
  return l.tolType === '%' ? { min: rN(n * (1 - t / 100), d), max: rN(n * (1 + t / 100), d) } : { min: rN(n - t, d), max: rN(n + t, d) };
}
/* specs saved before version 7 kept modulus and extension apart */
function specMigrate(d) {
  const m = d.modulus || {}, x = d.extension || {}, iso = /iso/i.test(m.method || x.method || '');
  d.stretch = { code: iso ? 'STRETCH_ISO' : 'STRETCH_ASTM', method: m.method || x.method || (iso ? 'ISO 20932' : 'ASTM D4964'), title: 'Stretch & Modulus', load: m.load || '', unit: m.unit || (iso ? 'kgf' : 'lbf'),
    lines: [{ name: 'Extension', unit: '%', kind: 'claim', nominal: x.nominal ?? null, tol: num(x.tol), tolType: x.tolType || '%' },
      ...(m.points || []).map(pt => ({ name: `Modulus at ${pt.at}%`, unit: m.unit, kind: 'claim', nominal: pt.nominal ?? null, tol: num(m.tol) ?? 25, tolType: '%' }))] };
  delete d.modulus; delete d.extension;
}
function specData(raw) {
  const d = { ...specDefault(), ...(raw || {}) };
  if (!d.stretch && (d.modulus || d.extension)) specMigrate(d);
  if (d.stretch) isoExtFix(d.stretch);
  if (!d.joint) d.joint = { item: '', packing: '', length: null };
  if (!Array.isArray(raw?.jointList)) d.jointList = d.joint.item && d.joint.packing && d.joints === jointText(d.joint) ? [{ ...d.joint }] : [];
  if (d.shrinkTemp === undefined) d.shrinkTemp = '50';
  if (!Array.isArray(d.fastCodes)) d.fastCodes = [];
  if (!Array.isArray(d.finPick)) d.finPick = [];
  if (d.fastPick === undefined) d.fastPick = /^(ISO|AATCC) Standard$/.test(d.fastness || '') ? d.fastness : (d.fastness ? 'manual' : 'ISO Standard');
  if (!d.stretch) d.stretch = S.methods.STRETCH_ASTM ? stretchFromMethod(S.methods.STRETCH_ASTM) : { code: '', method: '', title: '', load: '', unit: 'lbf', lines: [] };
  return d;
}
const safeName = s => String(s || '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim();
const specFileName = (sp, d) => [sp.ref_no, sp.buyer, d.sampleReq].map(safeName).filter(Boolean).join('_') || 'Specification';
function specDefault() {
  return {
    construction: 'Knitted', gauge: '',
    width: { nominal: null, tol: null, auto: true },
    weight: { nominal: null, tol: 5 }, picks: '',
    sampleReq: '', sampleId: '',
    composition: [], yarns: [{ role: 'Warp', desc: '', material: 'Nylon', weight: null }, { role: 'Weft', desc: '', material: 'Nylon', weight: null }, { role: 'Elastane', desc: '', material: 'Spandex', weight: null }],
    warp: '', weft: '', elastane: '', joints: '', joint: { item: '', packing: '', length: null }, jointList: [], fastness: 'ISO Standard',
    shrinkMethod: 'AATCC 135', shrinkage: '', shrinkTemp: '50', finishing: 'None', fastPick: 'ISO Standard', fastCodes: [], finPick: [], logo: [], remarks: '',
    date: new Date().toISOString().slice(0, 10), decimals: 0,
  };
}
const rN = (n, d) => (n === null || n === undefined || isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const specWidthTol = w => (w.auto ? (num(w.nominal) === null ? null : widthTol(num(w.nominal))) : num(w.tol));
/* composition from yarn weights; covered yarns are split with their reference % */
function calcComposition(yarns, decimals = 0) {
  const tot = {}; let sum = 0, missing = [];
  const add = (f, w) => { const k = String(f || 'Other').trim() || 'Other'; tot[k] = (tot[k] || 0) + w; };
  yarns.forEach(y => {
    const w = num(y.weight); if (!w) return; sum += w;
    if (String(y.material || '').startsWith('ref:')) {
      const r = S.yarnRefs.find(x => x.id === y.material.slice(4));
      if (!r) { missing.push(y.desc || y.role); add('Other', w); return; }
      const fs = (+r.fiber_pct || 0) + (+r.elastane_pct || 0) || 100;
      add(r.fiber, w * (+r.fiber_pct || 0) / fs); add(r.elastane, w * (+r.elastane_pct || 0) / fs);
    } else add(y.material, w);
  });
  if (!sum) return { lines: [], sum: 0, missing };
  const raw = Object.entries(tot).map(([fiber, w]) => ({ fiber, exact: 100 * w / sum })).sort((a, b) => b.exact - a.exact);
  // round so the % add up to exactly 100 (largest remainder)
  const f = 10 ** decimals; let lines = raw.map(x => ({ fiber: x.fiber, pct: Math.floor(x.exact * f) / f, rem: x.exact * f - Math.floor(x.exact * f), exact: x.exact }));
  let left = Math.round((100 - lines.reduce((a, x) => a + x.pct, 0)) * f);
  [...lines].sort((a, b) => b.rem - a.rem).forEach(x => { if (left > 0) { x.pct = rN(x.pct + 1 / f, decimals); left--; } });
  return { lines: lines.map(({ fiber, pct, exact }) => ({ fiber, pct, exact: rN(exact, 2) })), sum: rN(sum, 4), missing };
}
/* ---- joint allowance (master table in templates.js → JOINTS) ---- */
const jointItems = () => [...new Set(window.LAB.JOINTS.rules.map(r => r.item))];
const jointPacks = item => { const rs = window.LAB.JOINTS.rules.filter(r => r.item === item); return rs.some(r => r.packs === '*') ? window.LAB.PACKINGS : window.LAB.PACKINGS.filter(p => rs.some(r => r.packs.includes(p))); };
const jointRule = (item, pack) => window.LAB.JOINTS.rules.find(r => r.item === item && (r.packs === '*' || r.packs.includes(pack))) || null;
const jointRateText = r => (r.per === 'roll' ? `${r.rate} joints / roll (${r.rollLen} m roll)` : `${r.rate}% (${r.rate} joints per 100 m)`);
const jointsAuto = d => (d.jointList || []).map(j => jointText(j) || `${j.item} · ${j.packing}`).join('\n');
function jointText(j) {
  const r = j && jointRule(j.item, j.packing); if (!r) return '';
  const L = num(j.length);
  if (r.per === 'roll') return `${j.item} · ${j.packing} : ${jointRateText(r)} – max ${r.rate} joints in any one roll`;   // fixed per roll, not per 100 m
  const max = L ? Math.floor(r.rate * L / 100) : null;
  return `${j.item} · ${j.packing} : ${jointRateText(r)}` + (max !== null ? ` – max ${max} joint${max === 1 ? '' : 's'} per packed unit of ${L} m` : '');
}
const jointTableHtml = () => {
  const J = window.LAB.JOINTS; let g = '';
  return `<h3>Definitions</h3><table class="dtable jdefs"><tbody>${J.defs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <h3 class="mt">Agreed joint allowance — master table</h3><div class="scroll"><table class="dtable jtable"><thead><tr><th>SL.</th><th>Product item</th><th>Packing method</th><th>Agreed rate</th><th>Remarks</th></tr></thead><tbody>
    ${J.rules.map(r => `${r.group !== g ? `<tr class="grp"><td colspan="5">${esc(g = r.group)}</td></tr>` : ''}<tr><td>${r.sl}</td><td>${esc(r.item)}</td><td>${esc(r.packLabel || (r.packs === '*' ? 'All packing methods' : r.packs.join(' / ')))}</td><td><b>${r.per === 'roll' ? `${r.rate} joints / roll` : r.rate + '%'}</b></td><td>${esc(r.remarks || '—')}</td></tr>`).join('')}</tbody></table></div>`;
};
async function viewJoints() {
  page(`<div class="row-between"><h1>Joint allowance</h1><a class="link" href="#/specs">← Specifications</a></div><section class="card">${jointTableHtml()}</section>`);
}
const FINISH_ROUTES = ['Continuous dye', 'Heat finish', 'Chemical finish', 'Water finish'];
const cfMethods = () => Object.values(S.methods).filter(m => m.cat === 'COLOR FASTNESS' && m.active !== false && !m.stage);
const shrinkMethods = () => Object.values(S.methods).filter(m => m.active !== false && !m.stage && (m.tests || []).some(t => /shrink/i.test(t.id + ' ' + t.name)));
const cfText = d => cfMethods().filter(m => d.fastCodes.includes(m.code)).map(m => `${m.title} [${m.method}]`).join(', ');
const pct1 = n => (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const shrinkReqText = t => { const r = t.req || {}, lo = num(r.min), hi = num(r.max);
  return lo !== null && hi !== null ? `${pct1(lo)} to ${pct1(hi)}` : lo !== null ? `Min ${pct1(lo)}` : hi !== null ? `Max ${pct1(hi)}` : ''; };
const compText = c => (c || []).map(x => `${x.fiber} ${x.pct}%`).join(' / ');

async function viewSpecs() {
  page('<div class="loading">Loading…</div>');
  const list = await API.specs();
  const edit = can('specs');
  const draw = q => {
    q = (q || '').trim().toLowerCase();
    const rows = list.filter(s => !q || [s.ref_no, s.description, s.buyer, s.data?.construction, compText(s.data?.composition)].join(' ').toLowerCase().includes(q));
    $('#slist').innerHTML = rows.map(s => `<div class="card fcard">
      <div class="row-between"><div><b class="rno">${esc(s.ref_no)}</b> <span class="badge ${s.status === 'Issued' ? 'st-approved' : 'st-received'}">${esc(s.status)}</span><div>${esc(s.description || '')}</div>
        <div class="muted small">${esc(s.buyer || '')}${s.buyer ? ' · ' : ''}${s.data?.sampleReq ? 'Sample ' + esc(s.data.sampleReq) + ' · ' : ''}${esc(compText(s.data?.composition))} · created ${fmtDate(s.data?.date || s.created_at)}</div></div>
      <div class="fbtns"><a class="btn small" href="#/spec/${s.id}">${edit ? 'Open' : 'View'}</a><a class="btn small" href="#/specp/${s.id}">Print</a>${edit ? `<button class="btn small" data-scopy="${s.id}">Copy</button>` : ''}</div></div></div>`).join('') || '<div class="empty">No specifications yet.</div>';
    $('#scnt').textContent = rows.length + ' specification' + (rows.length === 1 ? '' : 's');
    $$('[data-scopy]').forEach(b => b.onclick = async () => {
      const src = await API.getSpec(b.dataset.scopy);
      const ref = await ask('Reference number for the copy', true); if (!ref) return;
      try { const n = await API.saveSpec({ ref_no: ref, description: src.description, buyer: src.buyer, status: 'Draft', data: { ...src.data, date: new Date().toISOString().slice(0, 10) }, images: [] }); location.hash = '#/spec/' + n.id; }
      catch (er) { toast(errMsg(er), true); }
    });
  };
  page(`<div class="row-between"><h1>Specifications</h1><div class="fbtns"><a class="btn" href="#/yarns">${ic('flask')} Covered yarn refs</a><a class="btn" href="#/joints">${ic('ruler')} Joint allowance</a><button class="btn" id="sxl">${ic('doc')} Excel</button>${edit ? '<a class="btn primary" href="#/spec/new">+ New specification</a>' : ''}</div></div>
    <p class="muted">Specification sheets for elastic items. Open one to edit it, or press Print for the PDF.</p>
    <input id="sq" type="search" placeholder="Search reference no., description, buyer, fiber…" class="hsearch"><p class="muted small" id="scnt"></p>
    <div id="slist" class="flist"></div>`);
  $('#sq').oninput = e => draw(e.target.value);
  $('#sxl').onclick = () => downloadXlsx(`specifications-${new Date().toISOString().slice(0, 10)}.xlsx`, [{ name: 'Specifications', rows: [
    ['Reference no.', 'Description', 'Buyer', 'Sample request no.', 'Status', 'Woven / Knitted', 'Gauge', 'Width (mm)', 'Width tol (mm)', 'Weight /100 cm (g)', 'Weight tol %', 'Picks /cm', 'Composition', 'Stretch & recovery method', 'Load', 'Stretch & recovery (nominal, min – max)', 'Warp yarn', 'Weft yarn', 'Elastane', 'Joints', 'Colour fastness', 'Shrinkage', 'Finishing route', 'Date created'],
    ...list.map(s => { const d = specData(s.data), st = d.stretch;
      return [s.ref_no, s.description, s.buyer, d.sampleReq, s.status, d.construction, d.gauge, num(d.width.nominal), specWidthTol(d.width), num(d.weight.nominal), num(d.weight.tol), d.picks, compText(d.composition), `${st.title} [${st.method}]`, st.load ? st.load + ' ' + st.unit : '',
        st.lines.map(l => { const r = lineRange(l); return `${l.name}: ${l.kind === 'min' ? 'Min ' + (l.min ?? '') : (l.nominal ?? '')}${r ? ` (${r.min} – ${r.max})` : ''}`; }).join('; '), d.warp, d.weft, d.elastane, d.joints, d.fastness, `${d.shrinkage} [${d.shrinkMethod}]${d.shrinkTemp ? ' @ ' + d.shrinkTemp + ' °C' : ''}`, d.finishing, d.date]; })] }]);
  draw('');
}

async function viewSpecEdit(id) {
  if (!can('specs')) { location.hash = id === 'new' ? '#/specs' : '#/specp/' + id; return; }
  page('<div class="loading">Loading…</div>');
  await loadYarns();
  const isNew = id === 'new';
  const sp = isNew ? { ref_no: '', description: '', buyer: '', status: 'Draft', data: specDefault(), images: [] } : await API.getSpec(id);
  sp.data = specData(sp.data); sp.images = sp.images || [];
  const d = sp.data, FIB = window.LAB.FIBERS;
  let dirty = false;
  const matOpts = v => `<optgroup label="Fiber">${FIB.map(f => `<option value="${esc(f)}" ${v === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</optgroup>
    <optgroup label="Covered yarn (split by reference %)">${S.yarnRefs.filter(r => r.active !== false).map(r => `<option value="ref:${r.id}" ${v === 'ref:' + r.id ? 'selected' : ''}>${esc(yarnLabel(r))}</option>`).join('')}</optgroup>`;
  const draw = () => {
    const y0 = window.scrollY, wt = specWidthTol(d.width), calc = calcComposition(d.yarns, +d.decimals || 0), st = d.stretch;
    const sms = stretchMethods(); if (st.code && !sms.some(m => m.code === st.code)) sms.unshift({ code: st.code, title: st.title, method: st.method });
    const compSum = d.composition.reduce((a, x) => a + (num(x.pct) || 0), 0);
    page(`<div class="row-between"><a class="link" href="#/specs">← Specifications</a><div class="fbtns">
        ${isNew ? '' : `<a class="btn" href="#/specp/${sp.id}">${ic('doc')} Print / PDF</a>`}<button class="btn primary" id="ssave">Save specification</button></div></div>
    <section class="card"><h1>${esc(sp.ref_no || 'New specification')}</h1>
      <div class="grid4">
        <label>Reference no. <em class="reqstar">*</em><input data-top="ref_no" value="${esc(sp.ref_no)}" placeholder="e.g. EKD001261"></label>
        <label class="span2">Description <em class="reqstar">*</em><input data-top="description" value="${esc(sp.description || '')}" placeholder="e.g. 6mm Knitted Elastic"></label>
        <label>Status<select data-top="status">${['Draft', 'Issued'].map(o => `<option ${sp.status === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
        <label>Buyer (optional)<input data-top="buyer" value="${esc(sp.buyer || '')}"></label>
        <label>Woven / Knitted<input data-d="construction" list="constr" value="${esc(d.construction)}"></label>
        <label>Gauge<input data-d="gauge" value="${esc(d.gauge)}"></label>
        <label>Date created<input type="date" data-d="date" value="${esc(d.date)}"></label>
        <label>Sample request no.<input data-d="sampleReq" value="${esc(d.sampleReq || '')}" placeholder="e.g. NAE26PR353001"></label>
      </div>
      <p class="muted small">PDF file name: <b id="sfn">${esc(specFileName(sp, d))}.pdf</b></p><datalist id="constr">${['Knitted', 'Woven', 'Jacquard', 'Crochet', 'Braided'].map(o => `<option value="${o}">`).join('')}</datalist>
    </section>

    <section class="card importcard"><div class="row-between"><div><h2>Fill from a lab test report</h2>
        <p class="muted small">Takes the reference no., buyer, sample request no., weight per meter, width and the stretch &amp; recovery results with their method.${d.sampleReq ? ` Linked report: <b>${esc(d.sampleReq)}</b>` : ''}</p></div>
      <div class="fbtns"><button class="btn" id="impick">${ic('list')} Choose a report</button><label class="btn"><input type="file" accept="application/pdf,.pdf" id="impdf" hidden> ${ic('doc')} Upload report PDF</label></div></div>
    </section>

    <section class="card"><h2>Width, weight and picks</h2>
      <div class="grid4">
        <label>Total width (mm)<input data-p="width.nominal" inputmode="decimal" value="${esc(d.width.nominal ?? '')}"></label>
        <label>± Tolerance (mm)<input data-p="width.tol" inputmode="decimal" value="${esc(d.width.auto ? (wt ?? '') : d.width.tol ?? '')}" ${d.width.auto ? 'disabled' : ''}></label>
        <label class="chk inline"><input type="checkbox" data-p="width.auto" ${d.width.auto ? 'checked' : ''}> Width rule (&lt;10 mm ±0.5 · 10–49 ±1.0 · ≥50 ±2.0)</label>
        <span></span>
        <label>Weight per 100 cm (g)<input data-p="weight.nominal" inputmode="decimal" value="${esc(d.weight.nominal ?? '')}"></label>
        <label>± Tolerance (%)<input data-p="weight.tol" inputmode="decimal" value="${esc(d.weight.tol ?? '')}"></label>
        <label>Finished ends per 1 cm (picks)<input data-d="picks" value="${esc(d.picks)}"></label>
      </div>
      <h3 class="mt">Joints <button type="button" class="link" id="jtab">Joint allowance table</button></h3>
      <div class="grid4">
        <label class="span2">Product item<select data-j="item"><option value="">— choose —</option>${['A — KNITTED', 'B — WOVEN / LOOM', 'C — JACQUARD', 'D — DYED'].map(gp => `<optgroup label="${esc(gp)}">${jointItems().filter(it => window.LAB.JOINTS.rules.find(r => r.item === it).group === gp).map(it => `<option ${d.joint.item === it ? 'selected' : ''}>${esc(it)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label>Packing method<select data-j="packing" ${d.joint.item ? '' : 'disabled'}><option value="">— choose —</option>${(d.joint.item ? jointPacks(d.joint.item) : window.LAB.PACKINGS).map(pk => `<option ${d.joint.packing === pk ? 'selected' : ''}>${esc(pk)}</option>`).join('')}</select></label>
        <label>Packed unit length (m, optional)<input data-j="length" inputmode="decimal" value="${esc(d.joint.length ?? '')}" placeholder="e.g. 100"></label>
      </div>
      <div class="fbtns"><button type="button" class="btn primary" id="jinc" ${d.joint.item && d.joint.packing ? '' : 'disabled'}>+ Include this packing method</button>
        <span class="muted small">Choose the product item and a packing method, press Include, then choose the next packing method and include it too.</span></div>
      ${(d.jointList || []).length ? `<table class="dtable jlist"><thead><tr><th>#</th><th>Packing method on this specification</th><th>Remarks</th><th></th></tr></thead><tbody>
        ${d.jointList.map((j, i) => { const r = jointRule(j.item, j.packing); return `<tr><td>${i + 1}</td><td><b>${esc(jointText(j) || j.item + ' · ' + j.packing)}</b>${r ? '' : ' <span class="warn small">no agreed rate in the master table</span>'}</td><td class="small">${esc(r?.remarks || '')}</td>
          <td class="nowrap">${i ? `<button type="button" class="link" data-jup="${i}" title="Move up">↑</button>` : ''}<button type="button" class="link bad" data-jdel="${i}">Remove</button></td></tr>`; }).join('')}</tbody></table>` : '<p class="muted small">No packing method included yet.</p>'}
      ${(() => { const r = jointRule(d.joint.item, d.joint.packing);
        return d.joint.item && d.joint.packing ? (r ? `<p class="calcline">Agreed rate (SL ${r.sl}): <b>${esc(jointRateText(r))}</b>${r.remarks ? ` <span class="muted small">· ${esc(r.remarks)}</span>` : ''}</p>` : '<p class="warn small">No agreed rate in the master table for this item and packing – type the joints below.</p>') : ''; })()}
      <label>Joints on the specification sheet <small class="muted">(filled in from the list above – one line per packing method; you can still type here)</small><textarea data-d="joints" rows="${Math.max(2, (d.jointList || []).length)}" placeholder="filled in from the included packing methods">${esc(d.joints)}</textarea></label>
      <p class="calcline">Width <b>${esc(d.width.nominal ?? '—')} mm ± ${wt === null ? '—' : (+wt).toFixed(1)} mm</b> · Weight <b>${esc(d.weight.nominal ?? '—')} g ± ${esc(d.weight.tol ?? '—')}%</b>${num(d.weight.nominal) !== null && num(d.weight.tol) !== null ? ` (${rN(num(d.weight.nominal) * (1 - num(d.weight.tol) / 100), 3)} – ${rN(num(d.weight.nominal) * (1 + num(d.weight.tol) / 100), 3)} g)` : ''}</p>
    </section>

    <section class="card"><h2>Stretch &amp; recovery</h2>
      <div class="grid4">
        <label class="span2">Test method (from Test methods → Stretch &amp; Recovery)<select data-sm="code">${sms.map(m => `<option value="${esc(m.code)}" ${m.code === st.code ? 'selected' : ''}>${esc(m.title)} [${esc(m.method)}]</option>`).join('')}</select></label>
        <label>Load<input data-st2="load" inputmode="decimal" value="${esc(st.load ?? '')}"></label>
        <label>Load unit<input data-st2="unit" list="sunit" value="${esc(st.unit ?? '')}"></label>
      </div><datalist id="sunit"><option value="lbf"><option value="kgf"><option value="N"></datalist>
      <div class="scroll"><table class="dtable mtable"><thead><tr><th>Result line</th><th>Nominal</th><th>± Tolerance</th><th>Tolerance in</th><th>Minimum</th><th>Maximum</th><th></th></tr></thead><tbody>
        ${st.lines.map((l, i) => { const r = lineRange(l) || {}, a2 = k => `data-sl="${i}" data-k="${k}"`;
          return `<tr><td><input ${a2('name')} value="${esc(l.name)}"><small class="muted">${esc(l.unit || '')}</small></td>
            ${l.kind === 'min' ? `<td class="muted">—</td><td class="muted">—</td><td class="muted">—</td><td><input ${a2('min')} inputmode="decimal" value="${esc(l.min ?? '')}" class="w4"> ${esc(l.unit || '')}${l.result != null ? `<br><small class="muted">tested ${esc(l.result)}</small>` : ''}</td><td class="muted">—</td>`
            : l.kind === 'data' ? `<td><input ${a2('nominal')} inputmode="decimal" value="${esc(l.nominal ?? '')}" class="w6"></td><td colspan="4" class="muted small">reported value</td>`
            : `<td><input ${a2('nominal')} inputmode="decimal" value="${esc(l.nominal ?? '')}" class="w6"></td><td><input ${a2('tol')} inputmode="decimal" value="${esc(l.tol ?? '')}" class="w4"></td>
               <td><select ${a2('tolType')}><option value="%" ${l.tolType === '%' ? 'selected' : ''}>% of nominal</option><option value="abs" ${l.tolType !== '%' ? 'selected' : ''}>${l.unit === '%' ? '± points (e.g. 120 ± 20 = 100–140%)' : '± ' + esc(l.unit || 'units')}</option></select></td><td><b>${r.min ?? '—'}</b></td><td><b>${r.max ?? '—'}</b></td>`}
            <td><button class="link bad" data-sldel="${i}">Remove</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="fbtns"><button class="btn small" id="sladdm">+ Modulus point</button><button class="btn small" id="sladdr">+ Recovery time</button><button class="btn small" id="sladdx">+ Other line</button></div>
      <p class="muted small">Lines and tolerances come from the chosen test method (Test methods page) and can be changed for this specification.</p>
    </section>

    <section class="card"><h2>Yarns</h2>
      <div class="grid3">
        <label>Warp yarn (one per line)<textarea data-d="warp" rows="3">${esc(d.warp)}</textarea></label>
        <label>Weft yarn (one per line)<textarea data-d="weft" rows="3">${esc(d.weft)}</textarea></label>
        <label>Elastane<textarea data-d="elastane" rows="3">${esc(d.elastane)}</textarea></label>
      </div>
    </section>

    <section class="card"><div class="row-between"><h2>Fiber composition calculator</h2><span class="muted small">Enter the weight of each yarn (g per 100 cm, or its share in %).</span></div>
      <div class="scroll"><table class="dtable ctable"><thead><tr><th>Yarn</th><th>Description</th><th>Material / covered yarn ref</th><th>Weight</th><th>Gives</th><th></th></tr></thead><tbody>
        ${d.yarns.map((y, i) => { const w = num(y.weight), r = String(y.material).startsWith('ref:') ? S.yarnRefs.find(x => x.id === y.material.slice(4)) : null;
          const gives = !w ? '' : r ? `${esc(r.fiber)} ${rN(w * r.fiber_pct / 100, 4)} + ${esc(r.elastane)} ${rN(w * r.elastane_pct / 100, 4)}` : `${esc(y.material)} ${w}`;
          return `<tr><td><input data-yr="${i}" data-k="role" list="roles" value="${esc(y.role)}" class="w6"></td><td><input data-yr="${i}" data-k="desc" value="${esc(y.desc)}" placeholder="e.g. 70D Stretch Nylon"></td>
          <td><select data-yr="${i}" data-k="material">${matOpts(y.material)}</select></td><td><input data-yr="${i}" data-k="weight" inputmode="decimal" value="${esc(y.weight ?? '')}" class="w6"></td>
          <td class="small">${gives}</td><td><button class="link bad" data-yrdel="${i}">Remove</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <datalist id="roles"><option value="Warp"><option value="Weft"><option value="Elastane"><option value="Binder"><option value="Other"></datalist>
      <div class="fbtns"><button class="btn small" id="yradd">+ Add yarn</button><a class="btn small" href="#/yarns">Covered yarn references</a>
        <label class="chk inline" style="margin:0 0 0 .5rem">Decimals <select data-p="decimals" style="width:auto;min-height:34px">${[0, 1, 2].map(n => `<option ${+d.decimals === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <div class="calcbox">${calc.lines.length ? `<b>Calculated:</b> ${calc.lines.map(x => `${esc(x.fiber)} <b>${x.pct}%</b> <small class="muted">(${x.exact})</small>`).join(' · ')}
        <span class="muted small">· total yarn weight ${calc.sum}${num(d.weight.nominal) && Math.abs(calc.sum - num(d.weight.nominal)) / num(d.weight.nominal) > 0.02 && calc.sum > 2 ? ` <span class="warn">(spec weight is ${esc(d.weight.nominal)} g)</span>` : ''}</span>
        ${calc.missing.length ? `<div class="warn">Covered yarn reference not found for: ${esc(calc.missing.join(', '))}</div>` : ''}
        <button class="btn small primary" id="usecalc">Use as composition</button>` : '<span class="muted">Enter yarn weights to calculate.</span>'}</div>
      <h3 style="margin-top:1rem">Composition on the sheet</h3>
      ${d.composition.map((c, i) => `<div class="condrow"><input data-cp="${i}" data-k="fiber" list="fibers" value="${esc(c.fiber)}"><input data-cp="${i}" data-k="pct" inputmode="decimal" value="${esc(c.pct)}" class="w4"><span>%</span><button class="link bad" data-cpdel="${i}">Remove</button></div>`).join('')}
      <datalist id="fibers">${FIB.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
      <button class="btn small" id="cpadd">+ Add fiber</button> ${d.composition.length ? `<span class="${Math.abs(compSum - 100) > 0.01 ? 'warn' : 'muted'} small">Total ${rN(compSum, 2)}%</span>` : ''}
    </section>

    <section class="card"><h2>Other details</h2>
      <div class="grid4">
      </div>
      <h3>Colour fastness</h3>
      <div class="grid4">
        <label>Standard<select data-fx="fastPick">${[['ISO Standard', 'ISO Standard'], ['AATCC Standard', 'AATCC Standard'], ['specific', 'Specific CF test methods…'], ['manual', 'Manual entry']].map(([v, l]) => `<option value="${v}" ${d.fastPick === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="span3">Colour fastness on the sheet<input data-d="fastness" value="${esc(d.fastness)}" placeholder="type here for anything else"></label>
      </div>
      ${d.fastPick === 'specific' ? `<div class="checks cfpick">${cfMethods().map(m => `<label class="chk mchk"><input type="checkbox" data-cf="${esc(m.code)}" ${d.fastCodes.includes(m.code) ? 'checked' : ''}><span><b>${esc(m.title)}</b> <small>[${esc(m.method)}]</small></span></label>`).join('')}</div>` : ''}
      <h3 class="mt">Shrinkage</h3>
      <div class="grid4">
        <label>Test method<select data-fx="shrinkPick"><option value="">Manual entry</option>${shrinkMethods().map(m => `<option value="${esc(m.code)}" ${d.shrinkMethod === m.method ? 'selected' : ''}>${esc(m.title)} [${esc(m.method)}]</option>`).join('')}</select></label>
        <label>Method on the sheet<input data-d="shrinkMethod" value="${esc(d.shrinkMethod)}"></label>
        <label>Wash temperature (°C)<input data-d="shrinkTemp" inputmode="decimal" value="${esc(d.shrinkTemp ?? '')}" placeholder="e.g. 50"></label>
        <label>Shrinkage requirement<input data-d="shrinkage" value="${esc(d.shrinkage)}" placeholder="e.g. -5.0% to +5.0%"></label>
      </div>
      <h3 class="mt">Finishing route</h3>
      <div class="checks finpick">${FINISH_ROUTES.map(r => `<label class="chk inline"><input type="checkbox" data-fin="${esc(r)}" ${d.finPick.includes(r) ? 'checked' : ''}> ${esc(r)}</label>`).join('')}</div>
      <label>Finishing route on the sheet<input data-d="finishing" value="${esc(d.finishing)}" placeholder="tick above or type"></label>
      <h3 style="margin-top:1rem">Logo dimensions (optional)</h3>
      ${d.logo.map((l, i) => `<div class="condrow"><input data-lg="${i}" data-k="label" value="${esc(l.label)}"><input data-lg="${i}" data-k="value" value="${esc(l.value)}"><button class="link bad" data-lgdel="${i}">Remove</button></div>`).join('')}
      <button class="btn small" id="lgadd">+ Add logo dimension</button>
      <label style="margin-top:1rem">Remarks<textarea data-d="remarks" rows="2">${esc(d.remarks)}</textarea></label>
    </section>

    <section class="card"><h2>Images (logo artwork, sample photo…)</h2>
      ${isNew ? '<p class="muted">Save the specification first, then add images.</p>' : `<div class="photos" id="simgs"></div><label class="btn"><input type="file" accept="image/*" id="simg" hidden multiple> + Add image</label>`}
    </section>
    ${isNew ? '' : '<button class="link bad" id="sdel">Delete this specification</button>'}`, true);
    window.scrollTo(0, y0);
    if (!isNew) drawImgs();
  };
  const drawImgs = async () => {
    const urls = await API.photoUrls(sp.images.map(i => i.path));
    $('#simgs').innerHTML = sp.images.map((im, i) => `<figure><img src="${esc(urls[im.path] || '')}" alt=""><input data-im="${i}" value="${esc(im.caption || '')}" placeholder="Caption (optional)"><button class="link bad" data-imdel="${i}">Remove</button></figure>`).join('') || '<p class="muted">No images yet.</p>';
  };
  const setPath = (path, v) => { const k = path.split('.'); let o = d; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; };
  /* ---- fill from a lab test report ---- */
  const applyReport = async s => {
    const res = await API.results(s.id), R = Object.fromEntries(res.map(r => [r.test_id, r]));
    const secs = s.tests?.sections || [], got = [];
    const first = code => secs.find(x => x.code === code);
    const val = t => R[t.id]?.value;
    if (s.reference_no) { sp.ref_no = s.reference_no; got.push('reference no.'); }
    if (s.buyer_name) { sp.buyer = s.buyer_name; got.push('buyer'); }
    if (!sp.description && s.item_description) sp.description = s.item_description;
    d.sampleReq = s.sample_req_no || s.report_no; d.sampleId = s.id;
    const w = first('WEIGHT'); if (w && num(val(w.tests[0])) !== null) { d.weight.nominal = num(val(w.tests[0])); got.push('weight per meter'); }
    const wd = first('WIDTH'); if (wd && num(val(wd.tests[0])) !== null) { d.width.nominal = num(val(wd.tests[0])); got.push('width'); }
    const pk = first('PICKS') || secs.find(x => x.tests.some(t => /pick/i.test(t.id + ' ' + t.name)));
    const pt = pk && pk.tests.find(t => /pick/i.test(t.id + ' ' + t.name));
    if (pt && val(pt) != null && String(val(pt)).trim() !== '') { d.picks = String(val(pt)).trim(); got.push('picks'); }
    const ss = secs.find(x => x.cat === 'ELONGATION & MODULUS' || x.cat === 'STRETCHABILITY' || /^(STRETCH|TAPE)/.test(x.code || ''));
    if (ss) {
      const base = S.methods[ss.code] && !S.methods[ss.code].stage ? S.methods[ss.code] : ss;
      d.stretch = stretchFromMethod({ ...base, code: ss.code, title: ss.title, method: ss.method, tests: ss.tests }, null);
      d.stretch.load = s.params?.[ss.id]?.load || '';
      d.stretch.lines.forEach((l, i) => { const t = ss.tests[i], r = R[t.id], v = num(r?.value);
        if (l.kind === 'min') { l.min = num(r?.req?.min) ?? l.min; l.result = v; } else l.nominal = v;
        if (l.kind === 'claim' && r?.req && num(r.req.tol) !== null && !isIsoExt(d.stretch, l)) { l.tol = num(r.req.tol); l.tolType = r.req.tolType || l.tolType; } });
      isoExtFix(d.stretch);
      got.push(`stretch & recovery (${ss.method})`);
    }
    dirty = true; draw();
    toast(`From ${s.report_no}: ${got.join(', ') || 'nothing found'}`);
  };
  const pickReport = async () => {
    const list = (await API.listSamples()).filter(s => s.status !== 'received');
    const rowsHtml = list.map(s => `<label class="chk mchk" data-q="${esc([s.report_no, s.reference_no, s.buyer_name, s.item_description, s.job_po].join(' ').toLowerCase())}"><input type="radio" name="rp" value="${s.id}">
      <span><b>${esc(s.report_no)}</b> · ${esc(s.reference_no || '—')} · ${esc(s.buyer_name || '')}<br><small class="muted">${esc(s.item_description || '')} · ${esc(STAGES[s.stage]?.label)} · ${esc(STATUS[s.status].label)}</small></span></label>`).join('');
    const pr = modal(`<h3>Choose the lab test report</h3><input id="rpq" type="search" placeholder="Search report no., reference, buyer, item…" style="margin-bottom:.6rem"><div class="mlist">${rowsHtml || '<p class="muted">No tested samples yet.</p>'}</div>`,
      dd => { const c = dd.querySelector('input[name=rp]:checked'); return c ? c.value : undefined; });
    const md = $$('.modal').pop(); $('#rpq', md).oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.mchk', md).forEach(x => (x.hidden = q && !x.dataset.q.includes(q))); };
    const sid = await pr; if (!sid) return;
    await applyReport(await API.getSample(sid));
  };
  const importPdf = async el => {
    const file = el.files[0]; el.value = ''; if (!file) return;
    try {
      toast('Reading the report…');
      const { lines, items } = await readPdf(file), text = lines.join('\n');
      const mno = text.match(REPORT_NO_RE);
      const no = !mno ? null : /LAB/.test(mno[0]) ? mno[0].replace(/^NAE\W*LAB\W*(\d{2})\W*(\d{5})$/, 'NAE-LAB-$1-$2') : mno[0];
      const hit = no && (await API.listSamples()).find(s => s.report_no === no);
      if (hit) return applyReport(await API.getSample(hit.id));
      // not in this system: read the printed values
      const norm = s => s.toLowerCase().replace(/\s+/g, '');
      const below = label => { const L = items.find(i => norm(i.str) === norm(label)); if (!L) return '';
        const c = items.filter(i => i !== L && i.y < L.y && L.y - i.y < 30 && Math.abs(i.x - L.x) < 8 && i.str.trim()).sort((a, b) => b.y - a.y); return c[0]?.str.trim() || ''; };
      const clean = s => s.replace(/(?<=[A-Za-z0-9])[\uE000-\uF8FF](?=[A-Za-z0-9])/g, '-').replace(/[\uE000-\uF8FF]/g, '').trim();
      const ref = clean(below('reference / format no.')), buyer = clean(below('buyer')), got = [];
      if (ref && ref !== '—') { sp.ref_no = ref; got.push('reference no.'); }
      if (buyer && buyer !== '—') { sp.buyer = buyer; got.push('buyer'); }
      if (no) d.sampleReq = no;
      const resOf = re => { const ln = lines.find(x => re.test(x) && /(PASS|FAIL|DATA)\s*$/.test(x)); if (!ln) return null; const m = ln.match(/(-?\d+(?:\.\d+)?)(?:\s*[–-]\s*(-?\d+(?:\.\d+)?))?\s*(?:[a-z%/]+\s*)?(PASS|FAIL|DATA)\s*$/i); return m ? num(m[2] ?? m[1]) : null; };
      const wv = resOf(/^Weight\b/i); if (wv !== null) { d.weight.nominal = wv; got.push('weight per meter'); }
      const pv = resOf(/^Picks\b/i); if (pv !== null) { d.picks = String(pv); got.push('picks'); }
      const meth = (text.match(/ASTM D ?4964|ISO 20932|LTD 06/i) || [])[0];
      const mm = meth && stretchMethods().find(m => m.method.replace(/\s/g, '').toLowerCase() === meth.replace(/\s/g, '').toLowerCase());
      if (mm) {
        d.stretch = stretchFromMethod(mm, null);
        d.stretch.lines.forEach(l => { const v = resOf(new RegExp('^' + l.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9])', 'i')); if (v !== null) { if (l.kind === 'min') l.result = v; else l.nominal = v; } });
        got.push(`stretch & recovery (${mm.method})`);
      }
      dirty = true; draw(); toast(got.length ? 'Read from the PDF: ' + got.join(', ') : 'Could not find report values in this PDF', !got.length);
    } catch (er) { toast(errMsg(er), true); }
  };
  const save = async () => {
    if (!sp.ref_no.trim() || !(sp.description || '').trim()) { toast('Reference no. and Description are required', true); return false; }
    try {
      const out = await API.saveSpec({ ...(sp.id ? { id: sp.id } : {}), ref_no: sp.ref_no.trim(), description: sp.description, buyer: sp.buyer, status: sp.status, data: d, images: sp.images });
      sp.id = out.id; dirty = false; return true;
    } catch (er) { toast(errMsg(er), true); return false; }
  };
  draw();
  const app = $('#app');
  // text edits update data only; recalculating fields redraw on "change" (never on a button press)
  const uploadImgs = async el => {
    for (const file of el.files) {
      try { toast('Uploading image…'); const blob = await shrink(file, DEMO ? 1000 : 1800); const path = await API.uploadPhoto('spec-' + sp.id, blob); sp.images.push({ path, caption: '' }); }
      catch (er) { toast(errMsg(er), true); }
    }
    el.value = ''; await save(); drawImgs(); toast('Image added');
  };
  const redraw = () => afterPointer(draw);
  app.onchange = async e => {
    const el = e.target, v = el.type === 'checkbox' ? el.checked : el.value, ds = el.dataset; dirty = true;
    if (el.id === 'simg') return uploadImgs(el);
    if (ds.top) { sp[ds.top] = v; if (ds.top === 'ref_no') $('h1').textContent = v || 'New specification'; const f = $('#sfn'); if (f) f.textContent = specFileName(sp, d) + '.pdf'; return; }
    if (ds.fx === 'fastPick') {
      d.fastPick = v;
      if (v === 'ISO Standard' || v === 'AATCC Standard') d.fastness = v;
      else if (v === 'specific') { if (!d.fastCodes.length) d.fastCodes = cfMethods().filter(m => /ISO/i.test(m.method)).map(m => m.code); d.fastness = cfText(d); }
      return redraw();
    }
    if (ds.cf) { d.fastCodes = el.checked ? [...new Set([...d.fastCodes, ds.cf])] : d.fastCodes.filter(c => c !== ds.cf); d.fastness = cfText(d); return redraw(); }
    if (ds.fx === 'shrinkPick') {
      const m = S.methods[v];
      if (m) { d.shrinkMethod = m.method; const t = m.tests.find(x => /shrink/i.test(x.id + ' ' + x.name)); if (t) d.shrinkage = shrinkReqText(t) || d.shrinkage; }
      return redraw();
    }
    if (ds.fin) { d.finPick = FINISH_ROUTES.filter(r => r === ds.fin ? el.checked : d.finPick.includes(r)); d.finishing = d.finPick.join(' + ') || 'None'; return redraw(); }
    if (ds.j) {
      d.joint[ds.j] = ds.j === 'length' ? (v === '' ? null : num(v)) : v;
      if (ds.j === 'item' && d.joint.packing && !jointPacks(v).includes(d.joint.packing)) d.joint.packing = jointPacks(v).length === 1 ? jointPacks(v)[0] : '';
      if (ds.j === 'item' && !d.joint.packing && v && jointPacks(v).length === 1) d.joint.packing = jointPacks(v)[0];
      return redraw();
    }
    if (ds.d) { d[ds.d] = v; if (ds.d === 'sampleReq') { const f = $('#sfn'); if (f) f.textContent = specFileName(sp, d) + '.pdf'; } return; }
    if (el.id === 'impdf') return importPdf(el);
    if (ds.p) {
      const numeric = /nominal|tol|load|decimals/.test(ds.p) && ds.p !== 'extension.tolType';
      setPath(ds.p, el.type === 'checkbox' ? v : numeric ? (v === '' ? null : v) : v);
      return redraw();
    }
    if (ds.sm) { const m = S.methods[v]; if (m) { d.stretch = stretchFromMethod(m, d.stretch); } return redraw(); }
    if (ds.st2) { d.stretch[ds.st2] = v; return; }
    if (ds.sl !== undefined) { const l = d.stretch.lines[+ds.sl]; l[ds.k] = ['nominal', 'tol', 'min'].includes(ds.k) ? (v === '' ? null : num(v)) : v; return ds.k === 'name' ? undefined : redraw(); }

    if (ds.yr !== undefined) { d.yarns[+ds.yr][ds.k] = ds.k === 'weight' ? (v === '' ? null : v) : v; return ds.k === 'material' || ds.k === 'weight' ? redraw() : undefined; }
    if (ds.cp !== undefined) { d.composition[+ds.cp][ds.k] = ds.k === 'pct' ? num(v) : v; return ds.k === 'pct' ? redraw() : undefined; }
    if (ds.lg !== undefined) { d.logo[+ds.lg][ds.k] = v; return; }
    if (ds.im !== undefined) { sp.images[+ds.im].caption = v; return; }
  };
  app.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const ds = b.dataset;
    if (b.id === 'jtab') { await modal(`<div class="jmodal">${jointTableHtml()}</div>`); return; }
    if (b.id === 'jinc' || b.dataset.jdel !== undefined || b.dataset.jup !== undefined) {
      const auto = d.joints === jointsAuto(d) || !String(d.joints || '').trim();   // keep typed text unless it was the automatic one
      d.jointList = d.jointList || [];
      if (b.id === 'jinc') {
        if (d.jointList.some(j => j.item === d.joint.item && j.packing === d.joint.packing && (j.length ?? null) === (d.joint.length ?? null))) return toast('This packing method is already included');
        d.jointList.push({ item: d.joint.item, packing: d.joint.packing, length: d.joint.length ?? null });
        d.joint = { item: d.joint.item, packing: '', length: null };   // ready for the next packing method of the same item
      }
      if (b.dataset.jdel !== undefined) d.jointList.splice(+b.dataset.jdel, 1);
      if (b.dataset.jup !== undefined) { const i = +b.dataset.jup; [d.jointList[i - 1], d.jointList[i]] = [d.jointList[i], d.jointList[i - 1]]; }
      if (auto) d.joints = jointsAuto(d);
      return draw();   // a button press: redraw now (the delayed redraw is for typing)
    }
    if (b.id === 'ssave') { if (await save()) { toast('Specification saved'); if (isNew) location.hash = '#/spec/' + sp.id; else draw(); } return; }
    if (b.id === 'sladdm') { const n = await ask('Modulus at what % extension?', true); if (n) { d.stretch.lines.push({ name: `Modulus at ${n.replace('%', '')}%`, unit: d.stretch.unit, kind: 'claim', nominal: null, tol: 25, tolType: '%' }); draw(); } }
    if (b.id === 'sladdr') { const n = await ask('Recovery after how long? (e.g. 30 secs, 1 min, 30 min)', true); if (n) { d.stretch.lines.push({ name: `Recovery – ${n}`, unit: '%', kind: 'min', min: 85 }); draw(); } }
    if (b.id === 'sladdx') { const n = await ask('Name of the result line', true); if (n) { d.stretch.lines.push({ name: n, unit: '', kind: 'claim', nominal: null, tol: null, tolType: '%' }); draw(); } }
    if (ds.sldel !== undefined) { d.stretch.lines.splice(+ds.sldel, 1); draw(); }
    if (b.id === 'impick') { await pickReport(); }
    if (b.id === 'yradd') { d.yarns.push({ role: 'Other', desc: '', material: 'Polyester', weight: null }); draw(); }
    if (ds.yrdel !== undefined) { d.yarns.splice(+ds.yrdel, 1); draw(); }
    if (b.id === 'usecalc') { d.composition = calcComposition(d.yarns, +d.decimals || 0).lines.map(({ fiber, pct }) => ({ fiber, pct })); dirty = true; draw(); toast('Composition filled from the calculator'); }
    if (b.id === 'cpadd') { d.composition.push({ fiber: '', pct: null }); draw(); }
    if (ds.cpdel !== undefined) { d.composition.splice(+ds.cpdel, 1); draw(); }
    if (b.id === 'lgadd') { d.logo.push({ label: d.logo.length ? '' : 'Logo Repeat Length', value: '' }); draw(); }
    if (ds.lgdel !== undefined) { d.logo.splice(+ds.lgdel, 1); draw(); }
    if (ds.imdel !== undefined) { if (await ask('Remove this image?')) { const [im] = sp.images.splice(+ds.imdel, 1); await save(); API.removePhoto(im.path); drawImgs(); } }
    if (b.id === 'sdel') { if (await ask(`Delete specification ${sp.ref_no}?`)) { try { await API.deleteSpec(sp.id); location.hash = '#/specs'; } catch (er) { toast(errMsg(er), true); } } }
  };
  app.oninput = null;
}

/* printable specification sheet (same layout as the lab's Excel sheets) */
async function viewSpecPrint(id) {
  page('<div class="loading">Loading…</div>');
  const sp = await API.getSpec(id), d = specData(sp.data);
  const urls = await API.photoUrls((sp.images || []).map(i => i.path));
  const wt = specWidthTol(d.width), st = d.stretch;
  const modL = st.lines.filter(l => /modulus/i.test(l.name)), extL = st.lines.find(l => /extension|stretch/i.test(l.name)), other = st.lines.filter(l => !modL.includes(l) && l !== extL);
  const pctOf = l => (/(\d+(?:\.\d+)?)\s*%/.exec(l.name) || [])[1];
  const iso = /iso/i.test(st.method), single = modL.length === 1;
  const modTitle = iso && single ? `MODULUS (@${esc(pctOf(modL[0]) || '')}% EXTENSION) [${esc(st.method.replace(/\s+/g, ''))}]` : `MODULUS [${esc(st.method)}]`;
  const lines = t => String(t || '').split('\n').filter(Boolean).map(esc).join('<br>');
  const box = (title, body) => `<td><h4>${title}</h4><div class="spv">${body || '&nbsp;'}</div></td>`;
  const mtab = modL.length ? `<table class="spt"><tr><th>Unit</th>${modL.map(l => `<th>${single || !pctOf(l) ? esc(st.unit) : esc(pctOf(l)) + '% ' + esc(st.unit)}</th>`).join('')}</tr>
    ${[['Minimum', 'min'], ['Nominal', 'nom'], ['Maximum', 'max']].map(([lb, k]) => `<tr><td>${lb}</td>${modL.map(l => { const r = lineRange(l) || {}; return `<td>${k === 'nom' ? esc(l.nominal ?? '') : r[k] ?? ''}</td>`; }).join('')}</tr>`).join('')}</table>` : '';
  const er = extL ? lineRange(extL) || {} : {};
  const etab = extL ? `<table class="spt"><tr><th>Unit</th><th>%</th></tr><tr><td>Minimum</td><td>${er.min ?? ''}</td></tr><tr><td>Nominal</td><td>${esc(extL.nominal ?? '')}</td></tr><tr><td>Maximum</td><td>${er.max ?? ''}</td></tr></table>` : '';
  const otab = other.length ? `<table class="spc" style="margin-top:6px">${other.map(l => { const r = lineRange(l); return `<tr><td>${esc(l.name)}</td><td>${l.kind === 'min' ? 'Min ' + esc(l.min ?? '') + esc(l.unit === '%' ? '%' : ' ' + (l.unit || '')) : esc(l.nominal ?? '') + (r ? ` (${r.min} – ${r.max})` : '')}</td></tr>`; }).join('')}</table>` : '';
  const fname = specFileName(sp, d);
  page(`<div class="noprint row-between"><div><a class="link" href="#/specs">← Specifications</a><div class="muted small">PDF file name: <b>${esc(fname)}.pdf</b></div></div><div class="fbtns">${can('specs') ? `<a class="btn" href="#/spec/${id}">Edit</a>` : ''}<button class="btn primary" id="sprt">Print / Save PDF</button></div></div>
  ${sp.status !== 'Issued' ? '<div class="noprint alert">Draft – set the status to Issued when the specification is final.</div>' : ''}
  <article class="report specsheet">
    <div class="sphead"><img src="${esc(LOGO)}" alt="Naturub"><h1>${esc(CFG.COMPANY)}</h1><h2>SPECIFICATION SHEET</h2></div>
    <table class="spg">
      <tr>${box('REF. NO', esc(sp.ref_no))}${box('DESCRIPTION', esc(sp.description))}</tr>
      <tr>${box('WOVEN/KNITTED (GAUGE)', esc(d.construction) + (d.gauge ? ' (' + esc(d.gauge) + ')' : ''))}${box('TOTAL WIDTH', d.width.nominal ? `${esc(d.width.nominal)} mm &nbsp; ± ${wt === null ? '' : (+wt).toFixed(1)} mm` : '')}</tr>
      <tr><td><h4>${modTitle}</h4><div class="spv left">${st.load ? `<div class="load">LOAD &nbsp; (${esc(st.load)} ${esc(st.unit)})</div>` : ''}${mtab}</div></td><td><h4>CONSTANT RATE OF EXTENSION [${esc(st.method)}]</h4><div class="spv">${etab}${otab}</div></td></tr>
      <tr>${box('COMPOSITION %', `<table class="spc">${(d.composition || []).map(c => `<tr><td>${esc(c.fiber)}</td><td>${esc(c.pct)}%</td></tr>`).join('')}</table>`)}${box('FINISHED ENDS PER 1cm [picks]', esc(d.picks))}</tr>
      <tr>${box('WEIGHT / 100 cm', d.weight.nominal ? `${esc(d.weight.nominal)} g &nbsp;&nbsp; ± ${esc(d.weight.tol)}%` : '')}${box('JOINTS', (d.jointList || []).length && d.joints === jointsAuto(d)
        ? d.jointList.map(j => { const r = jointRule(j.item, j.packing); return `<div class="jline">${esc(jointText(j) || j.item + ' · ' + j.packing)}${r?.remarks ? `<div class="spnote">${esc(r.remarks)}</div>` : ''}</div>`; }).join('')
        : esc(d.joints).replace(/\n/g, '<br>'))}</tr>
      <tr>${box('WARP YARN', lines(d.warp))}${box('WEFT YARN', lines(d.weft))}</tr>
      <tr>${box('ELASTANE', lines(d.elastane))}${box('COLOUR FASTNESS', esc(d.fastness))}</tr>
      <tr>${box(`SHRINKAGE${d.shrinkTemp ? ` (@ ${esc(d.shrinkTemp)} °C)` : ''} [${esc(d.shrinkMethod)}]`, esc(d.shrinkage))}${box('FINISHING ROUTE', esc(d.finishing))}</tr>
      ${d.logo.length ? `<tr><td colspan="2"><h4>Logo Dimensions</h4><table class="spc">${d.logo.map(l => `<tr><td><b>${esc(l.label)}</b></td><td>${esc(l.value)}</td></tr>`).join('')}</table></td></tr>` : ''}
      ${(sp.images || []).length ? `<tr><td colspan="2"><div class="spimgs">${sp.images.map(im => `<figure><img src="${esc(urls[im.path] || '')}" alt="">${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''}</figure>`).join('')}</div></td></tr>` : ''}
      ${d.remarks ? `<tr><td colspan="2"><h4>Remarks</h4><div class="spv left">${lines(d.remarks)}</div></td></tr>` : ''}
      <tr><td colspan="2" class="spdate"><b>Date Created : ${esc(fmtDate(d.date))}</b>${d.sampleReq ? ` &nbsp;·&nbsp; Sample request: ${esc(d.sampleReq)}` : ''}${sp.buyer ? ` &nbsp;·&nbsp; Buyer: ${esc(sp.buyer)}` : ''}<br>‘’ This specification is considered valid for a period of two years”.</td></tr>
    </table>
    <p class="spfoot">“ COLOUR FASTNESS PROPERTIES &nbsp;&nbsp; WILL BE MET AT THE BULK STAGE EXCEPT NEON COLORS ”<br>Capacity allocated based on the machine availability at the time of PO placement.</p>
  </article>`);
  $('#sprt').onclick = () => printAs(fname);
}

/* ------------------------------ help ------------------------------- */
const HELP = [
  { group: 'Daily work', items: [
    ['Receive a new sample', 'Menu → Receive sample → 1 Received from (stage) → 2 Sample details → 3 Test methods → Save & start testing', '#/new', 'receive'],
    ['Extra duty request', 'Receive sample → Extra Duty – Sample (Reference no. required) or Extra Duty – Production (Job and Reference no. required) → Weight per meter and Hand stretch are added → choose ASTM D4964, ISO 20932 or LTD 06 for stretch & recovery', '#/new', 'receive'],
    ['Tape setting request', 'Receive sample → Tape Setting → Job, Reference and Machine number required → Weight per meter and Hand stretch ticked by default → choose ASTM D4964 (±5% of claim) or ISO 20932 (±10 from claim) → + Add more test methods if requested', '#/new', 'receive'],
    ['Colour fastness, shrinkage and finishing on a specification', 'Specification → Other details: choose ISO / AATCC Standard or specific CF test methods; choose the shrinkage method and wash temperature; tick the finishing route. Every field can also be typed by hand', '#/specs', 'specs'],
    ['Claims taken from a specification', 'When the Reference no. and buyer match a specification, the claim weight, width, stretch and modulus are filled in by themselves. On the test sheet: “Take claims from specification”', '#/specs', ''],
    ['Rename a test (e.g. Modulus at 30% → 20%)', 'Test sheet → the pencil ✎ next to the test name', '#/', 'enter'],
    ['Find a sample', 'Samples → search box (report no., PO, reference, machine no., item, buyer)', '#/', ''],
    ['See samples by stage or status', 'Samples → coloured stage tiles, and the tabs Open / Awaiting approval / Approved / All', '#/', ''],
  ] },
  { group: 'On the test sheet (open a sample)', items: [
    ['Enter results', 'Samples → open the sample → type each result; it saves by itself and shows PASS / FAIL / DATA', '#/', 'enter'],
    ['Change a requirement for this sample', 'Under the test: Requirement … → Edit (claim, tolerance, min grade, required text)', '#/', 'edit_req'],
    ['Remove one test', 'Under the test: Requirement … → Remove', '#/', 'edit_req'],
    ['Remove a whole test method', 'Test method heading (right side) → Remove method', '#/', 'edit_req'],
    ['Add a test (modulus point, recovery time, appearance item…)', 'End of a test method → + Add test', '#/', 'edit_req'],
    ['Add a test method', 'Below the last test method → + Add test method', '#/', 'edit_req'],
    ['Add or rename test conditions (load, washes…)', 'Test method heading → Edit conditions', '#/', 'edit_req'],
    ['Change PASS / FAIL by hand', 'Under the result → the “Auto verdict” box → choose PASS, FAIL or DATA', '#/', 'submit'],
    ['Add specimen photos', 'Tested specimens (photos) → + Add photo (opens the camera on a phone)', '#/', 'enter'],
  ] },
  { group: 'Approval and reports', items: [
    ['Submit a report for approval', 'Test sheet → bar at the bottom → Submit for approval (when every test has a result)', '#/', 'submit'],
    ['Approve or return a report', 'Samples → Awaiting approval → open the sample → Approve report / Return for correction', '#/', 'approve'],
    ['Print or save the report as PDF', 'Test sheet → View / print report → Print / Save PDF', '#/', ''],
    ['Download the sample list (Excel or CSV)', 'Samples → Excel (or CSV)', '#/', ''],
    ['Daily, weekly or monthly summary', 'Menu → Reports → Daily / Weekly / Monthly, period, stage, buyer → Excel (7 sheets), CSV or Print', '#/reports', 'reports'],
  ] },
  { group: 'Specifications', items: [
    ['See or print a specification', 'Menu → Specifications → Print. The PDF is named Reference no._Buyer_Sample request no.', '#/specs', ''],
    ['Create a specification', 'Specifications → + New specification → fill the sections → Save specification → Print / PDF', '#/spec/new', 'specs'],
    ['Copy a specification', 'Specifications → Copy → new reference no.', '#/specs', 'specs'],
    ['Fill a specification from a test report', 'Specification → Fill from a lab test report → Choose a report (from the system) or Upload report PDF', '#/spec/new', 'specs'],
    ['Stretch & recovery on a specification', 'Specification → Stretch & recovery → choose the test method (ASTM D4964, ISO 20932, LTD 06 or your own) → nominal values; min / max are calculated', '#/spec/new', 'specs'],
    ['Calculate fiber composition', 'Specification → Fiber composition calculator → yarn weights (covered yarns split by their reference %) → Use as composition', '#/specs', 'specs'],
    ['Add images to a specification', 'Specification → Images → + Add image (save the specification first)', '#/specs', 'specs'],
    ['Covered spandex / rubber references', 'Specifications → Covered yarn refs → + Add reference or edit %', '#/yarns', ''],
    ['Download specifications to Excel', 'Specifications → Excel', '#/specs', ''],
  ] },
  { group: 'Setup (Head of Laboratory / Administrator)', items: [
    ['Register a new buyer', 'Menu → Buyers → + Register new buyer → buyer name → tick test methods → Register buyer → set requirements → Save buyer format', '#/format/new', 'formats'],
    ['Change a buyer\'s requirements or methods', 'Menu → Buyers → Edit → change → Save buyer format', '#/formats', 'formats'],
    ['Copy a buyer', 'Menu → Buyers → Copy', '#/formats', 'formats'],
    ['Create a new test method', 'Menu → Test methods → + New test method (or Copy on an existing one) → name + standard → adjust → Save test method', '#/methods', 'formats'],
    ['Requirement “Text only”', 'In any test: Test details → Result type → Text only. PASS when the result matches the required text', '#/methods', 'formats'],
    ['Add users, roles and rights', 'Supabase → Authentication → Add user; then Menu → Users & rights → name, role, rights', '#/users', 'users'],
    ['Delete all test reports or all specifications', 'Administrator account only: Menu → Users & rights → Clear data (bottom) → type DELETE', '#/users', 'users'],
    ['How report numbers are made', 'NAE + year (26) + SR / PR / ES / EP / TS (request type) + day of the year (001–366) + number that day (001…), e.g. NAE26PR353001', '#/', ''],
    ['Delete a test request', 'Test sheet → Delete request (bottom bar) → reason. Only before it is submitted for approval. The log is under Users & rights → Deleted test requests', '#/', 'delete_req'],
    ['E-signatures', 'Administrator: Users & rights → each person → Upload signature (a photo or scan of the signature, ideally on white or transparent). It prints on the test report: Tested by (Laboratory Technician) and Approved by (Head of the Laboratory)', '#/users', 'users'],
    ['Test groups (combine similar tests in reports)', 'Test groups → Arrange test groups: name a group and tick its test methods (e.g. all Stretch & Recovery). “Most failed tests” and “Tests by test group” in Summary reports count each group together', '#/groups', 'reports'],
    ['Register a request for an earlier date', 'Receive sample → Received date & time: pick the earlier date and time. The report number and due date follow that date. Submit for approval and Approve also ask for the date & time the work was done', '#/new', 'receive'],
    ['Correct dates of a past report', 'Head of Laboratory / Administrator: open a submitted or approved report → Correct dates: received, testing completed and approved date & time', '#/', 'approve'],
    ['Due date (TAT)', 'Set automatically from the test methods (Test methods → TAT hours / Overnight). Head of Laboratory / Administrator: change it on Receive sample or Edit registration with a TAT extension reason', '#/new', 'receive'],
    ['Edit registration (go back to receiving)', 'Open the sample → Edit registration: change stage, buyer, numbers, item details and tick / untick test methods', '#/', 'edit_req'],
    ['Correct results during approval', 'Head of Lab / Administrator: open a submitted report → change results, requirements, tests or registration, then Approve', '#/', 'approve'],
    ['Joint allowance on a specification', 'Specifications → open / new → Width, weight and picks → Joints: choose Product item and Packing method; the agreed rate is filled in. Specifications → Joint allowance shows the definitions and master table', '#/joints', ''],
    ['Fiber analysis (AATCC TM20A)', 'Receive sample → + Add more test methods → FIBER CONTENT → Fiber Analysis: Quantitative. Requirement SINGLE FIBER 0.0% / BLENDED FIBER +/-3.0% (Edit to change). Enter the Claim fiber of the item (e.g. Polyamide 78, Elastane 22), then the Result fiber %', '#/new', 'receive'],
    ['Sample request no.', 'Receive sample → Sample Room → Sample request no. (required). Shown on the test sheet and report, and used in the specification PDF name', '#/new', 'receive'],
    ['My name, password, sign out', 'Computer: your name at the bottom left. Phone: More', '#/account', ''],
  ] },
];
function viewHelp() {
  const base = location.href.split('#')[0];
  page(`<div class="row-between"><div><h1>Help – where to find each function</h1><p class="muted">Press <b>Open</b> to go straight there. Functions marked “not for your role” need another right.</p></div></div>
  <input id="hq" type="search" placeholder="Search, e.g. remove, buyer, PDF, machine…" class="hsearch">
  ${HELP.map(g => `<section class="card hgroup"><h2>${esc(g.group)}</h2>${g.items.map(([t, where, link, right]) => `
    <div class="hrow" data-q="${esc((t + ' ' + where).toLowerCase())}"><div><b>${esc(t)}</b><p>${esc(where)}</p><small class="muted">Direct link: ${esc(base + link)}</small></div>
      ${!right || can(right) ? `<a class="btn small" href="${link}">Open</a>` : '<span class="muted small">not for your role</span>'}</div>`).join('')}</section>`).join('')}`);
  $('#hq').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.hrow').forEach(r => (r.hidden = q && !r.dataset.q.includes(q))); $$('.hgroup').forEach(g => (g.hidden = !$$('.hrow', g).some(r => !r.hidden))); };
}

/* ----------------------------- account ----------------------------- */
function viewAccount() {
  page(`<h1>My account</h1>
  <div class="card form">
    <p><b>${esc(S.profile.full_name)}</b> – ${esc(ROLE_LABEL[S.profile.role])}</p>
    <label>Display name<input id="nm" value="${esc(S.profile.full_name)}"></label>
    ${DEMO ? '' : '<label>New password<input id="pw" type="password" autocomplete="new-password"></label>'}
    <div class="actions"><button class="btn" id="out">Sign out</button><button class="btn primary" id="sv">Save</button></div>
  </div>
  <div class="card menu narrow-only">
    <a href="#/specs">${ic('ruler')} Specifications</a>
    ${can('formats') ? `<a href="#/formats">${ic('doc')} Buyers & report formats</a><a href="#/methods">${ic('flask')} Test methods</a>` : ''}
    ${can('users') ? `<a href="#/users">${ic('users')} Users & rights</a>` : ''}
    ${can('reports') ? `<a href="#/reports">${ic('chart')} Summary reports</a>` : ''}
  </div>
  <div class="card"><h2>My e-signature</h2><div id="mysig" class="sigbox">${S.profile.signature ? '' : '<span class="muted">No signature yet – the administrator uploads it under Users &amp; rights.</span>'}</div></div>
  <div class="card"><h2>My rights</h2><div class="rights">${RIGHTS.map(([r, l]) => `<span class="rt-chip ${can(r) ? 'on' : ''}">${l}</span>`).join('')}</div></div>
  ${DEMO ? '<div class="card"><p class="muted small">Demo data: about 60 days of example samples were created so the reports have something to show.</p><button class="btn bad" id="wipe">Clear demo data</button></div>' : ''}`);
  if (S.profile.signature) API.photoUrls([S.profile.signature]).then(u => { $('#mysig').innerHTML = `<img src="${esc(u[S.profile.signature] || '')}" alt="My signature">`; });
  $('#sv').onclick = async () => {
    try {
      const p = await API.updateProfile(S.profile.id, { full_name: $('#nm').value }); S.profile = S.people[p.id] = p;
      if ($('#pw')?.value) await API.updatePassword($('#pw').value);
      toast('Saved'); shell(); router();
    } catch (er) { toast(errMsg(er), true); }
  };
  $('#out').onclick = async () => { await API.signOut(); S.user = null; location.hash = '#/'; viewLogin(); };
  $('#wipe') && ($('#wipe').onclick = async () => { if (await ask('Delete all demo data? Fresh example data is created at the next sign-in.')) { try { localStorage.removeItem('naturub_lab_demo_v4'); } catch (e) { /* ignore */ } location.reload(); } });
}

/* ------------------------------ start ------------------------------ */
window.addEventListener('hashchange', router);
(async () => {
  try {
    S.user = await API.init();
    if (S.user && S.recovery) viewSetPassword();
    else if (S.user) await afterLogin(); else viewLogin();
  } catch (e) {
    console.error(e);
    document.body.innerHTML = `<div class="login"><div class="login-card bad">Could not start: ${esc(errMsg(e))}<br>Check SUPABASE_URL and SUPABASE_ANON_KEY in config.js.</div></div>`;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.__INLINE__) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
