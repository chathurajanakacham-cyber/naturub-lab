/* =====================================================================
   TEST METHODS and BUYER FORMATS (built-in)                version 5

   A TEST METHOD is one test as it is requested, e.g. "CF to Washing
   [ISO 105-C06]" – it holds all its result lines (color change AND
   staining) and its test conditions.
   A BUYER FORMAT is a buyer + the list of test methods that buyer uses,
   with that buyer's requirements.

   The Head of Lab / Admin can make new test methods (also by copying one)
   and register new buyers inside the app (menus "Methods" and
   "Formats"); those are saved in the database and appear in the lists.

   Result line fields:
     id      key inside the method      name   text shown in the report
     unit    unit                       note   extra requirement text
     kind    claim  – claim ± tolerance (tolType '%' of claim or 'abs')
                      auto:'width' picks the width tolerance by itself
                      lock:true    tolerance is fixed (tape setting)
             range  – Min / Max          min / max – one limit
             grade  – grey-scale ≥ min   stain – 6 multifibre grades ≥ min
             eval   – Satisfactory / Not satisfactory
             pair   – two readings (from – to)
             hand   – hand stretch: from (default 10 cm) – stretched to;
                      the stretched length must be claim ± tolerance (2.0 cm)
             text   – text result; PASS when it matches the required text
             fiber  – fiber composition: claim % per fiber; single fiber ± tol (0.0%),
                      blended fibers ± tol (3.0%)
             data   – reported as DATA only
     req     default requirement (blank = filled in on the test sheet)
   ===================================================================== */
(function () {
  const STAIN = ['Ace', 'Cot', 'Nyl', 'Pol', 'Acr', 'Wool'];
  const clone = o => JSON.parse(JSON.stringify(o));
  const L = (id, name, unit, kind, req = {}, extra = {}) => Object.assign({ id, name, unit, kind, req }, extra);
  const M = (code, cat, title, method, tests, params = [], extra = {}) => Object.assign({ code, cat, title, method, params, tests }, extra);
  const claim = (tol, tolType = '%') => ({ claim: null, tol, tolType });

  const PHY = 'PHYSICAL', ELO = 'ELONGATION & MODULUS', DIM = 'DIMENSIONAL STABILITY & APPEARANCE', CF = 'COLOR FASTNESS', TAPE = 'STRETCHABILITY', FIB = 'FIBER CONTENT';
  const LOAD = u => ({ key: 'load', label: 'Load (' + u + ')' });
  const WASHP = (washes = '1', tumble = 'Low') => [{ key: 'machine_wash', label: 'Machine wash', def: 'Warm' }, { key: 'washes', label: 'Washes', def: washes },
    { key: 'tumble', label: 'Tumble dry', def: tumble }, { key: 'load', label: 'Load (lbs)' }];

  /* ------------------------- test method catalogue ------------------------- */
  const METHODS = [
    M('WEIGHT', PHY, 'Weight per meter', 'ASTM D3776', [L('weight', 'Weight', 'g/m', 'claim', claim(5))]),
    M('WIDTH', PHY, 'Width', 'In-house', [L('width', 'Width', 'mm', 'claim', { claim: null, tol: null, tolType: 'abs', auto: 'width' })]),
    M('HAND', PHY, 'Hand Stretch', 'In-house', [L('hand', 'Hand Stretch', 'cm', 'hand', { from: 10, claim: null, tol: 2, tolType: 'abs' })]),
    M('PICKS', PHY, 'Picks', 'In-house', [L('picks', 'Picks', 'count per 1 cm', 'data')]),

    M('STRETCH_ASTM', ELO, 'Stretch & Modulus', 'ASTM D4964', [
      L('ext', 'Extension', '%', 'claim', claim(5)),
      L('mod30', 'Modulus at 30%', 'lbs', 'claim', claim(25)), L('mod50', 'Modulus at 50%', 'lbs', 'claim', claim(25)), L('mod70', 'Modulus at 70%', 'lbs', 'claim', claim(25)),
      L('rec', 'Recovery @ 30 secs', '%', 'min', { min: 85 }),
    ], [LOAD('lbs')]),
    M('STRETCH_ISO', ELO, 'Stretch & Modulus', 'ISO 20932', [
      L('ext', 'Extension', '%', 'claim', claim(10, 'abs')),
      L('mod', 'Modulus', 'kgf', 'claim', claim(25)),
      L('rec1', 'Recovery – 1 min', '%', 'min', { min: null }), L('rec30', 'Recovery – 30 min', '%', 'min', { min: null }),
    ], [LOAD('kgf'), { key: 'at_ext', label: '@ % Extension' }]),
    M('STRETCH_LTD06', ELO, 'Stretch & Modulus', 'LTD 06', [
      L('ext', 'Extension', '%', 'claim', claim(5)),
      ...[20, 40, 60, 80].map(p => L('mod' + p, 'Modulus at ' + p + '%', 'lbs', 'claim', claim(25))),
      L('rec30s', 'Recovery @ 30 secs', '%', 'min', { min: 85 }), L('recm', 'Recovery Machine – Immediate', '%', 'data', {}, { note: 'Report actual' }),
    ], [LOAD('lbs')]),

    M('LAUNDER_AATCC135', DIM, 'Home Laundering', 'AATCC 135', [
      L('shrink', 'Dimensional Stability – Shrinkage', '%', 'range', { min: -5, max: 5 }),
      L('gen', 'Appearance – General appearance', '', 'eval'), L('cc', 'Appearance – Color change', '', 'grade', { min: '4' }),
      L('self', 'Appearance – Self-staining', '', 'grade', { min: '4-5' }), L('pill', 'Appearance – Pilling', '', 'grade', { min: '3-4' }),
    ], WASHP('3', '3')),
    M('LAUNDER_ISO6330', DIM, 'Dimensional Stability', 'BS EN ISO 6330', [
      L('shrink', 'Shrinkage', '%', 'range', { min: -5, max: 5 }),
      L('gen', 'Appearance – General appearance', '', 'eval'), L('cc', 'Appearance – Color change', '', 'grade', { min: '4' }), L('pill', 'Appearance – Pilling', '', 'grade', { min: '4' }),
    ], [{ key: 'machine_wash', label: 'Machine wash', def: 'Warm' }, { key: 'washes', label: 'Washes', def: '1' }, { key: 'dry', label: 'Dry', def: '1' }, { key: 'tumble', label: 'Tumble dry', def: 'Low' }]),
    M('APPEAR_AATCC143', DIM, 'Appearance after care', 'AATCC 143 / ISO 15487', [
      L('gen', 'General appearance', '', 'eval'), L('cc', 'Color change', '', 'grade', { min: '4' }), L('pill', 'Pilling', '', 'grade', { min: '3-4' }),
    ]),

    M('CROCK_AATCC8', CF, 'CF to Crocking', 'AATCC 8', [L('dry', 'Dry', '', 'grade', { min: '4' }), L('wet', 'Wet', '', 'grade', { min: '3' })]),
    M('RUB_ISOX12', CF, 'CF to Rubbing', 'ISO 105-X12', [L('dry', 'Dry', '', 'grade', { min: '4' }), L('wet', 'Wet', '', 'grade', { min: '3' })]),
    M('WASH_ISOC06', CF, 'CF to Washing', 'ISO 105-C06', [L('cc', 'Color change', '', 'grade', { min: '4' }), L('st', 'Staining', '', 'stain', { min: '4' })]),
    M('WASH_AATCC61', CF, 'CF to Washing', 'AATCC 61-2A', [L('cc', 'Color change', '', 'grade', { min: '4' }), L('st', 'Staining', '', 'stain', { min: '3-4' })]),
    M('WATER_ISOE01', CF, 'CF to Water', 'ISO 105-E01', [L('cc', 'Color change', '', 'grade', { min: '4' }), L('st', 'Staining', '', 'stain', { min: '4' })]),
    M('WATER_AATCC107', CF, 'CF to Water', 'AATCC 107', [L('cc', 'Color change', '', 'grade', { min: '4' }), L('st', 'Staining', '', 'stain', { min: '4' })]),
    M('PERSP_ISOE04', CF, 'CF to Perspiration', 'ISO 105-E04', [
      L('acc', 'Acid – Color change', '', 'grade', { min: '4' }), L('ast', 'Acid – Staining', '', 'stain', { min: '3-4' }),
      L('kcc', 'Alkaline – Color change', '', 'grade', { min: '4' }), L('kst', 'Alkaline – Staining', '', 'stain', { min: '3-4' }),
    ]),
    M('PERSP_AATCC15', CF, 'CF to Perspiration', 'AATCC 15', [L('cc', 'Color change', '', 'grade', { min: '4' }), L('st', 'Staining', '', 'stain', { min: '3-4' })]),
    M('FIBER_AATCC20A', FIB, 'Fiber Analysis: Quantitative', 'AATCC TM20A (Mechanical Separation)',
      [L('fib', 'Fiber composition', '%', 'fiber', { claim: [], single: 0, blend: 3 })]),
    M('PHENOLIC_ISOX18', CF, 'CF to Phenolic Yellowing', 'ISO 105-X18', [L('st', 'Staining (yellowing)', '', 'grade', { min: '4' })]),

    // Tape setting: stretchability only, tolerance fixed for every buyer
    M('TAPE_ASTM', TAPE, 'Stretchability', 'ASTM D4964', [L('ext', 'Stretch (Extension)', '%', 'claim', { claim: null, tol: 5, tolType: '%', lock: true })], [LOAD('lbs')], { stage: 'tape_setting' }),
    M('TAPE_ISO', TAPE, 'Stretchability', 'ISO 20932', [L('ext', 'Stretch (Extension)', '%', 'claim', { claim: null, tol: 10, tolType: 'abs', lock: true })], [LOAD('kgf')], { stage: 'tape_setting' }),
  ];
  const BY = Object.fromEntries(METHODS.map(m => [m.code, m]));

  /* use a method in a buyer format, with that buyer's changes */
  function use(code, o = {}) {
    const m = clone(BY[code]);
    if (o.title) m.title = o.title;
    if (o.method) m.method = o.method;
    if (o.params) m.params = o.params;
    if (o.tests) m.tests = o.tests;
    if (o.drop) m.tests = m.tests.filter(t => !o.drop.includes(t.id));
    Object.entries(o.req || {}).forEach(([id, r]) => { const t = m.tests.find(x => x.id === id); if (t) t.req = Object.assign({}, t.req, r); });
    Object.entries(o.set || {}).forEach(([id, r]) => { const t = m.tests.find(x => x.id === id); if (t) Object.assign(t, r); });
    if (o.add) m.tests.push(...o.add);
    m.id = m.code;
    return m;
  }
  const blank = { min: null };
  const physical = (o = {}) => [use('WEIGHT', o.weight), use('WIDTH'), use('HAND'), use('PICKS', o.picks)];
  const iso = (persp = { acc: { min: '4' }, ast: { min: '3-4' }, kcc: { min: '4' }, kst: { min: '3-4' } }) =>
    [use('WASH_ISOC06'), use('RUB_ISOX12'), use('WATER_ISOE01'), use('PERSP_ISOE04', { req: persp })];
  const perspBlank = { acc: blank, ast: blank, kcc: blank, kst: blank };
  const persp4 = { acc: { min: '4' }, ast: { min: '4' }, kcc: { min: '4' }, kst: { min: '4' } };

  /* USA buyer (AATCC) defaults: shrinkage -5.0 % to +5.0 %; colour fastness colour change & staining 4; crocking dry 4, wet 3.
     PVH keeps its own report requirements. */
  const AATCC_BASE = (label, buyer, pvh) => ({
    label, buyer, testedBy: 'Laboratory Supervisor', gradeDecimal: true,
    sections: [
      ...physical({ picks: { set: { picks: { unit: 'count per inch' } } } }),
      use('STRETCH_ASTM'),
      use('LAUNDER_AATCC135', { req: { shrink: pvh ? { min: -5, max: 3 } : { min: -5, max: 5 } } }),
      use('CROCK_AATCC8', { req: pvh ? { dry: { min: '3-4' }, wet: { min: '2-3' } } : { dry: { min: '4' }, wet: { min: '3' } }, add: pvh ? [L('app', 'Appearance', '', 'eval', {}, { note: 'Symbols and writing must be legible' })] : [] }),
      use('WASH_AATCC61', { method: 'AATCC 61-2A Mod.', req: { cc: { min: '4' }, st: { min: '4' } }, add: [L('app', 'Appearance', '', 'eval', {}, { note: 'No puckering/hardening of edges; no fraying; writing legible' })] }),
      use('WATER_AATCC107', { req: { cc: { min: '4' }, st: { min: '4' } } }),
      use('PERSP_ISOE04', { req: pvh ? perspBlank : persp4 }),
    ],
  });

  const TEMPLATES = {
    AATCC: AATCC_BASE('AATCC (USA Buyer)', 'USA Buyer', false),
    PVH_CK: AATCC_BASE('PVH Corp. (CK)', 'PVH Corp. (CK)', true),
    WALMART: {
      label: 'Walmart Softline', buyer: 'Walmart', testedBy: 'Laboratory Assistant', gradeDecimal: true,
      sections: [
        ...physical(),
        use('STRETCH_ASTM', { params: [LOAD('lbf')], set: { mod30: { unit: 'lbf' }, mod50: { unit: 'lbf' }, mod70: { unit: 'lbf' }, rec: { kind: 'data', req: {} } } }),
        use('LAUNDER_AATCC135', { title: 'After Care', params: [{ key: 'machine_wash', label: 'Machine wash', def: 'Warm' }, { key: 'washes', label: 'Washes', def: '3' }, { key: 'tumble', label: 'Tumble dry', def: '3' }, { key: 'load', label: 'Load (lbs)', def: '4' }],
          tests: [L('shrink', 'Dimensional Stability – Shrinkage', '%', 'range', { min: -3, max: 1 }), L('gen', 'Appearance – General appearance', '', 'eval'),
            L('pill', 'Appearance – Pilling', '', 'grade', { min: '3' }), L('defect', 'Appearance – Any observed defect', '', 'eval'),
            L('cc', 'Home Laundering – Color change', '', 'grade', { min: '4' }), L('st', 'Home Laundering – Staining', '', 'stain', { min: '3-4' })] }),
        use('CROCK_AATCC8'),
        use('WASH_AATCC61', { req: { cc: blank, st: blank } }),
        use('PERSP_ISOE04', { req: perspBlank }),
      ],
    },
    PENTI: {
      label: 'Penti', buyer: 'Penti', testedBy: 'Laboratory Supervisor',
      sections: [...physical({ weight: {} }), use('STRETCH_ISO'), use('LAUNDER_ISO6330', { drop: ['gen', 'cc', 'pill'], req: { shrink: { min: -3, max: 3 } } }), ...iso()],
    },
    VS: {
      label: "Victoria's Secret", buyer: "Victoria's Secret", testedBy: 'Laboratory Supervisor', gradeDecimal: true,
      sections: [
        ...physical({ weight: { req: { weight: { tol: 10 } } }, picks: { set: { picks: { kind: 'claim', req: claim(10) } } } }),
        use('STRETCH_LTD06'),
        use('LAUNDER_AATCC135', { params: [{ key: 'machine_wash', label: 'Machine wash', def: 'Warm' }, { key: 'tumble', label: 'Tumble dry', def: 'Low' }, { key: 'load', label: 'Load (lbs)', def: '4' }],
          tests: [L('shrink1', 'Dimensional Stability – 1 wash, Shrinkage', '%', 'min', { min: -5 }, { note: 'Shrinkage not more than 5.0%' }),
            L('shrink5', 'Dimensional Stability – 5 washes, Shrinkage', '%', 'min', { min: -5 }, { note: 'Shrinkage not more than 5.0%' }),
            L('cc', 'Appearance after 1 & 5 washes – Color change [LTD-37]', '', 'grade', { min: '4' }),
            L('pill', 'Appearance after 1 & 5 washes – Pilling [LTD-37]', '', 'grade', { min: '4' }),
            L('gen', 'Appearance after 1 & 5 washes – General [LTD-37]', '', 'eval')] }),
        use('CROCK_AATCC8'),
        use('WASH_AATCC61'),
        use('WATER_ISOE01', { req: { st: { min: '3-4' } } }),
        use('PERSP_ISOE04'),
      ],
    },
    ISO: {
      label: 'ISO (General)', buyer: 'ISO', testedBy: 'Laboratory Assistant',
      sections: [...physical({ weight: { set: { weight: { kind: 'data', req: {} } } } }), use('STRETCH_ISO', { params: [LOAD('kgf'), { key: 'at_ext', label: '@ % Extension', def: '40' }] }),
        // ISO defaults: shrinkage -5.0 % to +5.0 %; colour change & staining 4; rubbing dry 4, wet 3
        use('LAUNDER_ISO6330', { drop: ['gen', 'cc', 'pill'], req: { shrink: { min: -5, max: 5 } } }), ...iso(persp4)],
    },
    POLO: {
      label: 'Polo', buyer: 'Polo', testedBy: 'Laboratory Assistant',
      sections: [
        ...physical({ weight: { req: { weight: { tol: null } } } }),
        use('STRETCH_ASTM', { req: { rec: { min: null } } }),
        use('LAUNDER_ISO6330', { title: 'Home Laundering', params: [{ key: 'machine_wash', label: 'Machine wash', def: 'Warm' }, { key: 'tumble', label: 'Tumble dry', def: 'Low' }, { key: 'load', label: 'Load (lbs)' }],
          tests: [L('shrink1', 'Dimensional Stability – 1 wash, Shrinkage', '%', 'range', { min: -5, max: 5 }), L('shrink3', 'Dimensional Stability – 3 washes, Shrinkage', '%', 'range', { min: -5, max: 5 }),
            L('gen1', 'After 1 wash – General appearance', '', 'eval'), L('cc1', 'After 1 wash – Color change', '', 'grade', { min: '4' }), L('pill1', 'After 1 wash – Pilling', '', 'grade', { min: '4' }),
            L('gen3', 'After 3 washes – General appearance', '', 'eval'), L('cc3', 'After 3 washes – Color change', '', 'grade', { min: '4' }), L('pill3', 'After 3 washes – Pilling', '', 'grade', { min: '4' })] }),
        ...iso(),
      ],
    },
    GENERAL: { label: 'Other buyer (pick test methods)', buyer: '', testedBy: 'Laboratory Supervisor', sections: [] },
  };

  // every result line of every method, for "+ Add test" on a test sheet
  const LIBRARY = { tests: METHODS.filter(m => !m.stage).flatMap(m => m.tests.map(t => Object.assign(clone(t), { name: m.title + ' – ' + t.name, method: m.method }))) };

  // quick "+ Add test" choices ({n} = number the app asks for)
  const PRESETS = [
    { group: 'Stretch & recovery', items: [
      { label: 'Modulus at … % extension', ask: 'Modulus at what % extension?', row: { name: 'Modulus at {n}%', unit: 'lbs', kind: 'claim', req: claim(25) } },
      { label: 'Extension (ASTM / LTD ±5%)', row: { name: 'Extension', unit: '%', kind: 'claim', req: claim(5) } },
      { label: 'Extension (ISO ±10)', row: { name: 'Extension', unit: '%', kind: 'claim', req: claim(10, 'abs') } },
      { label: 'Recovery @ 30 secs', row: { name: 'Recovery @ 30 secs', unit: '%', kind: 'min', req: { min: 85 } } },
      { label: 'Recovery – 1 min', row: { name: 'Recovery – 1 min', unit: '%', kind: 'min', req: { min: 85 } } },
      { label: 'Recovery – 30 min', row: { name: 'Recovery – 30 min', unit: '%', kind: 'min', req: { min: 85 } } },
      { label: 'Recovery – Immediate', row: { name: 'Recovery – Immediate', unit: '%', kind: 'data', req: {} } },
      { label: 'Recovery after … (your time)', ask: 'Recovery after how long? (e.g. 5 min)', row: { name: 'Recovery – {n}', unit: '%', kind: 'min', req: { min: 85 } } },
    ] },
    { group: 'Appearance after care', items: [
      { label: 'General appearance', row: { name: 'Appearance – General appearance', unit: '', kind: 'eval', req: {} } },
      { label: 'Color change', row: { name: 'Appearance – Color change', unit: '', kind: 'grade', req: { min: '4' } } },
      { label: 'Self-staining', row: { name: 'Appearance – Self-staining', unit: '', kind: 'grade', req: { min: '4-5' } } },
      { label: 'Pilling', row: { name: 'Appearance – Pilling', unit: '', kind: 'grade', req: { min: '3-4' } } },
      { label: 'Any observed defect', row: { name: 'Appearance – Any observed defect', unit: '', kind: 'eval', req: {} } },
      { label: 'Edge curling / fraying', row: { name: 'Appearance – Edge curling / fraying', unit: '', kind: 'eval', req: {} } },
      { label: 'Print / logo legibility', row: { name: 'Appearance – Print / logo legibility', unit: '', kind: 'eval', req: {} } },
      { label: 'Other appearance item…', ask: 'Name of the appearance item?', row: { name: 'Appearance – {n}', unit: '', kind: 'eval', req: {} } },
    ] },
    { group: 'Shrinkage', items: [
      { label: 'Shrinkage after … washes', ask: 'After how many washes?', row: { name: 'Dimensional Stability – {n} washes, Shrinkage', unit: '%', kind: 'range', req: { min: -5, max: 5 } } },
      { label: 'Length shrinkage', row: { name: 'Shrinkage – Length', unit: '%', kind: 'range', req: { min: -5, max: 5 } } },
    ] },
  ];

  const STAGES = {
    sample_room: { code: 'SR', label: 'Sample Room', type: 'Sample', job: 'none', ref: 'optional', sreq: true },
    production: { code: 'PR', label: 'Production Request', type: 'Production', job: 'required', ref: 'required' },
    extra_duty_sample: { code: 'ES', label: 'Extra Duty – Sample', type: 'Sample', job: 'none', ref: 'required', extra: true },
    extra_duty_production: { code: 'EP', label: 'Extra Duty – Production', type: 'Production', job: 'required', ref: 'required', extra: true },
    tape_setting: { code: 'TS', label: 'Tape Setting', type: 'Production', job: 'required', ref: 'required', machine: true, tape: true },
  };
  const CATS = [PHY, ELO, DIM, CF, FIB, TAPE];
  // extra duty: these are always tested, and one stretch method is chosen
  const EXTRA = { mandatory: ['WEIGHT', 'HAND'], stretch: ['STRETCH_ASTM', 'STRETCH_ISO', 'STRETCH_LTD06'] };
  const GRADES = ['1', '1-2', '2', '2-3', '3', '3-4', '4', '4-5', '5'];

  // covered spandex / rubber references (demo start data; the live database is filled by schema.sql)
  const YARN_SEED = [{"code": "ECN000745", "description": "560d spandex", "fiber": "Polyester", "fiber_pct": 62.0, "elastane": "Spandex", "elastane_pct": 38.0, "fiber_desc": "75D Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN000186", "description": "", "fiber": "Polyester", "fiber_pct": 42.0, "elastane": "Rubber", "elastane_pct": 58.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": ""}, {"code": "ECN001306", "description": "", "fiber": "Polyester", "fiber_pct": 29.0, "elastane": "Rubber", "elastane_pct": 71.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": ""}, {"code": "ECN001535", "description": "Same as ECN00305", "fiber": "Polyester", "fiber_pct": 39.0, "elastane": "Rubber", "elastane_pct": 61.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": ""}, {"code": "ECN001547", "description": "", "fiber": "Polyester", "fiber_pct": 64.0, "elastane": "Rubber", "elastane_pct": 36.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": ""}, {"code": "ECN001580", "description": "", "fiber": "Polyester", "fiber_pct": 39.0, "elastane": "Rubber", "elastane_pct": 61.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": "Same code appears twice in the list – check which % is right"}, {"code": "ECN00305", "description": "840d spandex", "fiber": "Polyester", "fiber_pct": 69.0, "elastane": "Spandex", "elastane_pct": 31.0, "fiber_desc": "Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN001528", "description": "280D C.S", "fiber": "Nylon", "fiber_pct": 53.0, "elastane": "Spandex", "elastane_pct": 47.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN001661", "description": "560D C.S", "fiber": "Polyester", "fiber_pct": 62.0, "elastane": "Spandex", "elastane_pct": 38.0, "fiber_desc": "Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN000455", "description": "420D C.S", "fiber": "Polyester", "fiber_pct": 64.0, "elastane": "Spandex", "elastane_pct": 36.0, "fiber_desc": "75D Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN000861", "description": "840D C.S", "fiber": "Nylon", "fiber_pct": 42.0, "elastane": "Spandex", "elastane_pct": 58.0, "fiber_desc": "70*2 S/Nylon", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN001872", "description": "840D C.S", "fiber": "Polyester", "fiber_pct": 47.0, "elastane": "Spandex", "elastane_pct": 53.0, "fiber_desc": "75D Poly AI", "elastane_desc": "Spandex", "notes": ""}, {"code": "70/70 coverd spandex", "description": "", "fiber": "Nylon", "fiber_pct": 75.0, "elastane": "Spandex", "elastane_pct": 25.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": ""}, {"code": "840D c/spandex (ECN000536)", "description": "", "fiber": "Polyester", "fiber_pct": 58.0, "elastane": "Spandex", "elastane_pct": 42.0, "fiber_desc": "Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN0002157", "description": "", "fiber": "Polyester", "fiber_pct": 63.0, "elastane": "Spandex", "elastane_pct": 37.0, "fiber_desc": "150D Polyester", "elastane_desc": "840 spnadex", "notes": ""}, {"code": "ECN000536", "description": "", "fiber": "Polyester", "fiber_pct": 60.0, "elastane": "Spandex", "elastane_pct": 40.0, "fiber_desc": "150D Polyester AI", "elastane_desc": "840 spnadex", "notes": ""}, {"code": "ECN000701", "description": "", "fiber": "Nylon", "fiber_pct": 54.8, "elastane": "Spandex", "elastane_pct": 45.2, "fiber_desc": "Nylon AI", "elastane_desc": "560 Spandex", "notes": ""}, {"code": "ECN000304", "description": "", "fiber": "Polyester", "fiber_pct": 62.5, "elastane": "Rubber", "elastane_pct": 37.5, "fiber_desc": "polyester AI", "elastane_desc": "Rubber", "notes": ""}, {"code": "70/40 covered spandex", "description": "", "fiber": "Nylon", "fiber_pct": 68.0, "elastane": "Spandex", "elastane_pct": 32.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN002267", "description": "", "fiber": "Polyester", "fiber_pct": 42.0, "elastane": "Rubber", "elastane_pct": 58.0, "fiber_desc": "polyester AI", "elastane_desc": "Rubber", "notes": ""}, {"code": "ECN002280", "description": "", "fiber": "Singla AI", "fiber_pct": 49.4, "elastane": "Spandex", "elastane_pct": 50.6, "fiber_desc": "Singla AI", "elastane_desc": "Spandex", "notes": "Same code appears twice in the list – check which % is right"}, {"code": "ECN002315", "description": "", "fiber": "Polyester", "fiber_pct": 64.0, "elastane": "Spandex", "elastane_pct": 36.0, "fiber_desc": "Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN002403", "description": "", "fiber": "Nylon", "fiber_pct": 43.0, "elastane": "Spandex", "elastane_pct": 57.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN002280", "description": "", "fiber": "Nylon", "fiber_pct": 40.0, "elastane": "Spandex", "elastane_pct": 60.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": "Same code appears twice in the list – check which % is right"}, {"code": "ECN002271", "description": "", "fiber": "Nylon", "fiber_pct": 44.0, "elastane": "Spandex", "elastane_pct": 56.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN002409", "description": "", "fiber": "Nylon", "fiber_pct": 33.0, "elastane": "Rubber", "elastane_pct": 67.0, "fiber_desc": "Nylon", "elastane_desc": "Rubbar", "notes": ""}, {"code": "ECN002494", "description": "", "fiber": "Polyester", "fiber_pct": 64.0, "elastane": "Spandex", "elastane_pct": 36.0, "fiber_desc": "Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN002519", "description": "", "fiber": "Polyester", "fiber_pct": 53.17, "elastane": "Spandex", "elastane_pct": 46.83, "fiber_desc": "Polyester", "elastane_desc": "Spandex", "notes": ""}, {"code": "ECN002663", "description": "", "fiber": "Polyester", "fiber_pct": 36.0, "elastane": "Rubber", "elastane_pct": 64.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": ""}, {"code": "ECN001580", "description": "", "fiber": "Polyester", "fiber_pct": 40.0, "elastane": "Rubber", "elastane_pct": 60.0, "fiber_desc": "Polyester", "elastane_desc": "Rubber", "notes": "Same code appears twice in the list – check which % is right"}, {"code": "70/70 coverd spandex 24F", "description": "", "fiber": "Nylon", "fiber_pct": 78.0, "elastane": "Spandex", "elastane_pct": 22.0, "fiber_desc": "Nylon", "elastane_desc": "Spandex", "notes": ""}];
  const FIBERS = ['Nylon', 'Polyester', 'Spandex', 'Rubber', 'Cotton', 'Polypropylene', 'Viscose', 'Acrylic', 'Wool', 'Metallic', 'Other'];

  /* ---- Agreed joint allowance (used on specifications) ----
     rate: joints per 100 m (%), or per packed unit when per = 'roll'.  packs: packing methods the row covers ('*' = all). */
  const PACKINGS = ['Roll form', 'Festoon', 'Lay form', 'Bobbin'];
  const JOINTS = {
    defs: [
      ['Joint', 'Any splice, knot, stitched or welded connection in the continuous length of tape or elastic within a single packed unit.'],
      ['Festoon', 'Fabric folded in continuous loops into a carton or bag without a core.'],
      ['Lay form', 'Fabric laid flat in folds, banded or bagged.'],
      ['Bobbin', 'Fabric wound onto a small spool or bobbin core.'],
      ['Roll form', 'Fabric wound onto a core to a fixed standard roll length (default 50 m for knitted).'],
      ['Packed unit', 'One roll, bobbin, festoon carton or lay-form bundle as delivered to the buyer.'],
      ['Joint rate', 'Permitted joints expressed as a percentage basis per 100 m, i.e. 5% = 5 joints per 100 m.'],
    ],
    rules: [
      { sl: 1, group: 'A — KNITTED', item: 'Knitted Elastic', packs: ['Roll form'], packLabel: 'Roll form (50 m standard roll)', rate: 3, per: 'roll', rollLen: 50, remarks: 'Basis is the 50 m roll, not 100 m. Max 3 joints in any one roll.' },
      { sl: 2, group: 'A — KNITTED', item: 'Knitted Elastic', packs: ['Festoon'], rate: 3, remarks: 'Strictest category — festoon packing.' },
      { sl: 3, group: 'A — KNITTED', item: 'Recycle Knitted', packs: '*', rate: 5, remarks: 'Higher allowance due to recycled yarn characteristics.' },
      { sl: 4, group: 'B — WOVEN / LOOM', item: 'Woven Elastic (Loom)', packs: ['Roll form', 'Lay form'], packLabel: 'Roll form / Lay form', rate: 5, remarks: 'Standard loom allowance.' },
      { sl: 5, group: 'B — WOVEN / LOOM', item: 'Woven Elastic (Loom)', packs: ['Festoon'], rate: 5, remarks: 'Loom festoon.' },
      { sl: 6, group: 'B — WOVEN / LOOM', item: 'Woven Non-Elastic (Tape)', packs: ['Lay form'], rate: 4, remarks: '' },
      { sl: 7, group: 'B — WOVEN / LOOM', item: 'Woven Non-Elastic (Tape)', packs: ['Bobbin'], rate: 4, remarks: '' },
      { sl: 8, group: 'C — JACQUARD', item: 'Jacquard Elastic / Non-Elastic — Hulk Bulk', packs: '*', rate: 8, remarks: 'Highest allowance — heavy / bulky jacquard construction.' },
      { sl: 9, group: 'C — JACQUARD', item: 'Jacquard Elastic / Non-Elastic — Micro Fiber', packs: '*', rate: 6, remarks: '' },
      { sl: 10, group: 'C — JACQUARD', item: 'Jacquard Elastic / Non-Elastic — all other qualities', packs: '*', rate: 5, remarks: 'Default jacquard allowance.' },
      { sl: 11, group: 'D — DYED', item: 'Tape Dye Item / Dyed Yarn', packs: '*', rate: 5, remarks: 'Applies to yarn-dyed and tape-dyed items.' },
    ],
  };

  /* ---- Turn-around time (TAT) per test method, hours of testing (laboratory TAT table) ----
     overnight: runs overnight – counted as one whole day; started only when received before 16:00
     and when the next day is a working day.  Values marked * are not in the TAT table (estimates – edit in Test methods). */
  const TAT = {
    WEIGHT: { h: 0.25 }, WIDTH: { h: 0.25 }, HAND: { h: 0.25 }, PICKS: { h: 0.25 },          // * physical checks
    STRETCH_ASTM: { h: 2.5 }, STRETCH_ISO: { h: 2.5 }, STRETCH_LTD06: { h: 2.5 },             // Stretch & Recovery – any standard
    TAPE_ASTM: { h: 2.5 }, TAPE_ISO: { h: 2.5 },
    LAUNDER_ISO6330: { h: 2 }, LAUNDER_AATCC135: { h: 4 }, APPEAR_AATCC143: { h: 4 },          // Dimensional stability (* appearance = AATCC)
    CROCK_AATCC8: { h: 0.5 }, RUB_ISOX12: { h: 0.5 },                                          // Rubbing / crocking
    WASH_ISOC06: { h: 1.5 }, WASH_AATCC61: { h: 1.5 },                                         // Washing
    WATER_ISOE01: { h: 6 }, WATER_AATCC107: { h: 22, overnight: true },                        // Water
    PERSP_ISOE04: { h: 7 }, PERSP_AATCC15: { h: 10 },                                          // Perspiration
    PHENOLIC_ISOX18: { h: 22, overnight: true },                                               // Phenolic yellowing
    FIBER_AATCC20A: { h: 2 },                                                                  // * fiber analysis
  };
  // Laboratory hours: 07:00 – 19:00, closed on Friday; 1 hour for administration; long tests start next day after 16:00
  // minDays: Sample Room and Production requests are never due earlier than 1.5 working days (36 h, Friday not counted) after receiving
  const LAB_TIME = { open: 7, close: 19, closedDays: [5], buffer: 1, lateAfter: 16, minDays: 1.5, minStages: ['sample_room', 'production'] };
  METHODS.forEach(m => { const t = TAT[m.code]; if (t) { m.tat = t.h; m.overnight = !!t.overnight; } });

  window.LAB = { TAT, LAB_TIME, PACKINGS, JOINTS, YARN_SEED, FIBERS, METHODS, TEMPLATES, LIBRARY, PRESETS, STAGES, CATS, EXTRA, GRADES, STAIN };
})();
