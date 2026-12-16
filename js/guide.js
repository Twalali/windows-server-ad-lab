/* Lab Guide content: exercises, hints, step-by-step solutions and automatic checks.
   Each step: { t: text, ui?: where to click, code?: one-line command, on?: machine to run it on }.
   A step with "on" other than DC01 must be run in a terminal on that PC (sign in first). */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const lc = (s) => String(s == null ? '' : s).toLowerCase();
  const bad = (msg) => ({ ok: false, msg });
  const good = (msg) => ({ ok: true, msg });
  const WS = 'OU=Workstations,DC=corp,DC=local';
  const ADMIN = 'CORP\\Administrator';

  function walk(node, path, out) {
    Object.keys(node.c || {}).forEach((k) => {
      const n = node.c[k];
      if (n.t === 'd') walk(n, path.concat(k), out);
      else out.push({ path: path.concat(k), text: n.text });
    });
    return out;
  }

  const EXERCISES = [
    {
      id: 'ex1', level: 'Beginner', topic: 'Users and OUs', title: 'Create an OU and a user',
      goal: 'Create the organizational unit Interns. Inside it, create the user Jean Test with a strong password, and make the account enabled.',
      hints: ['An OU is created in the domain root: DC=corp,DC=local.', 'In Active Directory Users and Computers, right-click the domain or use New OU. A new user needs a password before it can be enabled.', 'In PowerShell you need New-ADOrganizationalUnit, then New-ADUser with -AccountPassword and -Enabled $true.'],
      steps: [
        { t: 'Create the OU.', ui: 'Active Directory Users and Computers > select corp.local > New OU > name Interns', code: 'New-ADOrganizationalUnit -Name Interns -Path "DC=corp,DC=local"', on: 'DC01' },
        { t: 'Create the user inside the OU. The password must not contain the name (Jean, Test).', ui: 'Select Interns > New user > First name Jean, Last name Test, logon name jtest, a strong password', code: 'New-ADUser -Name "Jean Test" -GivenName Jean -Surname Test -SamAccountName jtest -Path "OU=Interns,DC=corp,DC=local" -AccountPassword (ConvertTo-SecureString "Str0ng!Pass#9" -AsPlainText -Force) -Enabled $true', on: 'DC01' },
        { t: 'Check the result.', code: 'Get-ADUser jtest -Properties Enabled | Select-Object Name,Enabled', on: 'DC01' },
      ],
      explain: 'A new account is created disabled unless it has a valid password and you set -Enabled $true. The domain password policy (length, complexity, no part of the name) applies to every new password.',
      check: (d) => {
        const ou = d.data.ous.find((o) => lc(o.dn) === 'ou=interns,dc=corp,dc=local');
        if (!ou) return bad('The OU Interns does not exist yet, directly under corp.local.');
        const u = d.data.users.find((x) => lc(x.container) === lc(ou.dn) && lc(x.given) === 'jean' && lc(x.surname) === 'test');
        if (!u) return bad('The OU exists. Now create the user Jean Test inside it.');
        if (!u.enabled) return bad('Jean Test exists but the account is disabled. Give it a valid password and enable it.');
        return good('The OU Interns exists and Jean Test is an enabled user inside it.');
      },
    },
    {
      id: 'ex2', level: 'Beginner', topic: 'Groups', title: 'Create a group and add a member',
      goal: 'Create the global security group Interns-Team (in the Interns OU) and make Jean Test a member.',
      hints: ['Scope Global and type Security are the usual choice for a team group.', 'In the GUI, open the group > Members > Add.', 'PowerShell: New-ADGroup, then Add-ADGroupMember.'],
      steps: [
        { t: 'Create the group.', ui: 'Select the Interns OU > New group > name Interns-Team, scope Global, type Security', code: 'New-ADGroup -Name Interns-Team -GroupScope Global -Path "OU=Interns,DC=corp,DC=local"', on: 'DC01' },
        { t: 'Add Jean as a member.', ui: 'Double-click the group > Members > Add... > jtest', code: 'Add-ADGroupMember Interns-Team jtest', on: 'DC01' },
        { t: 'List the members.', code: 'Get-ADGroupMember Interns-Team | Select-Object -ExpandProperty SamAccountName', on: 'DC01' },
      ],
      explain: 'Groups hold permissions, users hold identity. Put users in groups and give permissions to the groups, never to single users.',
      check: (d) => {
        const g = d.data.groups.find((x) => lc(x.name) === 'interns-team');
        if (!g) return bad('The group Interns-Team does not exist yet.');
        if (g.scope !== 'Global' || g.category !== 'Security') return bad('The group exists but it must be a Global Security group.');
        const u = d.data.users.find((x) => lc(x.given) === 'jean' && lc(x.surname) === 'test');
        if (!u) return bad('Create the user Jean Test first (exercise 1).');
        if (!g.members.includes(u.id)) return bad('The group exists. Now add Jean Test as a member.');
        return good('Interns-Team is a Global Security group and Jean Test is a member.');
      },
    },
    {
      id: 'ex3', level: 'Beginner', topic: 'Computers and OUs', title: 'Move ten PCs to the Workstations OU',
      goal: 'Move PC-006 to PC-015 (ten PCs) from the Computers container into the Workstations OU.',
      hints: ['Computers are in the Computers container. You can select several rows with Shift+click.', 'In the GUI use Move... on the selection.', 'PowerShell: find them with Get-ADComputer, filter the names with Where-Object and -match, then pipe to Move-ADObject.'],
      steps: [
        { t: 'GUI way: open the Computers container, click PC-006, Shift+click PC-015, then Move.', ui: 'Active Directory Users and Computers > Computers > select PC-006 to PC-015 > Move... > Workstations' },
        { t: 'PowerShell way: one pipeline moves all ten.', code: 'Get-ADComputer -Filter * | Where-Object { $_.Name -match "^PC-0(0[6-9]|1[0-5])$" } | Move-ADObject -TargetPath "OU=Workstations,DC=corp,DC=local"', on: 'DC01' },
        { t: 'Count what is now in the OU.', code: 'Get-ADComputer -Filter * -SearchBase "OU=Workstations,DC=corp,DC=local" | Measure-Object', on: 'DC01' },
      ],
      explain: 'Computers are linked to Group Policy by OU, so moving them into the right OU is how you give them the right settings. -match uses a regular expression: ^ start, $ end, (a|b) either.',
      check: (d) => {
        const miss = [];
        for (let n = 6; n <= 15; n++) {
          const c = d.resolve('PC-' + String(n).padStart(3, '0'), ['computer']);
          if (!c || lc(c.container) !== lc(WS)) miss.push('PC-' + String(n).padStart(3, '0'));
        }
        return miss.length ? bad('Still outside Workstations: ' + miss.join(', ') + '.') : good('PC-006 to PC-015 are all in the Workstations OU.');
      },
    },
    {
      id: 'ex4', level: 'Intermediate', topic: 'Lockouts and events', title: 'Find who locked Yvette out, then unlock her',
      goal: 'Yvette Kamikazi is locked out. Find out which PC caused the lockout, then unlock her account.',
      quiz: [{ label: 'Which PC caused the lockout?', answer: 'PC-021' }],
      hints: ['Lockouts are recorded on the domain controller as event 4740.', 'In Event Viewer choose DC01, type 4740 in the Event ID box and read the event details.', 'Look for "Caller Computer Name".'],
      steps: [
        { t: 'Find locked accounts.', code: 'Search-ADAccount -LockedOut | Select-Object Name,SamAccountName', on: 'DC01' },
        { t: 'Read the lockout event. The caller is the PC that sent the bad passwords.', ui: 'Event Viewer > computer DC01 > Event ID 4740 > click the event', code: 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4740} | Where-Object { $_.Message -like "*ykamikazi*" } | Select-Object -ExpandProperty Message', on: 'DC01' },
        { t: 'The caller is PC-021. Unlock the account.', ui: 'Active Directory Users and Computers > Sales > Yvette Kamikazi > Properties > Account > clear "Account is locked out"', code: 'Unlock-ADAccount ykamikazi', on: 'DC01' },
      ],
      explain: 'Five wrong passwords were sent from PC-021, often an old saved password, a mapped drive or a scheduled task still using the previous password. Unlocking without fixing PC-021 means she gets locked out again.',
      check: (d, ans) => {
        const u = d.resolve('ykamikazi', ['user']);
        if (u && d.refreshLock(u)) return bad('Yvette is still locked out. Unlock her account.');
        if (lc((ans && ans[0]) || '').replace(/\s/g, '') !== 'pc-021') return bad('She is unlocked. Now type the PC that caused the lockout in the answer box (see event 4740).');
        return good('Correct: the lockout came from PC-021, and Yvette is unlocked.');
      },
    },
    {
      id: 'ex5', level: 'Intermediate', topic: 'Passwords', title: 'Grace cannot sign in',
      goal: 'Grace Niyonzima cannot sign in. Find out why and fix it so she can.',
      hints: ['Check four things: Enabled, LockedOut, PasswordExpired, AccountExpirationDate.', 'Ask PowerShell for those properties with -Properties.', 'Two fixes work: she changes the password at the sign-in screen, or an administrator resets it.'],
      steps: [
        { t: 'Diagnose with the four properties.', code: 'Get-ADUser gniyonzima -Properties PasswordExpired,PasswordLastSet,Enabled,LockedOut | Select-Object Name,PasswordExpired,PasswordLastSet,Enabled,LockedOut', on: 'DC01' },
        { t: 'Her password is older than the 42 day maximum. Reset it.', ui: 'Active Directory Users and Computers > Finance > Grace Niyonzima > right-click > Reset password...', code: 'Set-ADAccountPassword gniyonzima -Reset -NewPassword (ConvertTo-SecureString "Rainy#Day2026" -AsPlainText -Force)', on: 'DC01' },
        { t: 'Make her choose her own password at the next sign-in.', code: 'Set-ADUser gniyonzima -ChangePasswordAtLogon $true', on: 'DC01' },
      ],
      explain: 'The password policy sets a maximum age (42 days here). After that the user must change the password. Compare the other cases: a disabled account, a locked account and an expired account give different messages at sign-in.',
      check: (d) => {
        const u = d.resolve('gniyonzima', ['user']);
        if (!u.enabled) return bad('Her account is disabled.');
        if (d.refreshLock(u)) return bad('Her account is locked out.');
        if (u.password === 'Welcome@2026') return bad('Her password is still the old expired one. Reset it or sign in as Grace and change it.');
        return good('Grace has a new password and can sign in.');
      },
    },
    {
      id: 'ex6', level: 'Intermediate', topic: 'Account expiry', title: 'Why does Jeanne see "account has expired"?',
      goal: 'Jeanne Ndihokubwayo gets "Your account has expired". Find the cause, then extend her contract by removing the expiry date.',
      hints: ['An expired account is different from an expired password.', 'Look at AccountExpirationDate, or use Search-ADAccount.', 'Clear-ADAccountExpiration removes the date, Set-ADUser sets a new one.'],
      steps: [
        { t: 'List accounts that have expired.', code: 'Search-ADAccount -AccountExpired | Select-Object Name,SamAccountName', on: 'DC01' },
        { t: 'See her expiry date.', code: 'Get-ADUser jndihokubwayo -Properties AccountExpirationDate | Select-Object Name,AccountExpirationDate', on: 'DC01' },
        { t: 'Remove the date (or set a new one instead).', ui: 'Properties > Account > Account expires', code: 'Clear-ADAccountExpiration jndihokubwayo', on: 'DC01' },
      ],
      explain: 'Temporary staff and contractors should get an account expiry date. It disables sign-in on that date without deleting anything. A new date is set with Set-ADUser -AccountExpirationDate "2027-12-31".',
      check: (d) => {
        const u = d.resolve('jndihokubwayo', ['user']);
        return d.accountExpired(u) ? bad('Her account is still expired. Clear or move the expiry date.') : good('Her account no longer has a past expiry date.');
      },
    },
    {
      id: 'ex7', level: 'Intermediate', topic: 'CSV and automation', title: 'Create five users from a CSV file',
      goal: 'Create the five new employees listed in C:\\Lab\\new-users.csv with a single PowerShell command.',
      hints: ['Look at the file first with Get-Content.', 'Import-Csv turns each row into an object with the column names as properties.', 'Pipe the rows into ForEach-Object and call New-ADUser using $_.ColumnName.'],
      steps: [
        { t: 'Read the file to learn the columns.', code: 'Get-Content C:\\Lab\\new-users.csv', on: 'DC01' },
        { t: 'One pipeline creates all five users, each in the OU named in the file.', code: 'Import-Csv C:\\Lab\\new-users.csv | ForEach-Object { New-ADUser -Name "$($_.GivenName) $($_.Surname)" -GivenName $_.GivenName -Surname $_.Surname -SamAccountName $_.SamAccountName -Path $_.OU -Department $_.Department -Title $_.Title -AccountPassword (ConvertTo-SecureString $_.Password -AsPlainText -Force) -Enabled $true }', on: 'DC01' },
        { t: 'Check one of them.', code: 'Get-ADUser amukiza -Properties Title,Department | Select-Object Name,Title,Department', on: 'DC01' },
      ],
      explain: 'This is how administrators onboard many people at once. $_ is the current row, and $($_.Name) inside quotes builds text from it. Always test with one row before running a big file.',
      check: (d) => {
        const want = ['amukiza', 'bhatungimana', 'cnzeyimana', 'dniragira', 'ebizimana'];
        const miss = [];
        want.forEach((s) => {
          const u = d.resolve(s, ['user']);
          if (!u || !u.enabled || !u.department || !u.title || lc(u.container) !== lc('OU=' + u.department + ',DC=corp,DC=local')) miss.push(s);
        });
        return miss.length ? bad('Missing or incomplete: ' + miss.join(', ') + '.') : good('All five users exist, are enabled, and sit in their department OU.');
      },
    },
    {
      id: 'ex8', level: 'Intermediate', topic: 'Reports', title: 'Export the Sales team to a CSV file',
      goal: 'Create a CSV report of every Sales user with Name, SamAccountName, Department and Title, then download it.',
      hints: ['Get-ADUser only returns some properties by default. Ask for Department and Title with -Properties.', 'Select-Object picks the columns, Export-Csv writes the file.', 'Use the Download file button above the terminal.'],
      steps: [
        { t: 'Build and export the report.', code: 'Get-ADUser -Filter "Department -eq \'Sales\'" -Properties Department,Title | Select-Object Name,SamAccountName,Department,Title | Export-Csv C:\\Users\\Administrator\\sales.csv -NoTypeInformation', on: 'DC01' },
        { t: 'Look at the file.', code: 'Get-Content C:\\Users\\Administrator\\sales.csv', on: 'DC01' },
        { t: 'Click Download file... above the terminal and type sales.csv.', ui: 'Terminal > Download file... > sales.csv' },
      ],
      explain: 'Without -Properties, Department is empty: the AD cmdlets only load a default set. Without -NoTypeInformation older PowerShell adds a #TYPE line at the top of the file.',
      check: (d) => {
        const files = walk(Lab.vfs.root(d.dcMachine()), [], []).filter((f) => /\.csv$/i.test(f.path[f.path.length - 1]) && /pndayizeye/i.test(f.text));
        if (!files.length) return bad('No CSV file with the Sales users was found on DC01 yet.');
        const f = files[0];
        if (!/Department/i.test(f.text.split(/\r?\n/).slice(0, 2).join('\n'))) return bad('The file exists but has no Department column. Use -Properties Department,Title.');
        return good('Found ' + f.path.join('\\') + ' with the Sales users.');
      },
    },
    {
      id: 'ex9', level: 'Intermediate', topic: 'Recycle Bin', title: 'Enable the Recycle Bin and restore a user',
      goal: 'Enable the Active Directory Recycle Bin, delete Samuel Niyongabo, then restore him with his group memberships.',
      hints: ['The Recycle Bin is off by default and cannot be turned off once enabled. Objects deleted before it is on cannot be restored.', 'Start menu > Deleted Objects has an Enable button. In PowerShell use Enable-ADOptionalFeature.', 'Restore-ADObject brings an object back, and Get-ADObject -IncludeDeletedObjects finds it.'],
      steps: [
        { t: 'Enable the feature. This is permanent.', ui: 'Start > Deleted Objects > Enable Recycle Bin...', code: 'Enable-ADOptionalFeature "Recycle Bin Feature" -Scope ForestOrConfigurationSet -Target corp.local -Confirm:$false', on: 'DC01' },
        { t: 'Delete the user.', ui: 'Active Directory Users and Computers > IT > Samuel Niyongabo > Delete', code: 'Remove-ADUser sniyongabo -Confirm:$false', on: 'DC01' },
        { t: 'Find him in the deleted objects and restore him.', ui: 'Deleted Objects > select Samuel > Restore', code: 'Get-ADObject -Filter "isDeleted -eq $true -and Name -like \'Samuel*\'" -IncludeDeletedObjects | Restore-ADObject', on: 'DC01' },
        { t: 'His groups came back too.', code: 'Get-ADPrincipalGroupMembership sniyongabo | Select-Object -ExpandProperty Name', on: 'DC01' },
      ],
      explain: 'With the Recycle Bin on, a deleted object keeps its attributes and group links, so a restore is complete. Without it, you would have to recreate the account with a new identity and re-grant everything.',
      check: (d) => {
        if (!d.data.features.recycleBin) return bad('The Recycle Bin is not enabled yet.');
        if (!d.data.events.some((e) => e.id === 5138)) return bad('The Recycle Bin is on. Now delete a user and restore it from Deleted Objects.');
        return good('The Recycle Bin is enabled and an object was restored.');
      },
    },
    {
      id: 'ex10', level: 'Advanced', topic: 'Policy', title: 'Tighten the password and lockout policy',
      goal: 'Set the minimum password length to 10 and the lockout threshold to 3 attempts. Prove it by locking an account with three wrong passwords.',
      hints: ['The settings are in Default Domain Policy, or in the PowerShell cmdlet Set-ADDefaultDomainPasswordPolicy.', 'net accounts also shows the policy.', 'Then sign in to a PC with a wrong password three times.'],
      steps: [
        { t: 'Change the policy.', ui: 'Start > Default Domain Policy > Minimum password length 10, Account lockout threshold 3 > Apply', code: 'Set-ADDefaultDomainPasswordPolicy -Identity corp.local -MinPasswordLength 10 -LockoutThreshold 3', on: 'DC01' },
        { t: 'Read it back.', code: 'Get-ADDefaultDomainPasswordPolicy', on: 'DC01' },
        { t: 'Test: in Lab Network sign in to any PC as a user with a wrong password three times. The third attempt locks the account.', ui: 'Lab Network > PC > Sign in... > CORP\\ebigirimana with a wrong password, three times' },
        { t: 'Find the lockout and unlock the user.', code: 'Search-ADAccount -LockedOut | Select-Object Name,SamAccountName', on: 'DC01' },
      ],
      explain: 'A low threshold stops password guessing but makes accidental lockouts more common. Many organizations choose 5 to 10 attempts and a 15 to 30 minute lockout duration.',
      check: (d) => {
        const P = d.policy;
        if (P.minLength !== 10) return bad('The minimum password length is ' + P.minLength + '. It must be 10.');
        if (P.lockoutThreshold !== 3) return bad('The lockout threshold is ' + P.lockoutThreshold + '. It must be 3.');
        return good('The policy is set to 10 characters and 3 attempts.');
      },
    },
    {
      id: 'ex11', level: 'Advanced', topic: 'Domain join', title: 'Add a PC and join it to the domain',
      goal: 'Create a new PC in Lab Builder, join it to the domain into the Workstations OU, then sign in on it as a domain user.',
      hints: ['A new PC starts in a workgroup. Its local administrator is labadmin with password Local#Admin1.', 'Joining needs an account that may add computers: CORP\\Administrator.', 'After the join you must restart (sign out) before domain users can sign in.'],
      steps: [
        { t: 'Add the PC and sign in on it.', ui: 'Lab Builder > Add PC... > name NEW-PC1. Then Lab Network > NEW-PC1 > Sign in... > labadmin / Local#Admin1' },
        { t: 'Join the domain with the GUI.', ui: 'PC session > System properties... > Change... > Domain corp.local, OU path OU=Workstations,DC=corp,DC=local > OK > CORP\\Administrator / P@ssw0rd!2026 > Restart now' },
        { t: 'Or join with PowerShell on the PC (PowerShell button in the PC session).', code: '$pw = ConvertTo-SecureString "P@ssw0rd!2026" -AsPlainText -Force; $cred = New-Object System.Management.Automation.PSCredential("CORP\\Administrator", $pw); Add-Computer -DomainName corp.local -Credential $cred -OUPath "OU=Workstations,DC=corp,DC=local" -Restart', on: 'NEW-PC1' },
        { t: 'Sign in again as CORP\\mndayisaba with password Welcome@2026, then confirm on the DC.', code: 'Get-ADComputer NEW-PC1 | Select-Object -ExpandProperty DistinguishedName', on: 'DC01' },
      ],
      explain: 'Joining creates a computer account and a secret shared with the domain. That is why a PC can later lose its trust relationship (exercise 12).',
      check: (d) => {
        const seeded = /^PC-0(0[1-9]|[12]\d|3[0-5])$/;
        const ms = d.data.machines.filter((m) => !m.isDC && !seeded.test(m.name));
        if (!ms.length) return bad('Add a new PC in Lab Builder first.');
        const m = ms.find((x) => x.joined && d.adOf(x) && lc(d.adOf(x).container) === lc(WS));
        if (!m) return bad('The PC exists. Join it to the domain and put it in the Workstations OU.');
        const ok = d.data.events.some((e) => e.id === 4624 && lc(e.computer) === lc(m.name) && lc(e.target) !== lc(d.domain.localAdmin));
        return ok ? good(m.name + ' is joined to the domain in Workstations and a domain user has signed in.') : bad(m.name + ' is joined. Restart it and sign in as a domain user.');
      },
    },
    {
      id: 'ex12', level: 'Advanced', topic: 'Troubleshooting', title: 'Repair a broken trust relationship',
      goal: 'Break PC-030 by disabling its computer account, see the error, then repair the trust from the PC itself.',
      hints: ['Disable the account on the DC, then try a domain sign-in on PC-030.', 'Use the local administrator (.\\labadmin) to get in.', 'Test-ComputerSecureChannel checks the trust and -Repair fixes it with domain admin credentials.'],
      steps: [
        { t: 'Break it on the DC.', ui: 'Active Directory Users and Computers > Computers > PC-030 > Disable account', code: 'Set-ADComputer PC-030 -Enabled $false', on: 'DC01' },
        { t: 'In Lab Network, sign in to PC-030 as CORP\\mndayisaba: you get "The trust relationship between this workstation and the primary domain failed."' },
        { t: 'Sign in with the local account instead: .\\labadmin / Local#Admin1, then open PowerShell from the session.', ui: 'Lab Network > PC-030 > Sign in... > .\\labadmin' },
        { t: 'Check, then repair, on PC-030.', code: '$pw = ConvertTo-SecureString "P@ssw0rd!2026" -AsPlainText -Force; $cred = New-Object System.Management.Automation.PSCredential("CORP\\Administrator", $pw); Test-ComputerSecureChannel; Test-ComputerSecureChannel -Repair -Credential $cred', on: 'PC-030' },
        { t: 'Verify. CMD also has nltest.', code: 'nltest /sc_verify:corp.local', on: 'PC-030' },
      ],
      explain: 'Each joined PC and the domain share a computer account secret. If the account is disabled, deleted or out of sync, domain sign-in fails even with correct passwords, so always keep a local administrator account available.',
      check: (d) => {
        const ev = d.data.events;
        const off = ev.filter((e) => e.id === 4725 && lc(e.target) === 'pc-030$');
        const on = ev.filter((e) => e.id === 4722 && lc(e.target) === 'pc-030$');
        if (!off.length) return bad('Disable the computer account of PC-030 first.');
        if (!on.length || on[on.length - 1].n < off[0].n) return bad('PC-030 was broken. Now repair it from the PC with Test-ComputerSecureChannel -Repair.');
        const m = d.machineByName('PC-030');
        return d.trustBroken(m) ? bad('PC-030 still has a broken trust.') : good('PC-030 was broken and its trust relationship is repaired.');
      },
    },
    {
      id: 'ex13', level: 'Advanced', topic: 'Auditing', title: 'Which events record password changes?',
      goal: 'Find in the Security log which event ID records an administrator resetting a password, and which one a user changing their own.',
      quiz: [{ label: 'Event ID: an administrator resets a password', answer: '4724' }, { label: 'Event ID: a user changes their own password', answer: '4723' }],
      hints: ['Both are "User Account Management" events starting with 47.', 'Look at the Subject and the Target Account inside the event. They differ when an admin does it.', 'Reset a password in the GUI, then read the newest event.'],
      steps: [
        { t: 'Reset a password and change another from the PC session so both events exist.', ui: 'Active Directory Users and Computers > any user > Reset password...' },
        { t: 'Look for both IDs at once.', ui: 'Event Viewer > DC01 > Event ID 4724', code: 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4724,4723} | Select-Object -First 5 | Format-Table -AutoSize', on: 'DC01' },
        { t: 'Read one in full.', code: 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4724} | Select-Object -First 1 | Select-Object -ExpandProperty Message', on: 'DC01' },
      ],
      explain: '4724 means someone reset the password (Subject is the administrator). 4723 means the account owner changed it with the old password. Knowing the difference is useful in security investigations.',
      check: (d, ans) => {
        const a = (ans || []).map((x) => String(x || '').trim());
        if (a[0] !== '4724') return bad('The first answer is not right yet. It is the event for a password RESET by an administrator.');
        if (a[1] !== '4723') return bad('The second answer is not right yet. It is the event for a user changing their own password.');
        return good('Correct: 4724 is a reset by an administrator, 4723 is a change by the user.');
      },
    },
    {
      id: 'ex14', level: 'Advanced', topic: 'Security', title: 'The ten PC limit for normal users',
      goal: 'Join PCs to the domain as a normal user (CORP\\mndayisaba) until the domain stops you. How many succeed?',
      hints: ['Add many PCs at once in Lab Builder.', 'On each PC join with the credentials of a normal user instead of the administrator.', 'The directory limits how many computer accounts a normal user may create.'],
      steps: [
        { t: 'Add eleven PCs at once.', ui: 'Lab Builder > Add several... > prefix QUOTA- , first number 1 , how many 11' },
        { t: 'On each PC: sign in with labadmin / Local#Admin1, open PowerShell and join as the normal user. Repeat for 11 PCs. The 11th fails.', code: 'Add-Computer -DomainName corp.local -Credential (New-Object System.Management.Automation.PSCredential("CORP\\mndayisaba", (ConvertTo-SecureString "Welcome@2026" -AsPlainText -Force)))', on: 'QUOTA-01' },
        { t: 'Read the error on the 11th PC: the machine account quota (10) is exceeded.' },
      ],
      explain: 'The attribute ms-DS-MachineAccountQuota defaults to 10, so any authenticated user can add up to 10 computers. Many organizations set it to 0 and give join rights only to specific groups, because attackers abuse the default.',
      check: (d) => {
        const n = d.data.computers.filter((c) => c.createdBy && !d.isAdmin(d.resolve(c.createdBy, ['user']) || { id: '' })).length;
        if (d.data.flags && d.data.flags.quotaHit) return good('The domain refused the 11th join: the machine account quota of 10 was reached.');
        return bad('So far a normal user created ' + n + ' computer accounts. Keep going until the 11th is refused.');
      },
    },
    {
      id: 'ex15', level: 'Intermediate', topic: 'Remote Desktop', title: 'Enable RDP on PC-001',
      goal: 'Turn on Remote Desktop on PC-001 so that it accepts connections. Two things must be true: the feature is on, and the firewall lets port 3389 in.',
      hints: ['Only an administrator of the PC can change Remote Desktop. A normal user (mndayisaba) is signed in on PC-001, so sign out and sign in as CORP\\Administrator.', 'In the PC session window, open Remote Desktop settings.', 'In PowerShell the feature is the registry value fDenyTSConnections (0 means allowed), and the firewall rules are in the group "Remote Desktop".'],
      steps: [
        { t: 'Sign in as an administrator.', ui: 'Lab Network > PC-001 > Sign out > Sign in... > CORP\\Administrator / P@ssw0rd!2026' },
        { t: 'GUI way: turn the setting on. Windows also opens the firewall rules for you.', ui: 'PC session > Remote Desktop settings... > tick "Allow remote connections to this computer" > OK' },
        { t: 'PowerShell way, step 1: allow connections (registry).', code: 'Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0', on: 'PC-001' },
        { t: 'PowerShell way, step 2: open the firewall. The registry change alone does not do this.', code: 'Enable-NetFirewallRule -DisplayGroup "Remote Desktop"', on: 'PC-001' },
        { t: 'Verify.', code: 'Get-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections', on: 'PC-001' },
      ],
      explain: 'Remote Desktop is off by default on every Windows PC. Enabling it in Settings does both jobs at once. When you do it by script you must open the firewall yourself, which is the most common reason a freshly enabled PC still cannot be reached.',
      check: (d) => {
        const m = d.machineByName('PC-001'), c = d.cfg(m);
        if (!c.rdp.enabled) return bad('Remote Desktop is still off on PC-001.');
        const rules = c.fw.rules.filter((r) => r.group === 'Remote Desktop');
        if (!rules.some((r) => r.enabled && r.proto === 'TCP')) return bad('Remote Desktop is on, but the firewall still blocks port 3389. Enable the Remote Desktop firewall rules.');
        return good('Remote Desktop is on and the firewall allows port 3389 on PC-001.');
      },
    },
    {
      id: 'ex16', level: 'Intermediate', topic: 'Remote Desktop', title: 'Add a domain user to Remote Desktop Users',
      goal: 'Allow the domain user CORP\\lbukuru (Leonce Bukuru) to connect to PC-001 with Remote Desktop, without making him an administrator.',
      hints: ['Administrators can always connect. Everyone else must be in the local group Remote Desktop Users of the target PC.', 'The group is local to PC-001, not a domain group.', 'Add-LocalGroupMember, or net localgroup with /add.'],
      steps: [
        { t: 'GUI way.', ui: 'PC-001 session > Remote Desktop settings... > Add... > select Leonce Bukuru > OK' },
        { t: 'PowerShell way.', code: 'Add-LocalGroupMember -Group "Remote Desktop Users" -Member "CORP\\lbukuru"', on: 'PC-001' },
        { t: 'Check who is in the group.', code: 'Get-LocalGroupMember -Group "Remote Desktop Users"', on: 'PC-001' },
        { t: 'CMD way (not needed if you already added him).', code: 'net localgroup "Remote Desktop Users" CORP\\lbukuru /add', on: 'PC-001' },
      ],
      explain: 'Authentication proves who you are, authorization decides what you may do. A correct password is not enough: without membership in Remote Desktop Users (or Administrators) the connection is refused with "not authorized for remote login".',
      check: (d) => {
        const m = d.machineByName('PC-001'), u = d.resolve('lbukuru', ['user']);
        return d.expandIds(d.cfg(m).groups['Remote Desktop Users']).has(u.id) ? good('lbukuru may now connect to PC-001 with Remote Desktop.') : bad('lbukuru is not in Remote Desktop Users on PC-001 yet.');
      },
    },
    {
      id: 'ex17', level: 'Intermediate', topic: 'Remote Desktop', title: 'Connect to PC-001 using a domain account',
      goal: 'From PC-002, connect to PC-001 with Remote Desktop as CORP\\lbukuru.',
      quiz: [{ label: 'Which logon type does Windows record for a Remote Desktop sign-in?', answer: '10' }],
      hints: ['Leonce Bukuru is already signed in on PC-002 in Lab Network. Open his session there.', 'Use the Remote Desktop Connection button, or the command mstsc /v:PC-001.', 'Windows asks you to continue if another user is signed in on PC-001: a PC allows only one user at a time.'],
      steps: [
        { t: 'First test that the port answers.', code: 'Test-NetConnection -ComputerName PC-001 -Port 3389', on: 'PC-002' },
        { t: 'Open the connection. Enter the password Welcome@2026 when asked. If a user is signed in on PC-001, confirm that their session will be disconnected.', ui: 'Lab Network > PC-002 > Open session > Remote Desktop Connection > Computer PC-001 > Connect > CORP\\lbukuru' },
        { t: 'Command line version.', code: 'mstsc /v:PC-001', on: 'PC-002' },
        { t: 'Read the sign-in event on PC-001. Look at "Logon Type" and "Source Network Address".', ui: 'Event Viewer > computer PC-001 > Event ID 4624', code: 'Get-WinEvent -ComputerName PC-001 -FilterHashtable @{LogName="Security";Id=4624} | Select-Object -First 1 | Select-Object -ExpandProperty Message', on: 'DC01' },
      ],
      explain: 'Logon type 2 is a person at the keyboard, 3 is a network sign-in (like a file share), and 10 is RemoteInteractive: a Remote Desktop session. Seeing type 10 from an unexpected address is a classic investigation lead.',
      check: (d, ans) => {
        const ok = d.data.events.some((e) => e.id === 4624 && e.computer === 'PC-001' && lc(e.target) === 'lbukuru' && e.type === 10);
        if (!ok) return bad('No Remote Desktop sign-in by lbukuru was recorded on PC-001 yet. Connect from PC-002.');
        if (String((ans && ans[0]) || '').trim() !== '10') return bad('You connected. Now answer: which logon type does a Remote Desktop sign-in use? (Look at event 4624.)');
        return good('lbukuru connected to PC-001 and the logon type is 10.');
      },
    },
    {
      id: 'ex18', level: 'Advanced', topic: 'Remote Desktop', title: 'Disable RDP and investigate the connection failure',
      goal: 'Turn Remote Desktop off on PC-001, try to connect from PC-002, and find out exactly why it fails.',
      quiz: [{ label: 'Name of the registry value that controls Remote Desktop', answer: 'fDenyTSConnections' }, { label: 'Which value (0 or 1) blocks connections?', answer: '1' }],
      hints: ['The error message lists three possible reasons and does not say which one is true. You have to test.', 'Test-NetConnection with -Port 3389 tells you whether the port answers.', 'On PC-001 look at both the firewall rules and the registry value.'],
      steps: [
        { t: 'Turn it off on PC-001 (as the administrator).', ui: 'PC-001 session > Remote Desktop settings... > clear the first box > OK', code: 'Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 1', on: 'PC-001' },
        { t: 'From PC-002 try to connect. You get "Remote Desktop can\'t connect to the remote computer".', ui: 'PC-002 session > Remote Desktop Connection > PC-001' },
        { t: 'Step 1 of the investigation: is the port reachable? It is not.', code: 'Test-NetConnection -ComputerName PC-001 -Port 3389', on: 'PC-002' },
        { t: 'Step 2, on PC-001: is the firewall the cause? Here the rules are open, so no.', code: 'Get-NetFirewallRule -DisplayGroup "Remote Desktop" | Select-Object DisplayName,Enabled', on: 'PC-001' },
        { t: 'Step 3, on PC-001: is the feature off? Yes: the value is 1.', code: 'Get-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections', on: 'PC-001' },
      ],
      explain: 'Work from the outside in: name, network, firewall, then the service on the target. The three possible causes in the message (feature off, PC off, network) hide which one it is; tests do not.',
      check: (d, ans) => {
        const c = d.cfg(d.machineByName('PC-001')), f = d.data.flags || {};
        if (c.rdp.enabled) return bad('Remote Desktop is still enabled on PC-001. Disable it first.');
        if (!((f.rdpRefused || {})['PC-001'] || (f.rdpBlocked || {})['PC-001'])) return bad('Now try to connect (or run Test-NetConnection) from PC-002 so that you see the failure.');
        const a = (ans || []).map((x) => String(x || '').trim());
        if (lc(a[0]) !== 'fdenytsconnections') return bad('What is the name of the registry value? (Use Get-ItemProperty on PC-001.)');
        if (a[1] !== '1') return bad('Which value blocks connections: 0 or 1?');
        return good('Correct: fDenyTSConnections = 1 disables Remote Desktop.');
      },
    },
    {
      id: 'ex19', level: 'Advanced', topic: 'Firewall', title: 'Configure firewall rules for RDP',
      goal: 'Turn Remote Desktop on using only the registry, see that connections still fail because of the firewall, then fix it with firewall rules.',
      hints: ['The registry value allows the service, but port 3389 is still closed by the firewall.', 'Test-NetConnection fails even though the feature is on: that points to the firewall.', 'Enable the rule group, or use the Windows Defender Firewall window: Inbound Rules > Remote Desktop - User Mode (TCP-In) > Enable rule.'],
      steps: [
        { t: 'Make sure the Remote Desktop firewall rules are off (simulating a locked down PC).', code: 'Disable-NetFirewallRule -DisplayGroup "Remote Desktop"', on: 'PC-001' },
        { t: 'Turn the feature on with the registry only.', code: 'Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0', on: 'PC-001' },
        { t: 'From PC-002 the port is still closed.', code: 'Test-NetConnection -ComputerName PC-001 -Port 3389', on: 'PC-002' },
        { t: 'On PC-001 find the cause: the rules are disabled.', code: 'Get-NetFirewallRule -DisplayGroup "Remote Desktop" | Select-Object DisplayName,Enabled', on: 'PC-001' },
        { t: 'Fix it. GUI: PC session > Windows Defender Firewall... > Inbound Rules > select the TCP-In rule > Enable rule.', code: 'Enable-NetFirewallRule -DisplayGroup "Remote Desktop"', on: 'PC-001' },
        { t: 'CMD (netsh) version of the same fix.', code: 'netsh advfirewall firewall set rule group="remote desktop" new enable=yes', on: 'PC-001' },
        { t: 'Optional: add a narrower rule that only allows the Domain profile.', code: 'New-NetFirewallRule -DisplayName "RDP from the domain only" -Direction Inbound -Protocol TCP -LocalPort 3389 -Action Allow -Profile Domain', on: 'PC-001' },
        { t: 'Verify from PC-002.', code: 'Test-NetConnection -ComputerName PC-001 -Port 3389', on: 'PC-002' },
      ],
      explain: 'Windows Defender Firewall blocks all inbound connections that no enabled rule allows. A block rule always wins over an allow rule. Rules can apply to the Domain, Private or Public profile, so a PC that loses contact with the domain controller may switch profile and lose access.',
      check: (d) => {
        const c = d.cfg(d.machineByName('PC-001')), f = d.data.flags || {};
        if (!c.rdp.enabled) return bad('Turn Remote Desktop on (registry value fDenyTSConnections = 0).');
        if (!((f.rdpBlocked || {})['PC-001'])) return bad('First close the firewall rules, then connect (or Test-NetConnection) from PC-002 so that you see the firewall block RDP.');
        if (!d.fwAllows(d.machineByName('PC-001'), 'TCP', 3389)) return bad('The firewall still blocks port 3389. Enable the Remote Desktop rules.');
        return good('You saw the firewall block RDP, and fixed it with a firewall rule.');
      },
    },
    {
      id: 'ex20', level: 'Advanced', topic: 'Auditing', title: 'Investigate failed login attempts',
      goal: 'Someone tries to connect to PC-001 with a wrong password. Generate three failed attempts from PC-032, then find out from the logs where they came from.',
      quiz: [{ label: 'Which PC did the failed attempts come from?', answer: 'PC-032' }, { label: 'Which logon type was recorded (RDP with Network Level Authentication)?', answer: '3' }],
      hints: ['Failed sign-ins are event 4625 on the target PC. The domain controller also logs 4776. Failed attempts count toward the lockout threshold.', 'In Event Viewer choose PC-001 in the Computer list and filter on 4625.', 'Read "Workstation Name", "Source Network Address" and "Logon Type" in the event.'],
      steps: [
        { t: 'Generate the failures: sign in on PC-032 as CORP\\mndayisaba (Welcome@2026), open Remote Desktop Connection, connect to PC-001 as CORP\\lbukuru with a WRONG password, three times.', ui: 'Lab Network > PC-032 > Sign in... > Open session > Remote Desktop Connection' },
        { t: 'On the DC, read the failed sign-ins recorded on PC-001.', ui: 'Event Viewer > computer PC-001 > Event ID 4625', code: 'Get-WinEvent -ComputerName PC-001 -FilterHashtable @{LogName="Security";Id=4625} | Select-Object -First 3 | Select-Object -ExpandProperty Message', on: 'DC01' },
        { t: 'The domain controller saw the same attempts as event 4776.', code: 'Get-WinEvent -FilterHashtable @{LogName="Security";Id=4776} | Select-Object -First 3 | Select-Object -ExpandProperty Message', on: 'DC01' },
        { t: 'If the policy from exercise 10 (3 attempts) is still active, the third wrong password locked lbukuru out. Unlock him so he can connect again later.', code: 'Unlock-ADAccount lbukuru', on: 'DC01' },
        { t: 'Count how many failures came from each source.', code: 'Get-WinEvent -ComputerName PC-001 -FilterHashtable @{LogName="Security";Id=4625} | Select-Object -ExpandProperty Message | Measure-Object', on: 'DC01' },
      ],
      explain: 'With Network Level Authentication the password is checked before a session exists, so the failure is logon type 3, not 10. Many failures from one source in a short time is a password guessing attack: block the source, keep the lockout policy on, and never expose port 3389 to the internet.',
      check: (d, ans) => {
        const n = d.data.events.filter((e) => e.id === 4625 && e.computer === 'PC-001' && e.caller === 'PC-032').length;
        if (n < 3) return bad('Only ' + n + ' failed attempts from PC-032 are recorded on PC-001. Make three failed Remote Desktop attempts from PC-032.');
        const a = (ans || []).map((x) => String(x || '').trim());
        if (lc(a[0]) !== 'pc-032') return bad('Which PC is the "Workstation Name" in the 4625 events?');
        if (a[1] !== '3') return bad('Which "Logon Type" do the events show?');
        return good('The failed attempts came from PC-032 with logon type 3.');
      },
    },
    {
      id: 'ex21', level: 'Advanced', topic: 'Remote Desktop', title: 'Disconnect and log off remote sessions',
      goal: 'With lbukuru connected to PC-001, first disconnect his session, then log it off, using the GUI and the command line.',
      hints: ['A disconnected session keeps running in the background. Logging off ends it and closes his programs.', 'Remote sessions is in the PC session window, or use query user.', 'tsdiscon ID disconnects and logoff ID signs off. ID comes from query user.'],
      steps: [
        { t: 'Connect again from PC-002 as CORP\\lbukuru (see exercise 17).', ui: 'PC-002 session > Remote Desktop Connection > PC-001' },
        { t: 'On PC-001 (as administrator) list the sessions and note the ID of lbukuru.', code: 'query user', on: 'PC-001' },
        { t: 'Disconnect his session. Replace ID with the number you saw. His status becomes Disc.', ui: 'PC-001 session > Remote sessions... > select lbukuru > Disconnect', on: 'PC-001' },
        { t: 'Check, then log him off.', ui: 'Remote sessions... > Sign off', code: 'query user', on: 'PC-001' },
        { t: 'Command line: tsdiscon ID, then logoff ID. From the domain controller add /server:PC-001.', ui: 'Command Prompt on PC-001: tsdiscon 2 then logoff 2 (use your own ID)' },
        { t: 'Both actions are in the Security log (4779 disconnect, 4634 logoff).', code: 'Get-WinEvent -ComputerName PC-001 -FilterHashtable @{LogName="Security";Id=4779,4634} | Select-Object -First 4 | Format-Table -AutoSize', on: 'DC01' },
      ],
      explain: 'Disconnecting leaves the session and its programs running (and still counts as a session). Logging off ends it. On a PC that allows only one user, connecting remotely disconnects the person at the keyboard, so always warn people first.',
      check: (d) => {
        const ev = d.data.events.filter((e) => e.computer === 'PC-001');
        const dis = ev.filter((e) => e.id === 4779 && /^RDP-Tcp#/.test(e.sessionName || ''));
        if (!dis.length) return bad('No disconnected remote session recorded on PC-001 yet. Connect from PC-002, then disconnect the session.');
        const last = dis[dis.length - 1];
        if (!ev.some((e) => e.id === 4634 && e.type === 10 && e.n > last.n)) return bad('The session was disconnected. Now sign it off (logoff or Remote sessions > Sign off).');
        return good('A remote session was disconnected and then signed off on PC-001.');
      },
    },
    {
      id: 'gui1', gui: true, level: 'Beginner', topic: 'Remote Desktop (GUI only)', title: 'Turn on Remote Desktop on a domain PC',
      goal: 'Using only the mouse, enable Remote Desktop on PC-005. You must be an administrator to do it.',
      hints: ['Divine Irakoze, a normal user, is signed in on PC-005. Sign her out first, then sign in as an administrator.', 'The domain administrator is CORP\\Administrator with password P@ssw0rd!2026.', 'The setting is in the PC session window: Remote Desktop settings.'],
      steps: [
        { t: 'Sign out the current user and sign in as the administrator.', ui: 'Lab Network > PC-005 > Open session > Sign out. Then Sign in... > CORP\\Administrator / P@ssw0rd!2026' },
        { t: 'Open the setting and turn it on. Windows also opens the firewall for Remote Desktop.', ui: 'PC session > Remote Desktop settings... > tick "Allow remote connections to this computer" > OK' },
        { t: 'Check the Lab Network tile: Remote Desktop now says Enabled.', ui: 'Lab Network > PC-005 > Remote Desktop: Enabled' },
      ],
      explain: 'Remote Desktop is off on every new PC. Turning it on in settings does two jobs: it enables the feature and opens the firewall rules for port 3389.',
      check: (d) => {
        const m = d.machineByName('PC-005'), c = d.cfg(m);
        if (!c.rdp.enabled) return bad('Remote Desktop is still off on PC-005.');
        if (!d.fwAllows(m, 'TCP', 3389)) return bad('Remote Desktop is on, but the firewall still blocks port 3389.');
        return good('Remote Desktop is on and the firewall allows it on PC-005.');
      },
    },
    {
      id: 'gui2', gui: true, level: 'Beginner', topic: 'Remote Desktop (GUI only)', title: 'A standard user is refused',
      goal: 'Try to connect from PC-006 to PC-005 as CORP\\enkurunziza. Read the message: the password is right, but the connection is refused.',
      hints: ['Eric Nkurunziza is signed in on PC-006. Open his session there.', 'Use Remote Desktop Connection, computer PC-005, and the password Welcome@2026.', 'The refusal is about permission, not about the password.'],
      steps: [
        { t: 'Open his session and start Remote Desktop Connection.', ui: 'Lab Network > PC-006 > Open session > Remote Desktop Connection' },
        { t: 'Connect to PC-005 with his own account.', ui: 'Computer PC-005 > Connect > CORP\\enkurunziza / Welcome@2026' },
        { t: 'You get: "The connection was denied because the user account is not authorized for remote login." That is the lesson.' },
      ],
      explain: 'Authentication (a correct password) is not authorization. Only administrators and members of Remote Desktop Users may connect.',
      check: (d) => {
        const f = d.data.flags || {};
        if (!(f.rdpDenied || {})['PC-005']) return bad('Connect to PC-005 as enkurunziza. (Remote Desktop must be on first: exercise 1.)');
        return good('You saw the "not authorized for remote login" refusal.');
      },
    },
    {
      id: 'gui3', gui: true, level: 'Beginner', topic: 'Remote Desktop (GUI only)', title: 'Authorize the user and connect',
      goal: 'Add Eric Nkurunziza to Remote Desktop Users on PC-005, then connect from PC-006 as him.',
      hints: ['The permission is set on the target PC, PC-005, in Remote Desktop settings.', 'Use Add... and pick Eric Nkurunziza from the list.', 'Divine is signed in on PC-005, so Windows asks before disconnecting her. Say Yes.'],
      steps: [
        { t: 'On PC-005 as the administrator, add the user.', ui: 'PC-005 session > Remote Desktop settings... > Add... > Eric Nkurunziza > OK > OK' },
        { t: 'Connect again from PC-006.', ui: 'PC-006 session > Remote Desktop Connection > PC-005 > CORP\\enkurunziza / Welcome@2026 > Yes' },
        { t: 'A remote desktop window opens, showing PC-005.' },
      ],
      explain: 'Because only one person can use a Windows PC at a time, a remote connection locks the person at the keyboard. That is why Windows asks you to confirm.',
      check: (d) => {
        const m = d.machineByName('PC-005'), u = d.resolve('enkurunziza', ['user']);
        if (!d.expandIds(d.cfg(m).groups['Remote Desktop Users']).has(u.id)) return bad('Eric is not in Remote Desktop Users on PC-005 yet.');
        if (!d.data.events.some((e) => e.id === 4624 && e.computer === 'PC-005' && lc(e.target) === 'enkurunziza' && e.type === 10)) return bad('He is authorized. Now connect from PC-006.');
        return good('Eric is authorized and connected to PC-005 with Remote Desktop.');
      },
    },
    {
      id: 'gui4', gui: true, level: 'Beginner', topic: 'Remote Desktop (GUI only)', title: 'Work in the remote desktop as a standard user',
      goal: 'Look around the remote desktop of PC-005 as Eric. Open its Start menu, see what he can and cannot do, then disconnect.',
      quiz: [{ label: 'Name one administrator tool that is missing from his Start menu', answer: 'firewall' }],
      hints: ['The remote desktop has its own taskbar and Start menu at the bottom.', 'Compare with the administrator\'s Start menu: Event Viewer, Remote Desktop settings, Windows Defender Firewall.', 'Disconnect is in the Start menu and on the blue bar at the top.'],
      steps: [
        { t: 'In the remote desktop window open the Start menu and read the list.', ui: 'Remote desktop of PC-005 > Start button' },
        { t: 'Open Command Prompt there: it belongs to PC-005, not to PC-006.', ui: 'Start > Command Prompt' },
        { t: 'Disconnect. The session keeps running on PC-005.', ui: 'Start > Disconnect (or the cross on the blue bar)' },
      ],
      explain: 'A standard user gets the same desktop but none of the administration tools. Everything that opens inside the remote window runs on the remote PC with the remote user\'s rights.',
      check: (d, ans) => {
        const ok = d.data.events.some((e) => e.id === 4779 && e.computer === 'PC-005' && lc(e.target) === 'enkurunziza');
        if (!ok) return bad('Connect as Eric (exercise 3), then disconnect the remote session.');
        if (!/firewall|event viewer|settings|sessions/i.test((ans && ans[0]) || '')) return bad('Which administrator tool is missing from his Start menu? Type its name.');
        return good('You saw the standard user limits and disconnected.');
      },
    },
    {
      id: 'gui5', gui: true, level: 'Intermediate', topic: 'Remote Desktop (GUI only)', title: 'An administrator connects from the domain controller',
      goal: 'From the domain controller, connect to PC-005 as the domain administrator and open Windows Defender Firewall inside the remote desktop.',
      hints: ['On the DC, Start menu > Remote Desktop Connection.', 'Administrators do not need to be in Remote Desktop Users.', 'The window title must say PC-005, not DC01.'],
      steps: [
        { t: 'Open Remote Desktop Connection on the domain controller.', ui: 'Start menu (bottom left) > Remote Desktop Connection' },
        { t: 'Connect to PC-005 as the administrator.', ui: 'Computer PC-005 > Connect > CORP\\Administrator / P@ssw0rd!2026 > Yes' },
        { t: 'Inside the remote desktop open the firewall. Its title shows PC-005: you are changing that PC.', ui: 'Remote desktop > Start > Windows Defender Firewall' },
      ],
      explain: 'This is how administrators manage servers and PCs without leaving their desk. The tools you open belong to the remote computer.',
      check: (d) => d.data.events.some((e) => e.id === 4624 && e.computer === 'PC-005' && lc(e.target) === 'administrator' && e.type === 10 && e.caller === 'DC01')
        ? good('The administrator connected to PC-005 from the domain controller.') : bad('No administrator Remote Desktop sign-in from DC01 to PC-005 yet.'),
    },
    {
      id: 'gui6', gui: true, level: 'Intermediate', topic: 'Remote Desktop (GUI only)', title: 'A workgroup PC: names do not work',
      goal: 'Add a PC that is not in the domain, enable Remote Desktop on it, and connect to it from the domain controller. First try its name, then its IP address.',
      hints: ['Lab Builder adds a PC that starts in a workgroup. Its local administrator is labadmin with password Local#Admin1.', 'A workgroup PC has no DNS record, so its name cannot be resolved. Its IP address is in Lab Network.', 'Domain accounts mean nothing to a workgroup PC. Use .\\labadmin.'],
      steps: [
        { t: 'Add the PC and turn on Remote Desktop on it.', ui: 'Lab Builder > Add PC... > WG-PC1. Lab Network > WG-PC1 > Sign in... > labadmin / Local#Admin1 > Remote Desktop settings... > tick > OK' },
        { t: 'From the DC try the name. It fails: "Remote Desktop can\'t find the computer".', ui: 'Start > Remote Desktop Connection > Computer WG-PC1' },
        { t: 'Use the IP address and the local administrator.', ui: 'Computer = the IP shown in Lab Network, user .\\labadmin, password Local#Admin1' },
      ],
      explain: 'Only domain-joined computers register in the domain DNS. A workgroup PC authenticates only its own local accounts, so CORP\\Administrator would not work either.',
      check: (d) => {
        const w = d.data.machines.find((x) => !x.isDC && !x.joined && d.cfg(x).rdp.enabled);
        if (!w) return bad('Add a workgroup PC in Lab Builder and enable Remote Desktop on it.');
        const f = d.data.flags || {};
        const tried = Object.keys(f.rdpNoName || {}).some((k) => lc(k) === lc(w.name));
        if (!tried) return bad('Now try to connect to ' + w.name + ' by NAME from the domain controller, and read the error.');
        if (!d.data.events.some((e) => e.id === 4624 && e.computer === w.name && e.type === 10)) return bad('The name fails. Now connect by IP address as .\\labadmin.');
        return good('The name failed, the IP address worked with the local administrator.');
      },
    },
    {
      id: 'gui7', gui: true, level: 'Intermediate', topic: 'Remote Desktop (GUI only)', title: 'Firewall restriction: allow RDP for the domain only',
      goal: 'On PC-005, disable the Remote Desktop rule and see the connection fail. Then create your own rule that allows port 3389 only on the Domain profile.',
      hints: ['The firewall window is in the PC session on PC-005 (as administrator).', 'Without an enabled Allow rule, inbound traffic is blocked.', 'New Rule asks for a name, protocol, port, action and profiles. Tick only Domain.'],
      steps: [
        { t: 'Disable the built-in rule.', ui: 'PC-005 session > Windows Defender Firewall... > select "Remote Desktop - User Mode (TCP-In)" > Disable rule' },
        { t: 'From PC-006 try to connect as enkurunziza: "can\'t connect".', ui: 'PC-006 session > Remote Desktop Connection > PC-005' },
        { t: 'Create the narrow rule.', ui: 'Firewall window > New Rule... > name RDP domain only, TCP, port 3389, Allow, only Domain > Finish' },
        { t: 'Connect again from PC-006: it works.' },
      ],
      explain: 'A rule can be limited to the Domain, Private or Public profile. A domain PC uses the Domain profile while it can reach the domain controller, so the rule works at work but not on public Wi-Fi.',
      check: (d) => {
        const m = d.machineByName('PC-005'), f = d.data.flags || {};
        if (!(f.rdpBlocked || {})['PC-005']) return bad('First disable the rule and try to connect so that you see the firewall block RDP.');
        const r = d.cfg(m).fw.rules.find((x) => x.enabled && x.action === 'Allow' && x.proto === 'TCP' && x.profile === 'Domain' && /3389/.test(x.port));
        if (!r) return bad('Create an Allow rule for TCP port 3389 limited to the Domain profile.');
        if (!d.fwAllows(m, 'TCP', 3389)) return bad('Your rule exists but the connection is still blocked. Check the RDP feature is on.');
        return good('RDP is allowed by your Domain-only rule: "' + r.name + '".');
      },
    },
    {
      id: 'gui8', gui: true, level: 'Intermediate', topic: 'Remote Desktop (GUI only)', title: 'A Block rule always wins',
      goal: 'With RDP working on PC-005, add an inbound Block rule for TCP 3389. See that the connection fails even though Allow rules exist. Then delete the Block rule.',
      hints: ['New Rule has an Action: Allow or Block.', 'Windows evaluates Block rules before Allow rules.', 'Remember to delete your Block rule at the end.'],
      steps: [
        { t: 'Create the Block rule.', ui: 'PC-005 session > Windows Defender Firewall... > New Rule... > name Block RDP, TCP, port 3389, Block the connection > Finish' },
        { t: 'Try to connect from PC-006: it fails although the Allow rule is on.' },
        { t: 'Delete the Block rule.', ui: 'Select Block RDP > Delete rule > Delete' },
        { t: 'Connect again: it works.' },
      ],
      explain: 'Block beats Allow. When a service stops being reachable after a change, look for Block rules, including ones created by other administrators or by Group Policy.',
      check: (d) => {
        const m = d.machineByName('PC-005'), f = d.data.flags || {};
        if (!(f.blockRuleSeen || {})['PC-005']) return bad('Create an inbound Block rule for TCP 3389 on PC-005.');
        if (d.cfg(m).fw.rules.some((r) => r.enabled && r.action === 'Block')) return bad('Now delete the Block rule so that RDP works again.');
        if (!d.fwAllows(m, 'TCP', 3389)) return bad('The Block rule is gone, but RDP is still blocked. Is an Allow rule enabled?');
        return good('You saw a Block rule override an Allow rule, and removed it.');
      },
    },
    {
      id: 'gui9', gui: true, level: 'Intermediate', topic: 'Remote Desktop (GUI only)', title: 'Disconnect and sign off a remote user',
      goal: 'With Eric connected to PC-005, use Remote sessions as the administrator to disconnect his session, then sign it off.',
      hints: ['Connect as Eric from PC-006 first, so that a session exists.', 'Remote sessions is in the PC-005 session window (as administrator).', 'A disconnected session still runs. Sign off ends it.'],
      steps: [
        { t: 'Connect as Eric again (exercise 3).' },
        { t: 'On PC-005 as administrator open the session manager.', ui: 'PC-005 session > Remote sessions... > select enkurunziza' },
        { t: 'Disconnect, check the status becomes Disconnected, then Sign off.', ui: 'Disconnect > Sign off' },
      ],
      explain: 'Disconnecting leaves programs running and the session can be resumed. Signing off closes the programs and frees the session.',
      check: (d) => {
        const ev = d.data.events.filter((e) => e.computer === 'PC-005' && lc(e.target) === 'enkurunziza');
        const dis = ev.filter((e) => e.id === 4779 && /^RDP-Tcp#/.test(e.sessionName || '') && e.subject !== 'enkurunziza');
        if (!dis.length) return bad('An administrator must disconnect Eric\'s remote session (Remote sessions > Disconnect).');
        const last = dis[dis.length - 1];
        return ev.some((e) => e.id === 4634 && e.type === 10 && e.n > last.n) ? good('The session was disconnected and then signed off by an administrator.') : bad('Disconnected. Now sign the session off.');
      },
    },
    {
      id: 'gui10', gui: true, level: 'Advanced', topic: 'Remote Desktop (GUI only)', title: 'The person at the keyboard',
      goal: 'Connect remotely to a PC where someone is working. See what that person sees, then let them reconnect.',
      hints: ['First make sure a normal user is signed in on PC-005: sign out and sign in as CORP\\dirakoze (Welcome@2026).', 'Connect from PC-006 as the administrator and confirm that the user will be disconnected.', 'Open that user\'s session on PC-005: it is locked. After the remote session is gone, press Reconnect.'],
      steps: [
        { t: 'Make Divine the user at the keyboard of PC-005.', ui: 'Lab Network > PC-005 > Sign out, then Sign in... > CORP\\dirakoze / Welcome@2026' },
        { t: 'From PC-006 connect to PC-005 as the administrator and confirm.', ui: 'PC-006 session > Remote Desktop Connection > PC-005 > CORP\\Administrator / P@ssw0rd!2026 > Yes' },
        { t: 'Open Divine\'s session on PC-005: "This PC is locked" and Reconnect is disabled while the remote user is connected.', ui: 'Lab Network > PC-005 > Open session' },
        { t: 'Sign the remote session off (Start > Sign out in the remote desktop), then press Reconnect on PC-005.' },
      ],
      explain: 'Windows keeps the local session and its programs, but it locks the screen while someone else uses the PC remotely. Warn colleagues before you connect to a workstation.',
      check: (d) => {
        const ev = d.data.events.filter((e) => e.computer === 'PC-005' && lc(e.target) === 'dirakoze');
        const lock = ev.filter((e) => e.id === 4779 && e.caller === 'Console');
        if (!lock.length) return bad('Sign Divine in on PC-005, then connect remotely as another user so that her session is disconnected.');
        return ev.some((e) => e.id === 4778 && e.sessionName === 'Console' && e.n > lock[lock.length - 1].n) ? good('Divine\'s session was disconnected by the remote connection and she reconnected.') : bad('Her session is locked. When the remote user is gone, open her session and press Reconnect.');
      },
    },
  ];

  Lab.guide = { exercises: EXERCISES, walk };
})(typeof globalThis !== 'undefined' ? globalThis : window);
