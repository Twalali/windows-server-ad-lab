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
  ];

  Lab.guide = { exercises: EXERCISES, walk };
})(typeof globalThis !== 'undefined' ? globalThis : window);
