/* PC sign-in, PC session window, change password, and System Properties (join/leave domain). */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, dialog, alert: alertBox, field } = Lab.ui;
  const dir = Lab.dir;
  const D = dir.domain;
  const pwBox = () => h('input', { type: 'password', autocomplete: 'off' });
  const kv = (rows) => h('div', { class: 'kv' }, rows.map(([k, v]) => h('div', null, h('span', { class: 'k' }, k), h('span', null, v))));

  const fullUser = (m) => (!m.loggedOn ? '-' : !m.joined || m.loggedOn === D.localAdmin ? m.name + '\\' + m.loggedOn : D.netbios + '\\' + m.loggedOn);
  const userObj = (m) => (m.loggedOn && m.joined && m.loggedOn !== D.localAdmin ? dir.resolve(m.loggedOn, ['user']) : null);
  const isLocalAdmin = (m) => m.isDC || m.loggedOn === D.localAdmin || (userObj(m) && dir.isAdmin(userObj(m)));

  function changePassword(u, o) {
    o = o || {};
    const old = pwBox(), n1 = pwBox(), n2 = pwBox();
    if (o.old != null) old.value = o.old;
    const rows = [];
    if (o.old == null) rows.push(field(t('Old password'), old));
    rows.push(field(t('New password'), n1), field(t('Confirm password'), n2));
    dialog({ title: o.title || t('Change password'), width: 420, body: h('div', null, o.intro ? h('p', { style: 'margin:0 0 10px' }, o.intro) : null, h('div', { class: 'form' }, rows)), buttons: [{ label: t('OK'), primary: true, onClick: (api) => {
      if (n1.value !== n2.value) { api.error(t('The passwords do not match.')); return false; }
      try { dir.changePassword(u, old.value, n1.value); } catch (e) { api.error(e.message); return false; }
      if (o.onDone) o.onDone(n1.value);
    } }, { label: t('Cancel'), cancel: true }] });
  }

  function signIn(m) {
    if (!m.online) { alertBox(t('This computer is powered off. Power it on in Lab Network first.')); return; }
    const user = h('input', { type: 'text', autocomplete: 'off', placeholder: m.joined ? 'CORP\\username' : D.localAdmin, spellcheck: 'false' });
    const pw = pwBox();
    const hint = m.joined ? t('Domain accounts: CORP\\username. For the local administrator use .\\{u}', { u: D.localAdmin }) : t('This PC is in a workgroup. Local account: {u} with password {p}', { u: D.localAdmin, p: D.localAdminPwd });
    const body = h('div', { class: 'signin' }, h('div', { class: 'av', html: Lab.icons.user }), h('div', null,
      h('p', { style: 'margin:0 0 10px;font-size:15px' }, m.name), h('div', { class: 'form', style: 'grid-template-columns:1fr' }, user, pw), h('p', { class: 'hint', style: 'margin:8px 0 0' }, hint)));
    const finish = (r) => { Lab.apps.session(m); };
    dialog({ title: t('Sign in to {name}', { name: m.name }), width: 460, body, buttons: [{ label: t('Sign in'), primary: true, onClick: (api) => {
      const r = dir.signIn(m, user.value, pw.value);
      if (r.ok) { finish(r); return; }
      if (r.code === 'pwdexpired') {
        api.close();
        changePassword(r.user, { old: pw.value, title: t('Change password'), intro: r.message, onDone: (np) => {
          const r2 = dir.signIn(m, user.value, np);
          if (r2.ok) finish(r2); else alertBox(r2.message);
        } });
        return false;
      }
      api.error(r.message);
      pw.value = '';
      return false;
    } }, { label: t('Cancel'), cancel: true }] });
  }

  function credentials(title, intro, needed, cb) {
    const user = h('input', { type: 'text', autocomplete: 'off', placeholder: 'CORP\\Administrator', spellcheck: 'false' });
    const pw = pwBox();
    dialog({ title, width: 440, body: h('div', null, h('p', { style: 'margin:0 0 10px' }, intro), h('div', { class: 'form' }, field(t('User name'), user), field(t('Password'), pw))), buttons: [{ label: t('OK'), primary: true, onClick: (api) => {
      if (needed && !user.value.trim()) { api.error(t('Enter a user name.')); return false; }
      try { cb(user.value.trim(), pw.value); } catch (e) { api.error(e.message); return false; }
    } }, { label: t('Cancel'), cancel: true }] });
  }

  function restartNow(m) {
    dir.signOut(m);
  }
  function afterChange(m, msg) {
    dialog({ title: t('Computer Name/Domain Changes'), width: 440, noError: true, body: h('p', { style: 'margin:0;line-height:1.45' }, msg + ' ' + t('You must restart your computer to apply these changes.')), buttons: [{ label: t('Restart now'), primary: true, onClick: () => restartNow(m) }, { label: t('Restart later'), cancel: true }] });
  }

  function systemProperties(m, asUser) {
    const memberOf = () => (m.joined ? t('Domain: {d}', { d: D.name }) : t('Workgroup: WORKGROUP'));
    const state = h('div');
    const draw = () => { state.textContent = ''; state.appendChild(kv([[t('Computer name'), m.name], [t('Full computer name'), m.joined ? m.name.toLowerCase() + '.' + D.name : m.name], [t('Member of'), memberOf()], [t('Operating system'), m.os]])); };
    draw();
    dialog({ title: t('System Properties'), width: 480, noError: true, body: h('div', null, state, h('p', { class: 'hint' }, t('To rename this computer or change its domain or workgroup, click Change.'))), buttons: [
      { label: t('Change...'), keep: true, onClick: () => { change(m, draw, asUser); return false; } }, { label: t('Close'), cancel: true }] });
  }
  function change(m, redraw, asUser) {
    if (!(asUser ? dir.isLocalAdminOn(m, asUser) : isLocalAdmin(m))) { alertBox(t('You must be an administrator of this computer to change these settings.')); return; }
    const dom = h('input', { type: 'radio', name: 'mem', checked: m.joined }), wg = h('input', { type: 'radio', name: 'mem', checked: !m.joined });
    const domName = h('input', { type: 'text', value: D.name, spellcheck: 'false' });
    const ou = h('input', { type: 'text', placeholder: 'OU=Workstations,DC=corp,DC=local', spellcheck: 'false' });
    dialog({ title: t('Computer Name/Domain Changes'), width: 480, body: h('div', null, h('p', { style: 'margin:0 0 10px' }, t('Computer name: {n}', { n: m.name })), h('div', { class: 'form' },
      h('label', { class: 'chk span2' }, dom, t('Domain')), field(t('Domain name'), domName), field(t('OU path (optional)'), ou), h('label', { class: 'chk span2' }, wg, t('Workgroup: WORKGROUP')))), buttons: [{ label: t('OK'), primary: true, onClick: (api) => {
      if (dom.checked && !m.joined) {
        credentials(t('Windows Security'), t('Enter the name and password of an account with permission to join the domain.'), true, (u, p) => {
          dir.joinDomain(m, { domain: domName.value.trim(), user: u, password: p, ou: ou.value.trim() || undefined });
          redraw();
          afterChange(m, t('Welcome to the {d} domain.', { d: D.name }));
        });
      } else if (wg.checked && m.joined) {
        credentials(t('Windows Security'), t('Enter the name and password of a domain account to disable the computer account (optional).'), false, (u, p) => {
          dir.leaveDomain(m, u ? { user: u, password: p } : {});
          redraw();
          afterChange(m, t('You are now a member of the workgroup WORKGROUP.'));
        });
      }
    } }, { label: t('Cancel'), cancel: true }] });
  }

  function session(m) {
    if (m.isDC) { Lab.apps.servermanager(); return; }
    if (!m.loggedOn) { signIn(m); return; }
    let unsub = null;
    Lab.wm.open({
      id: 'sess-' + m.id, singleton: true, title: m.name + ' - ' + fullUser(m), icon: Lab.icons.computer, w: 640, h: 440, x: 180, y: 40,
      onClose: () => unsub && unsub(),
      build(win) {
        const root = h('div', { class: 'session' });
        win.body.appendChild(root);
        const render = () => {
          if (!m.online || !m.loggedOn) { Lab.wm.close(win.id); return; }
          Lab.wm.setTitle(win.id, m.name + ' - ' + fullUser(m));
          const u = userObj(m);
          root.textContent = '';
          const cf = dir.cfg(m);
          if (cf.consoleDisc) {
            const act = cf.sessions.filter((x) => x.state === 'Active');
            root.append(h('h2', null, t('This PC is locked')),
              h('p', { class: 'note' }, act.length ? t('{u} is connected to this PC with Remote Desktop. Your session stays disconnected until they disconnect.', { u: act[0].user }) : t('Your session was disconnected by a remote connection. Reconnect to continue where you left off.')),
              h('div', { class: 'acts' }, h('button', { class: 'btn primary', disabled: act.length > 0, onclick: () => { try { dir.reconnectConsole(m); } catch (e) { alertBox(e.message); } } }, t('Reconnect')), h('button', { class: 'btn', onclick: () => dir.signOut(m) }, t('Sign out'))));
            return;
          }
          const rows = [[t('Signed in as'), fullUser(m)], [t('Computer name'), m.name], [t('Member of'), m.joined ? t('Domain: {d}', { d: D.name }) : t('Workgroup: WORKGROUP')], [t('IPv4 address'), m.ip], [t('Operating system'), m.os]];
          if (u) { const pe = dir.pwdExpiresAt(u); rows.push([t('Password'), pe ? t('Expires on {d}', { d: Lab.fmtDate(pe, false) }) : t('Never expires')]); }
          root.append(h('h2', null, t('Welcome, {u}', { u: m.loggedOn })), kv(rows));
          if (m.joined && dir.trustBroken(m)) root.appendChild(h('p', { class: 'note' }, t('This computer cannot reach the domain: its computer account is disabled or missing. Domain accounts cannot sign in until the secure channel is repaired.')));
          root.appendChild(h('div', { class: 'acts' },
            h('button', { class: 'btn primary', onclick: () => Lab.apps.terminal(m, 'cmd') }, t('Command Prompt')),
            h('button', { class: 'btn', onclick: () => Lab.apps.terminal(m, 'ps') }, t('Windows PowerShell')),
            u ? h('button', { class: 'btn', onclick: () => changePassword(u, { title: t('Change password') }) }, t('Change password...')) : null,
            h('button', { class: 'btn', onclick: () => systemProperties(m) }, t('System properties...')),
            h('button', { class: 'btn', onclick: () => Lab.apps.rdp(m) }, t('Remote Desktop Connection')),
            h('button', { class: 'btn', onclick: () => Lab.apps.rdpSettings(m) }, t('Remote Desktop settings...')),
            h('button', { class: 'btn', onclick: () => Lab.apps.firewall(m) }, t('Windows Defender Firewall...')),
            h('button', { class: 'btn', onclick: () => Lab.apps.sessions(m) }, t('Remote sessions...')),
            h('button', { class: 'btn', onclick: () => { dir.signOut(m); } }, t('Sign out'))));
        };
        unsub = dir.on(render);
        render();
      },
    });
  }

  Lab.apps.signIn = signIn;
  Lab.apps.session = session;
  Lab.apps.changePassword = changePassword;
  Lab.apps.systemProperties = systemProperties;
})(typeof globalThis !== 'undefined' ? globalThis : window);
