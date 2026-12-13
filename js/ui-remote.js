/* Remote Desktop Connection, RDP session window, Remote Sessions manager,
   Remote Desktop settings, and Windows Defender Firewall. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, dialog, alert: alertBox, confirm: confirmBox, field } = Lab.ui;
  const dir = Lab.dir;
  const D = dir.domain;
  const lc = (s) => String(s == null ? '' : s).toLowerCase();
  const pwBox = () => h('input', { type: 'password', autocomplete: 'off' });
  const kv = (rows) => h('div', { class: 'kv' }, rows.map(([k, v]) => h('div', null, h('span', { class: 'k' }, k), h('span', null, v))));
  const actorOn = (m) => (m.isDC ? 'Administrator' : m.loggedOn);
  const isAdminOn = (m) => dir.isLocalAdminOn(m, actorOn(m));
  const needAdmin = (m) => {
    if (isAdminOn(m)) return true;
    alertBox(t('You must be an administrator of {pc} to change these settings.', { pc: m.name }));
    return false;
  };
  const fullName = (m, sam) => (lc(sam) === lc(D.localAdmin) || !m.joined ? m.name + '\\' + sam : D.netbios + '\\' + sam);

  /* ---------------- Remote Desktop Connection (mstsc) ---------------- */
  function rdc(from, preset) {
    if (!from.online) { alertBox(t('This computer is powered off.')); return; }
    if (!from.isDC && !from.loggedOn) { alertBox(t('Sign in to {name} first.', { name: from.name })); return; }
    Lab.wm.open({
      id: 'rdc-' + from.id, singleton: true, title: t('Remote Desktop Connection') + ' - ' + from.name, icon: Lab.icons.rdp, w: 520, h: 300, x: 220, y: 90,
      build(win) {
        const comp = h('input', { type: 'text', value: preset || '', placeholder: 'PC-001', spellcheck: 'false', 'aria-label': t('Computer') });
        const defUser = from.isDC ? 'CORP\\Administrator' : from.joined && from.loggedOn !== D.localAdmin ? 'CORP\\' + from.loggedOn : '';
        const user = h('input', { type: 'text', value: defUser, placeholder: 'CORP\\username', spellcheck: 'false', 'aria-label': t('User name') });
        win.body.appendChild(h('div', { class: 'panel' }, h('h2', null, t('Remote Desktop Connection')),
          h('p', { class: 'fine' }, t('Type the name or IP address of the computer you want to connect to. You will be asked for a password.')),
          h('div', { class: 'form' }, field(t('Computer'), comp), field(t('User name'), user)),
          h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { if (!comp.value.trim()) { alertBox(t('Enter the name of the computer.')); return; } ask(from, comp.value.trim(), user.value.trim()); } }, t('Connect')))));
        setTimeout(() => comp.focus(), 0);
      },
    });
  }
  function ask(from, computer, userDefault) {
    const user = h('input', { type: 'text', value: userDefault, spellcheck: 'false' });
    const pw = pwBox();
    dialog({ title: t('Windows Security'), width: 440, noError: true, body: h('div', null, h('p', { style: 'margin:0 0 10px' }, t('Enter your credentials. These credentials will be used to connect to {c}.', { c: computer })), h('div', { class: 'form' }, field(t('User name'), user), field(t('Password'), pw))), buttons: [{ label: t('OK'), primary: true, onClick: () => { setTimeout(() => connect(from, computer, user.value.trim(), pw.value, false), 0); } }, { label: t('Cancel'), cancel: true }] });
  }
  function connect(from, computer, user, pwd, force) {
    const r = dir.rdpConnect(from, computer, user, pwd, { force });
    if (r.ok) { session(r.target, r.session, from); return; }
    if (r.code === 'confirm') { confirmBox(r.message + '\n\n' + t('Do you want to continue?'), () => connect(from, computer, user, pwd, true), t('Remote Desktop Connection'), t('Yes')); return; }
    if (r.code === 'badcreds') { alertBox(t('Your credentials did not work. The credentials that were used to connect to {c} did not work. Please enter new credentials.', { c: computer }), t('Windows Security')); return; }
    alertBox(r.message, t('Remote Desktop Connection'));
  }

  /* ---------------- the connected remote session ---------------- */
  function session(target, sess, from) {
    let unsub = null;
    let mine = false;
    Lab.wm.open({
      id: 'rdpw-' + target.id + '-' + sess.id, singleton: true, title: target.name + ' - ' + t('Remote Desktop Connection'), icon: Lab.icons.rdp, w: 700, h: 460, x: 190, y: 40,
      onClose: () => unsub && unsub(),
      build(win) {
        const root = h('div', { class: 'session' });
        win.body.appendChild(root);
        const render = () => {
          const s = dir.cfg(target).sessions.find((x) => x.id === sess.id);
          if (!target.online || !s || s.state === 'Disc') {
            const msg = !s ? t('You were signed off.') : t('The remote session was disconnected.');
            Lab.wm.close(win.id);
            if (!mine) alertBox(t('Your Remote Desktop Services session has ended.') + ' ' + msg, t('Remote Desktop Connection'));
            return;
          }
          const admin = dir.isLocalAdminOn(target, s.user);
          root.textContent = '';
          root.append(h('h2', null, t('Connected to {pc}', { pc: target.name })),
            kv([[t('Signed in as'), fullName(target, s.user)], [t('Computer name'), target.name], [t('Operating system'), target.os], [t('IPv4 address'), target.ip], [t('Session'), 'ID ' + s.id + ' (' + s.name + ')'], [t('Connected from'), s.from]]),
            h('div', { class: 'acts' },
              h('button', { class: 'btn primary', onclick: () => Lab.apps.terminal(target, 'cmd', s.user) }, t('Command Prompt')),
              h('button', { class: 'btn', onclick: () => Lab.apps.terminal(target, 'ps', s.user) }, t('Windows PowerShell')),
              admin ? h('button', { class: 'btn', onclick: () => rdpSettings(target, s.user) }, t('Remote Desktop settings...')) : null,
              admin ? h('button', { class: 'btn', onclick: () => firewall(target, s.user) }, t('Windows Defender Firewall...')) : null,
              admin ? h('button', { class: 'btn', onclick: () => sessions(target) }, t('Remote sessions...')) : null,
              h('button', { class: 'btn', onclick: () => { mine = true; try { dir.disconnectSession(target, s.id); } catch (e) { alertBox(e.message); } } }, t('Disconnect')),
              h('button', { class: 'btn', onclick: () => { mine = true; try { dir.logoffSession(target, s.id); } catch (e) { alertBox(e.message); } } }, t('Sign out'))));
        };
        unsub = dir.on(render);
        render();
      },
    });
  }

  /* ---------------- Remote Sessions (Task Manager, Users tab) ---------------- */
  function sessions(preset) {
    let unsub = null;
    const st = { machine: preset ? preset.name : D.dcName, sel: null };
    Lab.wm.open({
      id: 'rds', singleton: true, title: t('Remote Sessions'), icon: Lab.icons.rdp, w: 820, h: 400, x: 170, y: 60,
      onClose: () => unsub && unsub(),
      build(win) {
        const comp = h('select', { 'aria-label': t('Computer') });
        const list = h('div', { class: 'listpane', style: 'flex:1;overflow:auto;background:#fff' });
        const status = h('div', { class: 'statusbar', role: 'status' });
        const disc = h('button', { class: 'tb', type: 'button', onclick: () => act('disc') }, h('span', { html: Lab.icons.disable, style: 'display:contents' }), t('Disconnect'));
        const off = h('button', { class: 'tb', type: 'button', onclick: () => act('off') }, h('span', { html: Lab.icons.cross, style: 'display:contents' }), t('Sign off'));
        win.body.appendChild(h('div', { class: 'aduc' }, h('div', { class: 'tools' }, h('label', { class: 'hint' }, t('Computer') + ': '), comp, h('span', { class: 'sep' }), disc, off, h('button', { class: 'tb', type: 'button', onclick: () => draw() }, h('span', { html: Lab.icons.refresh, style: 'display:contents' }), t('Refresh'))), list, status));
        comp.addEventListener('change', () => { st.machine = comp.value; st.sel = null; draw(); });
        function act(kind) {
          const m = dir.machineByName(st.machine);
          if (!m || st.sel == null) return;
          try { if (kind === 'disc') dir.disconnectSession(m, st.sel); else dir.logoffSession(m, st.sel); st.sel = null; } catch (e) { alertBox(e.message, t('Remote Sessions')); }
        }
        function draw() {
          comp.textContent = '';
          dir.data.machines.filter((m) => m.online).forEach((m) => comp.appendChild(h('option', { value: m.name }, m.name + (m.isDC ? ' (DC)' : ''))));
          comp.value = st.machine;
          const m = dir.machineByName(st.machine);
          const rows = m && m.online ? dir.sessionsOf(m) : [];
          list.textContent = '';
          if (!rows.length) list.appendChild(h('div', { class: 'empty' }, t('No users are signed in to this computer.')));
          else {
            const tb = h('tbody');
            rows.forEach((s) => tb.appendChild(h('tr', { class: st.sel === s.id ? 'sel' : '', onclick: () => { st.sel = s.id; draw(); } },
              h('td', null, fullName(m, s.user)), h('td', null, s.name), h('td', null, String(s.id)), h('td', null, s.state === 'Active' ? t('Active') : t('Disconnected')), h('td', null, s.from || '-'), h('td', null, Lab.fmtDate(s.start)))));
            list.appendChild(h('table', { class: 'grid-list' }, h('thead', null, h('tr', null, [t('User'), t('Session'), t('ID'), t('Status'), t('Connected from'), t('Logon time')].map((c) => h('th', null, c)))), tb));
          }
          disc.disabled = off.disabled = st.sel == null;
          status.textContent = t('{n} sessions on {pc}', { n: rows.length, pc: st.machine });
        }
        unsub = dir.on(() => { if (Lab.wm.wins.has('rds')) draw(); });
        draw();
      },
    });
  }

  /* ---------------- Remote Desktop settings (System Properties > Remote) ---------------- */
  function rdpSettings(m, asUser) {
    if (!(asUser ? dir.isLocalAdminOn(m, asUser) : needAdmin(m))) { if (asUser) alertBox(t('You must be an administrator of {pc} to change these settings.', { pc: m.name })); return; }
    const c = dir.cfg(m);
    const allow = h('input', { type: 'checkbox', checked: c.rdp.enabled });
    const nla = h('input', { type: 'checkbox', checked: c.rdp.nla });
    const box = h('div', { class: 'listbox' });
    let sel = null;
    const drawUsers = () => {
      box.textContent = '';
      const list = dir.localGroupList(m, 'Remote Desktop Users').members;
      if (!list.length) box.appendChild(h('div', { class: 'empty' }, t('No users have been added.')));
      list.forEach((u) => box.appendChild(h('div', { class: 'row' + (sel === u.name ? ' sel' : ''), onclick: () => { sel = u.name; drawUsers(); } }, u.name)));
    };
    drawUsers();
    const addBtn = h('button', { class: 'btn small', type: 'button', onclick: () => {
      if (!m.joined && !m.isDC) { alertBox(t('This PC is not joined to the domain, so only local accounts exist here.')); return; }
      Lab.apps.pick({ kinds: ['user', 'group'], multi: true, title: t('Select users or groups'), exclude: [], onPick: (os) => { os.forEach((o) => dir.addLocalMember(m, 'Remote Desktop Users', 'CORP\\' + (o.sam || o.name))); drawUsers(); } });
    } }, t('Add...'));
    const remBtn = h('button', { class: 'btn small', type: 'button', onclick: () => { if (!sel) return; try { dir.removeLocalMember(m, 'Remote Desktop Users', sel); sel = null; drawUsers(); } catch (e) { alertBox(e.message); } } }, t('Remove'));
    dialog({ title: t('System Properties - Remote') + ' - ' + m.name, width: 540, body: h('div', null,
      h('p', { style: 'margin:0 0 8px;font-weight:600' }, t('Remote Desktop')),
      h('label', { class: 'chk' }, allow, t('Allow remote connections to this computer')),
      h('label', { class: 'chk', style: 'margin:8px 0 0' }, nla, t('Allow connections only from computers running Remote Desktop with Network Level Authentication (recommended)')),
      h('p', { class: 'hint', style: 'margin:12px 0 6px' }, t('Administrators can always connect. These users can also connect:')), box, h('div', { class: 'mini-actions' }, addBtn, remBtn),
      h('p', { class: 'hint', style: 'margin-top:10px' }, t('Turning Remote Desktop on also opens the Remote Desktop rules in Windows Defender Firewall.'))), buttons: [{ label: t('OK'), primary: true, onClick: () => { dir.setRdp(m, allow.checked, nla.checked, true); } }, { label: t('Cancel'), cancel: true }] });
  }

  /* ---------------- Windows Defender Firewall with Advanced Security ---------------- */
  function firewall(m, asUser) {
    let unsub = null;
    const st = { sel: null, group: '', q: '' };
    const canChange = () => {
      const ok = asUser ? dir.isLocalAdminOn(m, asUser) : isAdminOn(m);
      if (!ok) alertBox(t('You must be an administrator of {pc} to change the firewall.', { pc: m.name }));
      return ok;
    };
    Lab.wm.open({
      id: 'fw-' + m.id, singleton: true, title: t('Windows Defender Firewall with Advanced Security') + ' - ' + m.name, icon: Lab.icons.firewall, w: 960, h: 560, x: 130, y: 20,
      onClose: () => unsub && unsub(),
      build(win) {
        const profs = h('div', { class: 'note good', style: 'display:flex;gap:18px;flex-wrap:wrap;align-items:center;margin:0' });
        const grp = h('select', { 'aria-label': t('Group') });
        const q = h('input', { type: 'search', placeholder: t('Find a rule'), 'aria-label': t('Find') });
        const list = h('div', { class: 'listpane', style: 'flex:1;overflow:auto;background:#fff' });
        const status = h('div', { class: 'statusbar', role: 'status' });
        const btn = (icon, label, fn) => h('button', { class: 'tb', type: 'button', onclick: fn }, h('span', { html: Lab.icons[icon], style: 'display:contents' }), label);
        const setSel = (on) => { const r = st.sel && dir.cfg(m).fw.rules.find((x) => x.name === st.sel); if (!r || !canChange()) return; dir.fwSetRule(m, r.name, on); };
        win.body.appendChild(h('div', { class: 'aduc' }, profs,
          h('div', { class: 'tools' }, h('label', { class: 'hint' }, t('Inbound Rules') + ': '), grp, btn('enable', t('Enable rule'), () => setSel(true)), btn('disable', t('Disable rule'), () => setSel(false)),
            btn('plus', t('New Rule...'), () => { if (canChange()) newRule(); }),
            btn('cross', t('Delete rule'), () => { const r = st.sel; if (!r || !canChange()) return; confirmBox(t('Delete the rule {n}?', { n: r }), () => { try { dir.fwRemoveRule(m, r); st.sel = null; } catch (e) { alertBox(e.message); } }, t('Delete Rule'), t('Delete')); }), q),
          list, status));
        grp.addEventListener('change', () => { st.group = grp.value; draw(); });
        q.addEventListener('input', () => { st.q = q.value; draw(); });
        function newRule() {
          const name = h('input', { type: 'text', placeholder: 'Allow RDP' });
          const proto = h('select', null, h('option', { value: 'TCP' }, 'TCP'), h('option', { value: 'UDP' }, 'UDP'));
          const port = h('input', { type: 'text', value: '3389', placeholder: '3389, 80,443 or 5000-5100' });
          const action = h('select', null, h('option', { value: 'Allow' }, t('Allow the connection')), h('option', { value: 'Block' }, t('Block the connection')));
          const chk = ['Domain', 'Private', 'Public'].map((p) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: true, value: p }), p));
          dialog({ title: t('New Inbound Rule'), width: 480, body: h('div', { class: 'form' }, field(t('Name'), name), field(t('Protocol'), proto), field(t('Local port'), port), field(t('Action'), action), field(t('Profiles'), h('div', { class: 'radios' }, chk))), buttons: [{ label: t('Finish'), primary: true, onClick: (api) => {
            const on = chk.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
            if (!on.length) { api.error(t('Select at least one profile.')); return false; }
            try { dir.fwAddRule(m, { name: name.value.trim(), proto: proto.value, port: port.value.trim() || 'Any', action: action.value, profile: on.length === 3 ? 'Any' : on.join(',') }); st.sel = name.value.trim(); } catch (e) { api.error(e.message); return false; }
          } }, { label: t('Cancel'), cancel: true }] });
        }
        function draw() {
          const f = dir.cfg(m).fw;
          const active = dir.fwProfile(m);
          profs.textContent = '';
          Object.keys(f.profiles).forEach((p) => {
            const cb = h('input', { type: 'checkbox', checked: f.profiles[p], onchange: () => { if (!canChange()) { cb.checked = f.profiles[p]; return; } dir.fwSetProfile(m, p, cb.checked); } });
            profs.appendChild(h('label', { class: 'chk' }, cb, p + ' ' + t('profile') + (p === active ? ' (' + t('active') + ')' : '') + ': ' + (f.profiles[p] ? t('On') : t('Off'))));
          });
          const groups = Array.from(new Set(f.rules.map((r) => r.group).filter(Boolean))).sort();
          grp.textContent = '';
          grp.appendChild(h('option', { value: '' }, t('All groups')));
          groups.forEach((g) => grp.appendChild(h('option', { value: g }, g)));
          grp.value = st.group;
          let rows = f.rules.slice();
          if (st.group) rows = rows.filter((r) => r.group === st.group);
          if (st.q) rows = rows.filter((r) => lc(r.name).includes(lc(st.q)));
          list.textContent = '';
          if (!rows.length) list.appendChild(h('div', { class: 'empty' }, t('No rules match.')));
          else {
            const tb = h('tbody');
            rows.forEach((r) => tb.appendChild(h('tr', { class: st.sel === r.name ? 'sel' : '', onclick: () => { st.sel = r.name; draw(); } },
              h('td', null, r.name), h('td', null, r.group), h('td', null, r.profile === 'Any' ? 'All' : r.profile), h('td', null, r.enabled ? t('Yes') : t('No')), h('td', null, r.action === 'Allow' ? t('Allow') : t('Block')), h('td', null, r.proto), h('td', null, r.port))));
            list.appendChild(h('table', { class: 'grid-list' }, h('thead', null, h('tr', null, [t('Name'), t('Group'), t('Profile'), t('Enabled'), t('Action'), t('Protocol'), t('Local port')].map((c) => h('th', null, c)))), tb));
          }
          status.textContent = t('{n} inbound rules', { n: rows.length }) + ' - ' + t('Inbound connections that do not match a rule are blocked.');
        }
        unsub = dir.on(() => { if (Lab.wm.wins.has('fw-' + m.id)) draw(); });
        draw();
      },
    });
  }

  Lab.apps.rdp = rdc;
  Lab.apps.rdpSession = session;
  Lab.apps.sessions = sessions;
  Lab.apps.rdpSettings = rdpSettings;
  Lab.apps.firewall = firewall;
})(typeof globalThis !== 'undefined' ? globalThis : window);
