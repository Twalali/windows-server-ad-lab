/* RDP scenario matrix: domain and workgroup targets, administrators, standard users,
   account problems, firewall restrictions, name resolution, sessions and events. */
require('../js/i18n.js'); require('../js/directory.js'); require('../js/vfs.js'); require('../js/terminal.js');
const d = Lab.dir;
let fails = 0, total = 0;
const m = (n) => d.machineByName(n);
const PW = 'Welcome@2026', ADM = 'P@ssw0rd!2026';
function fresh() {
  d.reset();
  d.signOut(m('PC-005')); d.signOut(m('PC-006'));
}
function enable(t) { d.setRdp(m(t), true, true, true); }
function expect(name, got, want) {
  total++;
  const ok = typeof want === 'function' ? want(got) : (got === want);
  if (!ok) { fails++; console.log('FAIL:', name, '->', typeof got === 'object' ? JSON.stringify(got) : got); }
}
const code = (r) => (r.ok ? 'ok' : r.code + (r.why ? ':' + r.why : ''));
const go = (from, target, user, pwd, opts) => code(d.rdpConnect(m(from), target, user, pwd, Object.assign({ force: true }, opts)));

/* ---------- domain target ---------- */
fresh(); enable('PC-005');
expect('domain admin (Administrator) connects', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'ok');
fresh(); enable('PC-005');
expect('second domain admin (phakizimana) connects', go('PC-006', 'PC-005', 'CORP\\phakizimana', PW), 'ok');
expect('standard user not in Remote Desktop Users is denied', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'denied');
expect('denied is remembered for the exercises', !!(d.data.flags.rdpDenied || {})['PC-005'], true);
d.addLocalMember(m('PC-005'), 'Remote Desktop Users', 'CORP\\enkurunziza');
expect('standard user in Remote Desktop Users connects', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'ok');
expect('user principal name sign-in works', go('PC-006', 'PC-005', 'enkurunziza@corp.local', PW), 'ok');
fresh(); enable('PC-005');
d.addLocalMember(m('PC-005'), 'Remote Desktop Users', 'CORP\\IT-Staff');
expect('access through a domain group (IT-Staff) works', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'ok');
expect('a user outside that group is still denied', go('PC-006', 'PC-005', 'CORP\\cndikumana', PW), 'denied');
fresh(); enable('PC-005');
d.addLocalMember(m('PC-005'), 'Administrators', 'CORP\\cndikumana');
expect('a user added to local Administrators needs no Remote Desktop Users', go('PC-006', 'PC-005', 'CORP\\cndikumana', PW), 'ok');
fresh(); enable('PC-005');
expect('local administrator (.\\labadmin) connects', go('PC-006', 'PC-005', '.\\labadmin', 'Local#Admin1'), 'ok');
expect('local administrator with a wrong password fails', go('PC-006', 'PC-005', '.\\labadmin', 'nope'), 'badcreds');
expect('domain user with a wrong password fails', go('PC-006', 'PC-005', 'CORP\\enkurunziza', 'nope'), 'badcreds');
fresh(); enable('PC-005'); d.addLocalMember(m('PC-005'), 'Remote Desktop Users', 'CORP\\enkurunziza');
d.update(d.resolve('enkurunziza'), { locked: true });
expect('locked-out account', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'locked');
d.update(d.resolve('enkurunziza'), { locked: false, enabled: false });
expect('disabled account', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'disabled');
d.update(d.resolve('enkurunziza'), { enabled: true, accountExpires: new Date(Date.now() - 86400000).toISOString() });
expect('expired account', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'expired');
d.update(d.resolve('enkurunziza'), { accountExpires: null, mustChange: true });
expect('password must be changed', go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW), 'pwdexpired');
d.update(d.resolve('enkurunziza'), { mustChange: false });
for (let i = 0; i < 5; i++) go('PC-006', 'PC-005', 'CORP\\enkurunziza', 'bad' + i);
expect('five wrong passwords over RDP lock the account', d.resolve('enkurunziza').locked, true);
fresh(); enable('PC-005');
d.update(d.resolve('PC-005'), { enabled: false });
expect('broken trust: domain account cannot connect', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'trust');
expect('broken trust: local administrator still can', go('PC-006', 'PC-005', '.\\labadmin', 'Local#Admin1'), 'ok');
expect('connecting to yourself is refused', go('PC-005', 'PC-005', '.\\labadmin', 'Local#Admin1'), 'self');

/* ---------- RDP and firewall states ---------- */
fresh();
expect('RDP off, firewall closed', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:firewall');
d.setRdp(m('PC-005'), true, true, false);
expect('RDP on by registry only: still blocked by the firewall', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:firewall');
d.setRdp(m('PC-005'), false, true, true);
d.fwSetRule(m('PC-005'), 'Remote Desktop - User Mode (TCP-In)', true);
expect('firewall open but RDP off (connection refused)', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:rdp-off');
enable('PC-005');
d.fwAddRule(m('PC-005'), { name: 'Block RDP', proto: 'TCP', port: '3389', action: 'Block' });
expect('a Block rule beats an Allow rule', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:firewall');
d.fwRemoveRule(m('PC-005'), 'Block RDP');
expect('removing the Block rule restores access', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'ok');
d.fwSetProfile(m('PC-005'), 'Domain', false);
d.fwSetRule(m('PC-005'), 'Remote Desktop - User Mode (TCP-In)', false);
expect('firewall switched off for the active profile lets traffic through', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'ok');
d.fwSetProfile(m('PC-005'), 'Domain', true);
expect('firewall back on with the rule disabled blocks again', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:firewall');
d.fwAddRule(m('PC-005'), { name: 'RDP public only', proto: 'TCP', port: '3389', profile: 'Public' });
expect('rule limited to the Public profile does not help a domain PC', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:firewall');
d.fwAddRule(m('PC-005'), { name: 'RDP domain only', proto: 'TCP', port: '3380-3400', profile: 'Domain' });
expect('rule for the Domain profile with a port range works', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'ok');
d.fwRemoveRule(m('PC-005'), 'RDP domain only');
d.fwAddRule(m('PC-005'), { name: 'RDP list', proto: 'TCP', port: '80,3389,8080' });
expect('rule with a port list works', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'ok');
d.fwRemoveRule(m('PC-005'), 'RDP list');
d.fwAddRule(m('PC-005'), { name: 'RDP udp only', proto: 'UDP', port: '3389' });
expect('a UDP rule does not open TCP 3389', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:firewall');
d.setPower(m('PC-005'), false);
expect('target powered off', go('PC-006', 'PC-005', 'CORP\\Administrator', ADM), 'cantconnect:offline');
d.setPower(m('PC-005'), true);

/* ---------- names and addresses ---------- */
fresh(); enable('PC-005');
expect('connect by FQDN', go('PC-006', 'pc-005.corp.local', 'CORP\\Administrator', ADM), 'ok');
expect('connect by IP address', go('PC-006', '192.168.10.105', 'CORP\\Administrator', ADM), 'ok');
expect('unknown computer name', go('PC-006', 'PC-999', 'CORP\\Administrator', ADM), 'noname');
expect('unknown IP address times out', go('PC-006', '192.168.10.222', 'CORP\\Administrator', ADM), 'noname');

/* ---------- workgroup computers ---------- */
fresh();
const w1 = d.addMachine({ name: 'WG-01' }), w2 = d.addMachine({ name: 'WG-02' });
enable('WG-01');
expect('workgroup target is not in DNS: name fails from a domain PC', go('PC-006', 'WG-01', '.\\labadmin', 'Local#Admin1'), 'noname');
expect('workgroup target by IP with the local administrator', go('PC-006', w1.ip, '.\\labadmin', 'Local#Admin1'), 'ok');
expect('workgroup target cannot validate domain accounts', go('PC-006', w1.ip, 'CORP\\Administrator', ADM), 'badcreds');
expect('workgroup client cannot resolve names', go('WG-02', 'PC-005', '.\\labadmin', 'Local#Admin1'), 'noname');
fresh(); const w3 = d.addMachine({ name: 'WG-03' }), w4 = d.addMachine({ name: 'WG-04' }); enable('WG-03'); enable('PC-005');
expect('workgroup client to a domain PC by IP with a local administrator', go('WG-04', '192.168.10.105', '.\\labadmin', 'Local#Admin1'), 'ok');
expect('workgroup client with domain credentials to a domain PC', go('WG-04', '192.168.10.105', 'CORP\\Administrator', ADM), 'ok');
d.fwSetRule(m('WG-03'), 'Remote Desktop - User Mode (TCP-In)', true);
d.fwAddRule(m('WG-03'), { name: 'Domain only', proto: 'TCP', port: '3389', profile: 'Domain' });
d.fwSetRule(m('WG-03'), 'Remote Desktop - User Mode (TCP-In)', false);
expect('workgroup PC is on the Public profile: Domain-only rule is useless', go('PC-006', w3.ip, '.\\labadmin', 'Local#Admin1'), 'cantconnect:firewall');

/* ---------- domain controller ---------- */
fresh(); enable('DC01');
expect('admin RDP to the DC (1st session)', go('PC-006', 'DC01', 'CORP\\Administrator', ADM), 'ok');
expect('admin RDP to the DC (2nd session)', go('PC-005', 'DC01', 'CORP\\phakizimana', PW), 'ok');
expect('the same admin connecting again reuses his session', go('PC-007', 'DC01', 'CORP\\Administrator', ADM), 'ok');
expect('still only two sessions', d.cfg(m('DC01')).sessions.length, 2);
d.addMember(d.resolve('Domain Admins'), d.resolve('cndikumana'));
expect('a third different admin is refused (two sessions maximum)', go('PC-008', 'DC01', 'CORP\\cndikumana', PW), 'limit');
expect('standard user is denied on the DC', go('PC-007', 'DC01', 'CORP\\enkurunziza', PW), 'denied');
d.addLocalMember(m('DC01'), 'Remote Desktop Users', 'CORP\\enkurunziza');
d.logoffSession(m('DC01'), d.cfg(m('DC01')).sessions[0].id);
expect('standard user in the group connects to the DC', go('PC-007', 'DC01', 'CORP\\enkurunziza', PW), 'ok');

/* ---------- sessions ---------- */
fresh(); enable('PC-005'); d.signIn(m('PC-005'), 'CORP\\dirakoze', PW);
let r = d.rdpConnect(m('PC-006'), 'PC-005', 'CORP\\Administrator', ADM);
expect('a signed-in user must be disconnected first (confirm)', r.code + ':' + r.who, 'confirm:dirakoze');
r = d.rdpConnect(m('PC-006'), 'PC-005', 'CORP\\Administrator', ADM, { force: true });
expect('after confirming, the console session is disconnected', d.sessionsOf(m('PC-005')).map((s) => s.name + ':' + s.state).join(','), 'console:Disc,rdp-tcp#2:Active');
let thrown = '';
try { d.reconnectConsole(m('PC-005')); } catch (e) { thrown = e.code; }
expect('console cannot reconnect while the remote user is active', thrown, 'Invalid');
const sid = r.session.id;
d.disconnectSession(m('PC-005'), sid);
expect('disconnecting keeps the session', d.sessionsOf(m('PC-005')).find((s) => s.id === sid).state, 'Disc');
r = d.rdpConnect(m('PC-006'), 'PC-005', 'CORP\\Administrator', ADM, { force: true });
expect('reconnecting reuses the same session', r.session.id, sid);
d.logoffSession(m('PC-005'), sid);
expect('sign off removes the session', d.sessionsOf(m('PC-005')).some((s) => s.id === sid), false);
d.reconnectConsole(m('PC-005'));
expect('local user reconnects after the remote user leaves', d.sessionsOf(m('PC-005'))[0].state, 'Active');
d.signOut(m('PC-005'));
r = d.rdpConnect(m('PC-006'), 'PC-005', 'CORP\\Administrator', ADM);
expect('no confirmation when nobody is signed in locally', r.ok, true);
d.setPower(m('PC-005'), false); d.setPower(m('PC-005'), true);
expect('powering off clears remote sessions', d.cfg(m('PC-005')).sessions.length, 0);

/* ---------- events ---------- */
fresh(); enable('PC-005'); d.addLocalMember(m('PC-005'), 'Remote Desktop Users', 'CORP\\enkurunziza');
go('PC-006', 'PC-005', 'CORP\\enkurunziza', 'wrong');
let ev = d.eventsFor('PC-005').find((e) => e.id === 4625);
expect('failed RDP (NLA) is logon type 3 with source address', ev && ev.type + ':' + ev.srcIp + ':' + ev.caller, '3:192.168.10.106:PC-006');
expect('the DC records the failed credential check (4776)', d.eventsFor('DC01').some((e) => e.id === 4776 && e.caller === 'PC-006'), true);
d.setRdp(m('PC-005'), true, false, true);
go('PC-006', 'PC-005', 'CORP\\enkurunziza', 'wrong2');
ev = d.eventsFor('PC-005').find((e) => e.id === 4625);
expect('without NLA the failure is logon type 10', ev.type, 10);
go('PC-006', 'PC-005', 'CORP\\enkurunziza', PW);
ev = d.eventsFor('PC-005').find((e) => e.id === 4624);
expect('success is logon type 10 from the client address', ev.type + ':' + ev.srcIp + ':' + ev.target, '10:192.168.10.106:enkurunziza');
expect('the DC issues a ticket (4768)', d.eventsFor('DC01').some((e) => e.id === 4768 && e.target === 'enkurunziza' && e.caller === 'PC-006'), true);
go('PC-006', 'PC-005', 'CORP\\cndikumana', PW);
ev = d.eventsFor('PC-005').find((e) => e.id === 4625 && e.target === 'cndikumana');
expect('denied logon records "not granted the requested logon type"', ev && /not been granted the requested logon type/.test(ev.status.reason), true);
expect('event text shows the source network address', /Source Network Address:\s+192\.168\.10\.106/.test(d.eventMessage(ev)), true);

/* ---------- commands honour the same rules ---------- */
fresh(); enable('PC-005'); d.signIn(m('PC-005'), '.\\labadmin', 'Local#Admin1'); d.signIn(m('PC-006'), 'CORP\\enkurunziza', PW);
const out = (sh, line) => sh.exec(line).lines.map((l) => (typeof l === 'string' ? l : l.text)).join('\n');
const adminSh = new Lab.Shell(m('PC-005'), ['cmd']);
const userSh = new Lab.Shell(m('PC-006'), ['cmd']);
expect('standard user cannot query another PC', /Access is denied/.test(out(userSh, 'query user /server:PC-005')), true);
expect('administrator can query sessions', /console/.test(out(adminSh, 'query user')), true);
expect('standard user cannot enable firewall rules', /Access is denied/.test(out(new Lab.Shell(m('PC-006'), ['ps']), 'Enable-NetFirewallRule -DisplayGroup "Remote Desktop"')), true);
expect('mstsc from the command line asks the window to open', userSh.exec('mstsc /v:PC-005').app.arg, 'PC-005');

console.log(fails ? fails + ' of ' + total + ' FAILED' : 'rdp-matrix ALL ' + total + ' PASSED');
process.exit(fails ? 1 : 0);
