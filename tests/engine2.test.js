require('../js/i18n.js'); require('../js/directory.js'); require('../js/vfs.js'); require('../js/terminal.js');
const d = Lab.dir; d.init();
let fails = 0;
const mk = (name, mode, user) => { const m = d.machineByName(name); if (user !== undefined) m.loggedOn = user; return new Lab.Shell(m, [mode || 'ps']); };
const t = (sh, line, re, label) => {
  const r = sh.exec(line); const text = r.lines.map(l => typeof l === 'string' ? l : l.text).join('\n');
  if (!re.test(text)) { fails++; console.log('FAIL:', label || line, '\n' + text + '\n'); }
  return text;
};
const lab = d.addMachine({ name: 'LAB-09' }); lab.loggedOn = 'labadmin';
let sh = new Lab.Shell(lab, ['ps']);
t(sh, 'whoami', /lab-09\\labadmin/);
t(sh, 'Get-ADUser -Filter *', /not recognized/, 'AD cmdlets absent on client');
t(sh, 'Test-Connection DC01 -Count 1', /Testing connection|DC01|192/, 'no dns for workgroup');   // may fail: name unresolvable
t(sh, 'ping 192.168.10.10', /Reply from 192.168.10.10/);
t(sh, 'ping DC01', /could not find host/, 'workgroup PC cannot resolve names');
t(sh, '$pw = ConvertTo-SecureString "wrong" -AsPlainText -Force; $c = New-Object System.Management.Automation.PSCredential("CORP\\Administrator", $pw); Add-Computer -DomainName corp.local -Credential $c', /bad password|Logon failure/);
t(sh, '$pw = ConvertTo-SecureString "P@ssw0rd!2026" -AsPlainText -Force; $c = New-Object System.Management.Automation.PSCredential("CORP\\Administrator", $pw); Add-Computer -DomainName corp.local -Credential $c -OUPath "OU=Workstations,DC=corp,DC=local"', /restart the computer LAB-09/);
if (!lab.joined) { fails++; console.log('FAIL: not joined'); }
const ad = d.resolve('LAB-09'); if (!ad || ad.container !== 'OU=Workstations,DC=corp,DC=local') { fails++; console.log('FAIL: AD account not in OU'); }
t(sh, 'Restart-Computer', /^$/);
if (lab.loggedOn !== null) { fails++; console.log('FAIL: restart should sign out'); }
let r = d.signIn(lab, 'CORP\\mndayisaba', 'Welcome@2026'); if (!r.ok) { fails++; console.log('FAIL: domain sign-in after join'); }
sh = new Lab.Shell(lab, ['cmd']);
t(sh, 'whoami', /corp\\mndayisaba/);
t(sh, 'nltest /sc_query:corp.local', /NERR_Success/);
t(sh, 'net user /domain', /phakizimana/);
t(sh, 'Get-ADUser x', /not recognized/);                     // cmd mode: unknown cmd
t(sh, 'netdom remove LAB-09 /domain:corp.local /userd:CORP\\mndayisaba /passwordd:Welcome@2026', /Access is denied|completed/, 'non-admin netdom remove');
// trust relationship repair flow
const pc = d.machineByName('PC-030'); pc.loggedOn = null;
d.update(d.resolve('PC-030'), { enabled: false });
r = d.signIn(pc, 'CORP\\mndayisaba', 'Welcome@2026'); if (r.code !== 'trust') { fails++; console.log('FAIL: trust should be broken'); }
r = d.signIn(pc, '.\\labadmin', 'Local#Admin1'); if (!r.ok) { fails++; console.log('FAIL: local admin sign-in'); }
sh = new Lab.Shell(pc, ['ps']);
t(sh, 'nltest /sc_verify:corp.local', /ERROR_NO_TRUST_LSA_SECRET/);
t(sh, 'Test-ComputerSecureChannel', /False/);
t(sh, '$c = New-Object System.Management.Automation.PSCredential("CORP\\Administrator", (ConvertTo-SecureString "P@ssw0rd!2026" -AsPlainText -Force)); Test-ComputerSecureChannel -Repair -Credential $c', /True/);
r = d.signIn(pc, 'CORP\\mndayisaba', 'Welcome@2026'); if (!r.ok) { fails++; console.log('FAIL: sign-in after repair'); }
// lockout from the GUI-level API and the resulting event, then find it with PowerShell on the DC
const pc2 = d.machineByName('PC-031'); pc2.loggedOn = null;
for (let i = 0; i < 5; i++) d.signIn(pc2, 'CORP\\sniyongabo', 'nope');
const dcsh = new Lab.Shell(d.dcMachine(), ['ps']);
t(dcsh, 'Search-ADAccount -LockedOut | Select-Object -ExpandProperty SamAccountName', /sniyongabo/);
t(dcsh, 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4740} | Where-Object { $_.Message -like "*sniyongabo*" } | Select-Object -ExpandProperty Message', /PC-031/);
t(dcsh, 'Unlock-ADAccount sniyongabo', /^$/);
t(dcsh, 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4767}', /4767/);
// non-admin cannot read the security log on a client
const sh9 = mk('PC-031', 'ps', 'sniyongabo'); t(sh9, 'Get-WinEvent -LogName Security', /unauthorized/);
// cmd net accounts + redirection + files
const cm = new Lab.Shell(d.dcMachine(), ['cmd']);
t(cm, 'net accounts', /Lockout threshold:\s+5/);
t(cm, 'net accounts /lockoutthreshold:3 /domain', /completed successfully/);
t(cm, 'net accounts', /Lockout threshold:\s+3/);
t(cm, 'echo hello world > greet.txt', /^$/);
t(cm, 'type greet.txt', /hello world/);
t(cm, 'copy greet.txt copy.txt', /1 file/);
t(cm, 'del greet.txt', /^$/);
t(cm, 'type greet.txt', /cannot find/);
t(cm, 'dir C:\\Lab', /new-users.csv/);
console.log(fails ? fails + ' FAILED' : 'engine2 ALL PASSED');
process.exit(fails ? 1 : 0);
