# Windows Server Practice Lab

A Windows Server and Active Directory simulator that runs entirely in your browser.
No install, no internet, no fees. Works in Firefox and Chrome, including on low-RAM PCs.
Version 1.7. Licensed under the MIT license.

![Server Manager](docs/images/server-manager.png)

| Active Directory Users and Computers | PowerShell on the domain controller |
| --- | --- |
| ![AD Users and Computers](docs/images/active-directory-users.png) | ![PowerShell](docs/images/powershell.png) |

| Event Viewer | Lab Network |
| --- | --- |
| ![Event Viewer](docs/images/event-viewer.png) | ![Lab Network](docs/images/lab-network.png) |

![Lab Guide](docs/images/lab-guide.png)

![Remote desktop](docs/images/remote-desktop.png)

| Windows Defender Firewall | Remote Desktop settings | Remote sessions |
| --- | --- | --- |
| ![Firewall](docs/images/firewall.png) | ![Remote Desktop settings](docs/images/remote-desktop-settings.png) | ![Remote sessions](docs/images/remote-sessions.png) |

## Live demo
After you publish the repository with GitHub Pages (Settings > Pages > Deploy from a branch >
`main` / root), the lab runs at `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/`.
It is plain HTML and JavaScript, so nothing else is needed.

It is a learning simulation, not real Windows. Commands and screens behave like the real
thing for the topics covered, and everything you change is saved in the browser.

## How to run
1. Unzip the folder.
2. Double-click `index.html` (or drag it into Firefox or Chrome).

If saving does not work, your browser is blocking local storage for files. The lab still
works until you close the tab. Start menu > Reset lab restores the original data at any time.
(Opening version 1.5 for the first time starts with fresh data.)

## What is in the lab
- Domain `corp.local`: one domain controller (DC01) and 35 workstations (PC-001 to PC-035)
- 23 users, 11 groups, 7 OUs, ready to practice on
- Server Manager, Active Directory Users and Computers, Lab Network, Lab Builder
- Event Viewer with a real Security log (logons, lockouts, account changes)
- Deleted Objects (AD Recycle Bin, off by default like the real thing)
- Default Domain Policy (password and lockout rules)
- Command Prompt and Windows PowerShell, on the DC or on any PC you sign in to

## Lab Guide: exercises with solutions
Open **Lab Guide** on the desktop. It has 31 exercises from beginner to advanced, including a **GUI only** track of 10 Remote Desktop exercises that never need a command. For each one you can
show hints one at a time, show the full step-by-step solution (where to click, and the PowerShell command),
copy a command or send it to the PowerShell window, and press **Check my work** to have the lab verify
the result. Progress is saved in the browser.

## Remote Desktop and Windows Defender Firewall
A Remote Desktop connection opens a **real remote screen**: the remote PC's own desktop, taskbar, Start menu and clock, with a blue connection bar. Everything you open inside it (Command Prompt, PowerShell, Event Viewer, firewall, settings, Server Manager on the DC) belongs to the remote PC and runs with the remote user's rights. A standard user's Start menu has no administrator tools. Closing the window or pressing Disconnect leaves the session running; Sign out ends it.

On the PC itself, the person at the keyboard sees "This PC is locked" while a remote user is connected, and can Reconnect when the remote user leaves.
Every PC (and the DC) has its own Remote Desktop settings, local groups and firewall.
- **Remote Desktop is off by default.** Turn it on in PC session > Remote Desktop settings (this also opens the firewall rules), or by script with the registry value `fDenyTSConnections` plus the firewall rule group "Remote Desktop".
- **Who may connect:** administrators of the PC, and members of the local group Remote Desktop Users (add domain users or groups).
- **Connect** with Remote Desktop Connection (PC session window, or `mstsc /v:PC-001`). A PC allows one user at a time, so Windows asks before disconnecting the user at the keyboard. The domain controller allows two sessions.
- **Sessions:** Remote sessions (or `query user`, `tsdiscon ID`, `logoff ID`) lists, disconnects and signs off sessions.
- **Firewall:** Windows Defender Firewall window, `Get/Enable/Disable/New-NetFirewallRule`, `Get/Set-NetFirewallProfile`, and `netsh advfirewall`. Inbound traffic that matches no enabled rule is blocked, and a Block rule always wins.
- **Diagnose** with `Test-NetConnection PC-001 -Port 3389`, `Get-ItemProperty` on the registry value, and the Security log (4624 type 10 for a Remote Desktop sign-in, 4625 for failures, 4779 and 4634 for disconnect and logoff).

## Signing in to a PC (Lab Network)
Click a PC, then Sign in. Use `CORP\username` and the user's password (sample users use
`Welcome@2026`; the domain Administrator uses `P@ssw0rd!2026`). The local administrator of
every PC is `labadmin` with password `Local#Admin1` (type `.\labadmin` on a joined PC).
Too many wrong passwords lock the account, expired passwords must be changed, disabled or
expired accounts are refused, and a PC whose computer account is disabled or deleted shows
"The trust relationship ... failed", exactly like a real domain.

## Lab Builder and domain join
Lab Builder adds PCs (one or many), removes them, powers them on and off, and creates sample
users. A new PC starts in a workgroup: sign in with `labadmin`, then join it from System
properties, or in a terminal with `Add-Computer` or `netdom join`. Domain admins can pick the
OU; other users can only join into the Computers container, up to 10 PCs.

## Terminals
Tab completes commands and parameter names. Up and Down browse history. Ctrl+L clears.
Upload file... and Download file... above the terminal move CSV and text files in and out.

PowerShell: Get/New/Set/Remove-ADUser, -ADGroup, -ADComputer, -ADOrganizationalUnit,
Add/Remove-ADGroupMember, Get-ADGroupMember, Get-ADPrincipalGroupMembership, Move-ADObject,
Rename-ADObject, Enable/Disable/Unlock-ADAccount, Set-ADAccountPassword, Search-ADAccount
(-LockedOut -AccountDisabled -PasswordExpired -AccountExpired), Set/Clear-ADAccountExpiration,
Get-ADObject, Restore-ADObject, Get/Enable-ADOptionalFeature, Get/Set-ADDefaultDomainPasswordPolicy,
Get-ADDomain, Get-ADDomainController, Get-WinEvent, Get-EventLog, Import-Csv, Export-Csv,
Get/Set/Add-Content, Out-File, New-Item, Remove-Item, Copy-Item, Test-Path, New-Object
(PSCredential), Add-Computer, Remove-Computer, Restart-Computer, Test-ComputerSecureChannel,
ConvertTo-SecureString, New-TimeSpan, Select/Where/Sort/Group/Measure/ForEach-Object,
Format-Table, Format-List, Get-Service, Test-Connection, Get-Date, Get-Help, Get-Command,
and variables such as `$u = Get-ADUser jdoe`.

CMD: ipconfig, ping, nslookup, hostname, whoami, net user, net group, net localgroup,
net accounts, netdom, nltest, dsquery, dsadd, dsrm, dsmod, systeminfo, gpupdate, shutdown /r,
dir, cd, mkdir, type, del, rmdir, copy, and `>` / `>>` to write output to a file.

On a workstation the AD cmdlets and ds* tools are not installed (like a real PC without RSAT),
and only an administrator can read the Security log.

## Practice exercises (the same ones are in the Lab Guide, with solutions)
1. Create the OU `Interns` and a user `Jean Test` inside it with a strong password, enabled.
2. Create the global security group `Interns-Team` and add Jean to it.
3. Move PC-006 to PC-015 into the `Workstations` OU with PowerShell.
4. Yvette Kamikazi is locked out. Find who and which PC caused it (Event Viewer, event 4740), then unlock her.
5. Grace Niyonzima cannot sign in: find out why and fix it. (Hint: Search-ADAccount -PasswordExpired)
6. Jeanne Ndihokubwayo's contract ended: why does she see "account has expired"?
7. Create the 5 new employees from `C:\Lab\new-users.csv` with one PowerShell command.
8. Export every Sales user to a CSV file and download it.
9. Enable the Recycle Bin, delete a user, then restore it with its groups.
10. Change the policy to 10 characters and 3 attempts; test it by signing in to a PC.
11. Add a new PC in Lab Builder, join it to the domain into the `Workstations` OU, and sign in as a domain user.
12. Break PC-030's trust by disabling its account, then repair it with Test-ComputerSecureChannel -Repair.
13. Which events show a user's password being reset? (4724) and changed by the user? (4723)
14. As a normal user, join PCs until the 10 PC limit stops you.

## What the Remote Desktop tests cover
`tests/rdp-matrix.test.js` checks 70 scenarios: domain PCs, workgroup PCs and the domain controller as targets and clients;
domain administrators, standard users, users added directly or through a group, local administrators, locked, disabled
and expired accounts, wrong passwords; RDP off, firewall rules off, Block rules, per-profile rules, port lists and ranges,
UDP versus TCP; names, fully qualified names and IP addresses; broken trust; powered-off targets; session limits, takeover,
reconnect, disconnect and sign off; and the events each case writes.

## Adding another language
All screen text goes through `Lab.t('English text')`. To add French:
copy `lang/en.js` to `lang/fr.js`, translate the values, change `'en'` to `'fr'` in the
`register` call, add `<script src="lang/fr.js"></script>` after `lang/en.js` in `index.html`,
and call `Lab.i18n.setLang('fr')` before `js/app.js` runs.

## Roadmap
- Next: Group Policy Management (GPOs, linking to OUs, applying to PCs), DNS and DHCP, File and Storage Services (shares, permissions), Backup and Recovery
- Later: printers, scheduled tasks, troubleshooting scenarios
- Phase 4: exercises with automatic checking, scores and interview challenges

## Files
`index.html` entry point, `css/` styles, `lang/` text, `js/directory.js` domain engine,
`js/vfs.js` files and CSV, `js/terminal.js` CMD and PowerShell engine, `js/ui-*.js` windows,
`js/guide.js` exercises, hints, solutions and checks, `tests/` (engine tests: `node tests/engine.test.js`, `engine2`, `engine3`, `engine4`, `rdp-matrix` (70 Remote Desktop scenarios), `guide` (runs every exercise solution); screen test:
`python3 tests/ui-audit.py`, needs Playwright).
