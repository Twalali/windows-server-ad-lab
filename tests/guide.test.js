/* Runs the code of every step shown in the Lab Guide, then every check. */
require('../js/i18n.js'); require('../js/directory.js'); require('../js/vfs.js'); require('../js/terminal.js'); require('../js/guide.js');
const d = Lab.dir; d.init(); let fails = 0;
const shells = {};
const shellFor = (name, mode) => {
  const k = name + mode;
  if (!shells[k]) {
    let m = d.machineByName(name);
    if (!m) m = d.addMachine({ name });
    if (!m.isDC && !m.loggedOn) { m.loggedOn = 'labadmin'; }
    shells[k] = new Lab.Shell(m, [mode]);
  }
  return shells[k];
};
const out = (r) => r.lines.map((l) => (typeof l === 'string' ? l : l.text)).join('\n');
const guiOnly = {
  ex4: () => {},
  ex10: () => { const pc = d.machineByName('PC-024'); pc.loggedOn = null; for (let i = 0; i < 3; i++) d.signIn(pc, 'CORP\\ebigirimana', 'x'); },
  ex12: () => { const m = d.machineByName('PC-030'); m.loggedOn = null; d.signIn(m, 'CORP\\mndayisaba', 'Welcome@2026'); d.signIn(m, '.\\labadmin', 'Local#Admin1'); },
  ex11: () => { d.signIn(d.machineByName('NEW-PC1'), 'CORP\\mndayisaba', 'Welcome@2026'); },
  ex17: () => { const r = d.rdpConnect(d.machineByName('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026', { force: true }); if (!r.ok) throw new Error('ex17 rdp ' + r.message); },
  ex21: () => { const r = d.rdpConnect(d.machineByName('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026', { force: true }); const id = r.session.id; d.disconnectSession(d.machineByName('PC-001'), id); d.logoffSession(d.machineByName('PC-001'), id); },
  ex13: () => { d.setPassword(d.resolve('cndikumana'), 'Zebra#Pass77x', {}); },
};
const pre = {
  ex20: () => { for (let i = 0; i < 3; i++) d.rdpConnect(d.machineByName('PC-032'), 'PC-001', 'CORP\\lbukuru', 'wrong' + i); },
  ex15: () => { const m = d.machineByName('PC-001'); m.loggedOn = null; d.signIn(m, 'CORP\\Administrator', 'P@ssw0rd!2026'); },
};
Lab.guide.exercises.forEach((ex) => {
  if (pre[ex.id]) pre[ex.id]();
  ex.steps.forEach((st, i) => {
    if (!st.code) return;
    const sh = shellFor(st.on, /^(nltest|net |dsquery)/i.test(st.code) ? 'cmd' : 'ps');
    if (ex.id === 'ex14') {
      for (let n = 1; n <= 11; n++) { const sh2 = shellFor('QUOTA-' + String(n).padStart(2, '0'), 'ps'); sh2.exec(st.code); }
      return;
    }
    const r = sh.exec(st.code);
    const text = out(r);
    if (/^\s*\S+ : /.test(text) && /CategoryInfo/.test(text) && !(ex.id === 'ex12' && /Test-ComputerSecureChannel/.test(st.code) && false)) { fails++; console.log('STEP ERROR', ex.id, 'step', i + 1, '\n' + text); }
  });
  if (guiOnly[ex.id]) guiOnly[ex.id]();
  const answers = (ex.quiz || []).map((q) => q.answer);
  const res = ex.check(d, answers);
  if (!res.ok) { fails++; console.log('CHECK FAILED', ex.id, res.msg); }
});
// a wrong quiz answer must fail
const ex13 = Lab.guide.exercises.find((e) => e.id === 'ex13');
if (ex13.check(d, ['4723', '4724']).ok) { fails++; console.log('wrong quiz answer accepted'); }
// checks must fail on a fresh lab
d.reset();
const failing = Lab.guide.exercises.filter((e) => e.check(d, (e.quiz || []).map(() => '')).ok).map((e) => e.id);
if (failing.length) { fails++; console.log('These checks pass on a fresh lab (they should not):', failing.join(', ')); }
console.log(fails ? fails + ' FAILED' : 'guide ALL PASSED'); process.exit(fails ? 1 : 0);
