/* Deleted Objects (Recycle Bin), Default Domain Policy, and Lab Builder windows. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, dialog, alert: alertBox, confirm: confirmBox, field, typeLabel, iconOf } = Lab.ui;
  const dir = Lab.dir;
  const D = dir.domain;
  const lc = (s) => String(s == null ? '' : s).toLowerCase();

  /* ---------------- Deleted Objects ---------------- */
  function deletedObjects() {
    let unsub = null;
    let alive = true;
    let sel = null;
    Lab.wm.open({
      id: 'bin', singleton: true, title: t('Deleted Objects'), icon: Lab.icons.bin, w: 860, h: 480, x: 150, y: 30,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const banner = h('div');
        const list = h('div', { class: 'listpane', style: 'flex:1;overflow:auto;background:#fff' });
        const rest = h('button', { class: 'tb', type: 'button', onclick: () => doRestore(null) }, h('span', { html: Lab.icons.enable, style: 'display:contents' }), t('Restore'));
        const restTo = h('button', { class: 'tb', type: 'button', onclick: () => pickTarget() }, h('span', { html: Lab.icons.move, style: 'display:contents' }), t('Restore to...'));
        const status = h('div', { class: 'statusbar', role: 'status' });
        win.body.appendChild(h('div', { class: 'aduc' }, banner, h('div', { class: 'tools' }, rest, restTo, h('button', { class: 'tb', type: 'button', onclick: () => draw() }, h('span', { html: Lab.icons.refresh, style: 'display:contents' }), t('Refresh'))), list, status));
        const entry = () => dir.data.deleted.find((e) => e.id === sel);
        function doRestore(target) {
          const e = entry();
          if (!e) return;
          try { dir.restore(e, target); sel = null; } catch (err) { alertBox(err.message, t('Restore')); }
        }
        function pickTarget() {
          const e = entry();
          if (!e) return;
          const box = h('div', { class: 'listbox', style: 'max-height:260px' });
          let chosen = null;
          const draw2 = () => {
            box.textContent = '';
            dir.containers().forEach((c) => box.appendChild(h('div', { class: 'row' + (chosen === c.dn ? ' sel' : ''), onclick: () => { chosen = c.dn; draw2(); } }, h('span', { html: iconOf(c), style: 'display:contents' }), c.name === D.name ? c.name : c.dn)));
          };
          draw2();
          dialog({ title: t('Restore to...'), width: 440, body: h('div', null, h('p', { style: 'margin:0 0 8px' }, t('Restore {n} into:', { n: e.name })), box), buttons: [{ label: t('OK'), primary: true, onClick: (api) => {
            if (!chosen) { api.error(t('Select a destination container.')); return false; }
            try { dir.restore(e, chosen); sel = null; } catch (err) { api.error(err.message); return false; }
          } }, { label: t('Cancel'), cancel: true }] });
        }
        function draw() {
          banner.textContent = '';
          if (!dir.data.features.recycleBin) {
            banner.appendChild(h('div', { class: 'note' }, t('The Active Directory Recycle Bin is not enabled. Objects you delete now are removed for good and cannot be restored. Enabling it is permanent.'),
              h('br'), h('button', { class: 'btn small', onclick: () => confirmBox(t('Enable the Recycle Bin for {d}? This action is irreversible: it cannot be turned off again.', { d: D.name }), () => dir.enableRecycleBin(), t('Enable Recycle Bin'), t('Enable')) }, t('Enable Recycle Bin...'))));
          } else banner.appendChild(h('div', { class: 'note good' }, t('The Recycle Bin is enabled. Objects deleted from now on can be restored here, with their group memberships.')));
          const items = dir.deletedList();
          list.textContent = '';
          if (!items.length) list.appendChild(h('div', { class: 'empty' }, t('There are no deleted objects.')));
          else {
            const tb = h('tbody');
            items.forEach((e) => tb.appendChild(h('tr', { class: sel === e.id ? 'sel' : '', onclick: () => { sel = e.id; draw(); }, ondblclick: () => { sel = e.id; doRestore(null); } },
              h('td', null, h('span', { class: 'ci' }, h('span', { html: Lab.icons[e.kind === 'ou' ? 'ou' : e.kind], style: 'display:contents' }), e.name)),
              h('td', null, e.kind === 'ou' ? t('Organizational Unit') : e.kind === 'user' ? t('User') : e.kind === 'group' ? t('Group') : t('Computer')),
              h('td', null, Lab.fmtDate(e.deletedAt)), h('td', null, e.lastParent))));
            list.appendChild(h('table', { class: 'grid-list' }, h('thead', null, h('tr', null, [t('Name'), t('Type'), t('When deleted'), t('Last known parent')].map((c) => h('th', null, c)))), tb));
          }
          rest.disabled = restTo.disabled = !entry();
          status.textContent = t('{n} deleted objects', { n: items.length });
        }
        unsub = dir.on(() => { if (alive) draw(); });
        draw();
      },
    });
  }

  /* ---------------- Default Domain Policy ---------------- */
  function policy() {
    Lab.wm.open({
      id: 'pol', singleton: true, title: t('Default Domain Policy - Account Policies'), icon: Lab.icons.policy, w: 640, h: 520, x: 200, y: 40,
      build(win) {
        const P = dir.policy;
        const num = (v, min, max) => h('input', { type: 'text', inputmode: 'numeric', value: String(v), 'data-min': min, 'data-max': max });
        const f = { history: num(P.historyCount, 0, 24), max: num(P.maxAgeDays, 0, 999), min: num(P.minAgeDays, 0, 998), len: num(P.minLength, 0, 14), thr: num(P.lockoutThreshold, 0, 999), dur: num(P.lockoutDurationMin, 0, 99999), win: num(P.lockoutWindowMin, 1, 99999) };
        const cx = h('input', { type: 'checkbox', checked: P.complexity });
        const msg = h('p', { class: 'dlg-err', role: 'alert' });
        const ok = h('p', { class: 'hint', style: 'color:var(--ok);margin:0' });
        win.body.appendChild(h('div', { class: 'panel' },
          h('h2', null, t('Password Policy')),
          h('div', { class: 'form' }, field(t('Enforce password history (passwords remembered)'), f.history), field(t('Maximum password age (days, 0 = never expires)'), f.max), field(t('Minimum password age (days)'), f.min), field(t('Minimum password length (characters)'), f.len), field(t('Password must meet complexity requirements'), h('label', { class: 'chk' }, cx, t('Enabled')))),
          h('h2', null, t('Account Lockout Policy')),
          h('div', { class: 'form' }, field(t('Account lockout threshold (failed attempts, 0 = never lock)'), f.thr), field(t('Account lockout duration (minutes, 0 = until an admin unlocks)'), f.dur), field(t('Reset account lockout counter after (minutes)'), f.win)),
          h('p', { class: 'fine' }, t('Changes apply to the whole domain straight away. The same settings are available with Get-ADDefaultDomainPasswordPolicy, Set-ADDefaultDomainPasswordPolicy and net accounts.')),
          h('div', { class: 'actions' },
            h('button', { class: 'btn primary', onclick: () => {
              msg.textContent = ''; ok.textContent = '';
              try {
                dir.setPolicy({ historyCount: f.history.value, maxAgeDays: f.max.value, minAgeDays: f.min.value, minLength: f.len.value, complexity: cx.checked, lockoutThreshold: f.thr.value, lockoutDurationMin: f.dur.value, lockoutWindowMin: f.win.value });
                ok.textContent = t('The policy was updated.');
              } catch (e) { msg.textContent = e.message; }
            } }, t('Apply')),
            h('button', { class: 'btn', onclick: () => { try { dir.setPolicy({ historyCount: 24, maxAgeDays: 42, minAgeDays: 0, minLength: 7, complexity: true, lockoutThreshold: 5, lockoutDurationMin: 30, lockoutWindowMin: 30 }); Lab.wm.close(win.id); policy(); } catch (e) { msg.textContent = e.message; } } }, t('Restore defaults'))),
          msg, ok));
      },
    });
  }

  /* ---------------- Lab Builder ---------------- */
  const OSES = ['Windows 11 Pro', 'Windows 10 Pro', 'Windows 10 Enterprise', 'Windows 11 Enterprise'];
  function builder() {
    let unsub = null;
    let alive = true;
    let tab = 'pcs';
    let sel = null;
    Lab.wm.open({
      id: 'lab', singleton: true, title: t('Lab Builder'), icon: Lab.icons.builder, w: 900, h: 540, x: 140, y: 24,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const body = h('div', { class: 'builder-body' });
        win.body.appendChild(body);
        const tabs = h('div', { class: 'tabs builder-tabs', role: 'tablist' });
        function addPc() {
          const next = (() => { for (let i = 36; i < 400; i++) { const n = 'PC-' + String(i).padStart(3, '0'); if (!dir.machineByName(n)) return n; } return ''; })();
          const name = h('input', { type: 'text', value: next }), os = h('select', null, OSES.map((o) => h('option', { value: o }, o))), ip = h('input', { type: 'text', placeholder: t('automatic') });
          dialog({ title: t('Add a PC'), width: 440, body: h('div', null, h('div', { class: 'form' }, field(t('Computer name'), name), field(t('Operating system'), os), field(t('IPv4 address'), ip)), h('p', { class: 'hint' }, t('The new PC starts in a workgroup and powered on. Sign in with the local account, then join it to the domain.'))), buttons: [{ label: t('Add'), primary: true, onClick: (api) => {
            try { const m = dir.addMachine({ name: name.value, os: os.value, ip: ip.value.trim() || undefined }); sel = m.id; } catch (e) { api.error(e.message); return false; }
          } }, { label: t('Cancel'), cancel: true }] });
        }
        function addMany() {
          const prefix = h('input', { type: 'text', value: 'LAB-' }), start = h('input', { type: 'text', value: '1' }), count = h('input', { type: 'text', value: '5' }), os = h('select', null, OSES.map((o) => h('option', { value: o }, o)));
          dialog({ title: t('Add several PCs'), width: 440, body: h('div', { class: 'form' }, field(t('Name prefix'), prefix), field(t('First number'), start), field(t('How many (1-50)'), count), field(t('Operating system'), os)), buttons: [{ label: t('Add'), primary: true, onClick: (api) => {
            const n = Number(count.value), s = Number(start.value);
            if (!(n >= 1 && n <= 50) || !(s >= 0)) { api.error(t('Enter a count from 1 to 50 and a valid first number.')); return false; }
            try { for (let i = 0; i < n; i++) dir.addMachine({ name: prefix.value + String(s + i).padStart(2, '0'), os: os.value }); } catch (e) { api.error(e.message); return false; }
          } }, { label: t('Cancel'), cancel: true }] });
        }
        function sample() {
          const ous = dir.data.ous.slice().sort((a, b) => a.name.localeCompare(b.name));
          const cnt = h('input', { type: 'text', value: '10' });
          const ou = h('select', null, ous.map((o) => h('option', { value: o.dn }, o.name)), h('option', { value: dir.DN_USERS }, 'Users (container)'));
          const pw = h('input', { type: 'text', value: 'Welcome@2026' });
          dialog({ title: t('Create sample users'), width: 440, body: h('div', null, h('div', { class: 'form' }, field(t('How many (1-100)'), cnt), field(t('Put them in'), ou), field(t('Initial password'), pw)), h('p', { class: 'hint' }, t('Accounts are enabled and use the password policy, so a weak password is refused.'))), buttons: [{ label: t('Create'), primary: true, onClick: (api) => {
            const n = Number(cnt.value);
            if (!(n >= 1 && n <= 100)) { api.error(t('Enter a number from 1 to 100.')); return false; }
            try { const made = dir.generateUsers(n, ou.value, pw.value); alertBox(t('{n} users were created.', { n: made.length }), t('Lab Builder')); } catch (e) { api.error(e.message); return false; }
          } }, { label: t('Cancel'), cancel: true }] });
        }
        function render() {
          tabs.textContent = '';
          [['pcs', t('Computers')], ['users', t('Users')]].forEach(([id, label]) => tabs.appendChild(h('button', { type: 'button', role: 'tab', class: tab === id ? 'on' : '', onclick: () => { tab = id; render(); } }, label)));
          body.textContent = '';
          body.appendChild(tabs);
          if (tab === 'pcs') {
            const m = sel && dir.data.machines.find((x) => x.id === sel);
            const bar = h('div', { class: 'tools' },
              h('button', { class: 'tb', onclick: addPc }, h('span', { html: Lab.icons.plus, style: 'display:contents' }), t('Add PC...')),
              h('button', { class: 'tb', onclick: addMany }, h('span', { html: Lab.icons.plus, style: 'display:contents' }), t('Add several...')),
              h('span', { class: 'sep' }),
              h('button', { class: 'tb', disabled: !m, onclick: () => { try { dir.setPower(m, !m.online); } catch (e) { alertBox(e.message); } } }, h('span', { html: Lab.icons.power, style: 'display:contents' }), m && m.online ? t('Power off') : t('Power on')),
              h('button', { class: 'tb', disabled: !m || m.isDC, onclick: () => confirmBox(t('Remove {n} from the lab? Its computer account stays in Active Directory until you delete it.', { n: m.name }), () => { try { dir.removeMachine(m); sel = null; } catch (e) { alertBox(e.message); } }, t('Remove PC'), t('Remove')) }, h('span', { html: Lab.icons.cross, style: 'display:contents' }), t('Remove')));
            const tb = h('tbody');
            dir.data.machines.slice().sort((a, b) => (a.isDC === b.isDC ? a.name.localeCompare(b.name) : a.isDC ? -1 : 1)).forEach((x) => tb.appendChild(h('tr', { class: sel === x.id ? 'sel' : '', onclick: () => { sel = x.id; render(); } },
              h('td', null, h('span', { class: 'ci' }, h('span', { html: Lab.icons.computer, style: 'display:contents' }), x.name)), h('td', null, x.os), h('td', null, x.ip), h('td', null, x.online ? t('On') : t('Off')), h('td', null, x.joined ? D.name : t('Workgroup')), h('td', null, x.loggedOn || '-'))));
            body.append(bar, h('div', { class: 'bt-wrap' }, h('table', { class: 'grid-list' }, h('thead', null, h('tr', null, [t('Name'), t('Operating system'), t('IPv4 address'), t('Power'), t('Member of'), t('Signed in')].map((c) => h('th', null, c)))), tb)));
          } else {
            body.appendChild(h('div', { class: 'panel' }, h('h2', null, t('Sample users')), h('p', { class: 'fine' }, t('Fill the domain with realistic accounts to practice on: bulk disabling, moving between OUs, group membership, reports.')), h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: sample }, t('Create sample users...')))));
          }
        }
        unsub = dir.on(() => { if (alive) render(); });
        render();
      },
    });
  }

  Lab.apps.deleted = deletedObjects;
  Lab.apps.policy = policy;
  Lab.apps.builder = builder;
})(typeof globalThis !== 'undefined' ? globalThis : window);
