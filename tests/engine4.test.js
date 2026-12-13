/* Remote Desktop, Windows Defender Firewall, local groups, sessions. */
require('../js/i18n.js'); require('../js/directory.js'); require('../js/vfs.js'); require('../js/terminal.js');
const d = Lab.dir; d.init(); let fails = 0;
const m = (n) => d.machineByName(n);
const sh = (name, mode, user) => { const mm = m(name); if (user !== undefined) mm.loggedOn = user; return new Lab.Shell(mm, [mode || 'ps']); };
const t = (s, line, re, label) => { const r = s.exec(line); const x = r.lines.map((l) => (typeof l === 'string' ? l : l.text)).join('\n'); if (!re.test(x)) { fails++; console.log('FAIL:', label || line, '\n' + x + '\n'); } return x; };
// PC-001: signed in as the domain administrator
m('PC-001').loggedOn = null; d.signIn(m('PC-001'), 'CORP\\Administrator', 'P@ssw0rd!2026');
const p1 = sh('PC-001', 'ps');
t(p1, 'whoami', /corp\\administrator/);
t(p1, 'Get-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections', /fDenyTSConnections\s+: 1/);
t(p1, 'Get-NetFirewallRule -DisplayGroup "Remote Desktop"', /Remote Desktop - User Mode \(TCP-In\)\s+False/);
t(p1, 'Test-NetConnection -ComputerName PC-001 -Port 3389', /TcpTestSucceeded\s+: False/);
// RDP via the registry only: still blocked by the firewall
t(p1, 'Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0', /^$/);
const p2 = sh('PC-002', 'ps'); // lbukuru is signed in on PC-002
t(p2, 'Test-NetConnection -ComputerName PC-001 -Port 3389 -InformationLevel Quiet', /False/);
let r = d.rdpConnect(m('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026'); if (r.why !== 'firewall') { fails++; console.log('FAIL expected firewall block', r); }
t(p1, 'Enable-NetFirewallRule -DisplayGroup "Remote Desktop"', /^$/);
t(p2, 'Test-NetConnection -ComputerName PC-001 -Port 3389 -InformationLevel Quiet', /True/);
r = d.rdpConnect(m('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026'); if (r.code !== 'denied') { fails++; console.log('FAIL expected denied (not in Remote Desktop Users)', r); }
t(p1, 'Add-LocalGroupMember -Group "Remote Desktop Users" -Member "CORP\\lbukuru"', /^$/);
t(p1, 'Get-LocalGroupMember -Group "Remote Desktop Users"', /CORP\\lbukuru/);
r = d.rdpConnect(m('PC-002'), 'PC-001', 'CORP\\lbukuru', 'wrong'); if (r.code !== 'badcreds') { fails++; console.log('FAIL badcreds', r); }
r = d.rdpConnect(m('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026'); if (r.code !== 'confirm') { fails++; console.log('FAIL expected confirm (administrator signed in)', r); }
r = d.rdpConnect(m('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026', { force: true }); if (!r.ok) { fails++; console.log('FAIL connect', r); }
const cm = sh('PC-001', 'cmd');
t(cm, 'query user', /lbukuru\s+rdp-tcp#2\s+2\s+Active/);
t(cm, 'tsdiscon 2', /^$/);
t(cm, 'query user', /lbukuru\s+2\s+Disc/);
t(cm, 'logoff 2', /^$/);
t(cm, 'query user', /^((?!lbukuru).)*$/s);
t(p1, 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4624} | Where-Object { $_.Message -like "*Logon Type:*10*" } | Select-Object -First 1 | Select-Object -ExpandProperty Message', /lbukuru[\s\S]*Source Network Address:\s+192\.168\.10\.102/);
t(p1, 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4779,4634} | Measure-Object', /Count\s+: [2-9]/);
// disable again and investigate
t(cm, 'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" /v fDenyTSConnections /t REG_DWORD /d 1 /f', /completed successfully/);
t(cm, 'reg query "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" /v fDenyTSConnections', /fDenyTSConnections\s+REG_DWORD\s+0x1/);
r = d.rdpConnect(m('PC-002'), 'PC-001', 'CORP\\lbukuru', 'Welcome@2026'); if (r.why !== 'rdp-off') { fails++; console.log('FAIL expected rdp-off', r); }
// netsh
t(cm, 'netsh advfirewall firewall show rule name="Remote Desktop - User Mode (TCP-In)"', /Enabled:\s+Yes/);
t(cm, 'netsh advfirewall firewall set rule group="remote desktop" new enable=no', /Updated 2 rule/);
t(cm, 'netsh advfirewall firewall add rule name="RDP custom" dir=in action=allow protocol=TCP localport=3389', /Ok\./);
t(cm, 'netsh advfirewall show allprofiles state', /Domain Profile Settings[\s\S]*State\s+ON/);
t(cm, 'net localgroup "Remote Desktop Users"', /CORP\\lbukuru/);
t(cm, 'net localgroup "Remote Desktop Users" CORP\\sniyongabo /add', /completed successfully/);
// a normal user is not an administrator of the PC
const pc3 = sh('PC-003', 'ps'); // phakizimana (domain admin) is signed in on PC-003
const pc4 = sh('PC-004', 'ps'); // aniyonkuru
t(pc4, 'Enable-NetFirewallRule -DisplayGroup "Remote Desktop"', /Access is denied/);
t(pc4, 'Add-LocalGroupMember -Group "Administrators" -Member "CORP\\aniyonkuru"', /Access is denied/);
t(pc3, 'Add-LocalGroupMember -Group "Administrators" -Member "CORP\\aniyonkuru"', /Access is denied|^$/);
// workgroup PC cannot resolve names but RDP by IP works with the local admin
const w = d.addMachine({ name: 'WG-01' }); w.loggedOn = 'labadmin';
t(sh('WG-01', 'ps'), 'Test-NetConnection -ComputerName PC-001', /Name resolution of PC-001 failed/);
d.setRdp(w, true, true, true);
r = d.rdpConnect(m('PC-002'), w.ip, '.\\labadmin', 'Local#Admin1'); if (!r.ok) { fails++; console.log('FAIL local admin RDP to workgroup PC by IP', r); }
// DC allows two admin sessions
d.setRdp(d.dcMachine(), true, true, true);
r = d.rdpConnect(m('PC-002'), 'DC01', 'CORP\\Administrator', 'P@ssw0rd!2026'); if (!r.ok) { fails++; console.log('FAIL RDP to DC', r); }
console.log(fails ? fails + ' FAILED' : 'engine4 ALL PASSED'); process.exit(fails ? 1 : 0);
