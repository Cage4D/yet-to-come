const shift = Date.parse(process.env.FAKE_NOW.replace(' ', 'T') + 'Z') - Date.now(), Real = Date;
globalThis.Date = class extends Real {
  constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
  static now() { return Real.now() + shift; }
};
