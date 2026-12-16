/* Active Directory Users and Computers (GUI). */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, dialog, alert: alertBox, confirm: confirmBox, menu, field, tabs, typeLabel, iconOf } = Lab.ui;
  const dir = Lab.dir;
  const D = dir.domain;
  const lc = (s) => String(s == null ? '' : s).toLowerCase();
  const byName = (a, b) => lc(a.name).localeCompare(lc(b.name));

  const chk = (label, checked, id) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!checked, id }), label);
  const txt = (v, ro) => h('input', { type: 'text', value: v == null ? '' : v, readOnly: !!ro });

  /* ---------- object picker ---------- */
  function pick(o) {
    const kinds = o.kinds || ['user', 'group', 'computer'];
    const picked = new Set();
    const list = h('div', { class: 'listbox', style: 'max-height:260px' });
    const q = h('input', { type: 'text', placeholder: t('Type part of a name'), 'aria-label': t('Search') });
    function draw() {
      list.textContent = '';
      const s = lc(q.value);
      const items = dir.all().filter((x) => kinds.includes(x.kind) && !(o.exclude || []).includes(x.id) && (!s || lc(x.name).includes(s) || lc(x.sam).includes(s))).sort(byName).slice(0, 200);
      if (!items.length) list.appendChild(h('div', { class: 'empty' }, t('No matching objects.')));
      items.forEach((x) => {
        const row = h('div', { class: 'row' + (picked.has(x.id) ? ' sel' : ''), onclick: (e) => {
          if (!o.multi || !(e.ctrlKey || e.metaKey)) picked.clear();
          if (picked.has(x.id)) picked.delete(x.id); else picked.add(x.id);
          draw();
        } }, h('span', { html: iconOf(x), style: 'display:contents' }), h('span', null, x.name), h('span', { class: 'hint', style: 'margin-left:auto' }, typeLabel(x)));
        row.addEventListener('dblclick', () => { picked.clear(); picked.add(x.id); ok.el.click(); });
        list.appendChild(row);
      });
    }
    q.addEventListener('input', draw);
    const ok = { label: t('OK'), primary: true, onClick: (api) => {
      if (!picked.size) { api.error(t('Select at least one object.')); return false; }
      try { o.onPick(Array.from(picked).map((id) => dir.byId(id))); } catch (e) { api.error(e.message); return false; }
    } };
    dialog({ title: o.title || t('Select objects'), width: 460, body: h('div', null, h('p', { style: 'margin:0 0 8px' }, o.multi ? t('Click to select. Hold Ctrl to select several.') : t('Click to select one object.')), q, h('div', { style: 'height:8px' }), list), buttons: [ok, { label: t('Cancel'), cancel: true }] });
    draw();
  }

  /* ---------- container chooser (for Move) ---------- */
  function chooseContainer(title, current, onPick) {
    let chosen = null;
    const box = h('div', { class: 'listbox', style: 'max-height:280px' });
    function node(c, depth) {
      const row = h('div', { class: 'row' + (chosen === c.dn ? ' sel' : ''), style: 'padding-left:' + (8 + depth * 18) + 'px', onclick: () => { chosen = c.dn; draw(); } }, h('span', { html: iconOf(c), style: 'display:contents' }), c.name);
      box.appendChild(row);
      treeKids(c.dn).forEach((k) => node(k, depth + 1));
    }
    function draw() { box.textContent = ''; node({ kind: 'domain', dn: D.dn, name: D.name }, 0); }
    draw();
    dialog({ title, width: 420, body: h('div', null, h('p', { style: 'margin:0 0 8px' }, t('Move object into this container:')), box), buttons: [{ label: t('OK'), primary: true, onClick: (api) => {
      if (!chosen) { api.error(t('Select a destination container.')); return false; }
      try { onPick(chosen); } catch (e) { api.error(e.message); return false; }
    } }, { label: t('Cancel'), cancel: true }] });
  }

  function treeKids(dn) {
    if (lc(dn) === lc(D.dn)) {
      const kids = [{ kind: 'container', dn: dir.DN_COMPUTERS, name: 'Computers' }, { kind: 'container', dn: dir.DN_USERS, name: 'Users' }].concat(dir.childContainers(D.dn));
      return kids.sort(byName);
    }
    return dir.childContainers(dn);
  }

  /* ---------- create dialogs ---------- */
  function newUser(containerDn, done) {
    const first = txt(''), last = txt(''), full = txt(''), sam = txt('');
    const pw = h('input', { type: 'password', autocomplete: 'new-password' }), pw2 = h('input', { type: 'password', autocomplete: 'new-password' });
    let fullTouched = false, samTouched = false;
    const sync = () => {
      if (!fullTouched) full.value = [first.value.trim(), last.value.trim()].filter(Boolean).join(' ');
      if (!samTouched) sam.value = ((first.value.trim()[0] || '') + last.value.trim().replace(/\s+/g, '')).toLowerCase().slice(0, 20);
    };
    first.addEventListener('input', sync); last.addEventListener('input', sync);
    full.addEventListener('input', () => (fullTouched = true));
    sam.addEventListener('input', () => (samTouched = true));
    const must = chk(t('User must change password at next logon'), true), never = chk(t('Password never expires'), false), dis = chk(t('Account is disabled'), false);
    const body = h('div', null,
      h('p', { class: 'hint', style: 'margin:0 0 10px' }, t('Create in:') + ' ' + containerDn),
      h('div', { class: 'form' }, field(t('First name'), first), field(t('Last name'), last), field(t('Full name'), full),
        field(t('User logon name'), h('div', { class: 'suffix' }, sam, h('span', null, '@' + D.name))),
        field(t('Password'), pw), field(t('Confirm password'), pw2),
        h('div', { class: 'span2' }, must), h('div', { class: 'span2' }, never), h('div', { class: 'span2' }, dis)));
    dialog({ title: t('New Object - User'), width: 480, body, buttons: [{ label: t('Create'), primary: true, onClick: (api) => {
      if (pw.value !== pw2.value) { api.error(t('The passwords do not match.')); return false; }
      try {
        const m = must.querySelector('input').checked;
        dir.createUser({ given: first.value, surname: last.value, name: full.value, sam: sam.value, container: containerDn, password: pw.value || null, enabled: !dis.querySelector('input').checked && !!pw.value, changePwd: m, neverExpires: never.querySelector('input').checked });
        if (done) done();
      } catch (e) { api.error(e.message); return false; }
    } }, { label: t('Cancel'), cancel: true }] });
  }
  function newGroup(containerDn, done) {
    const name = txt(''), desc = txt('');
    const scope = h('select', null, h('option', { value: 'Global' }, t('Global')), h('option', { value: 'DomainLocal' }, t('Domain local')), h('option', { value: 'Universal' }, t('Universal')));
    const cat = h('select', null, h('option', { value: 'Security' }, t('Security')), h('option', { value: 'Distribution' }, t('Distribution')));
    dialog({ title: t('New Object - Group'), width: 440, body: h('div', null, h('p', { class: 'hint', style: 'margin:0 0 10px' }, t('Create in:') + ' ' + containerDn), h('div', { class: 'form' }, field(t('Group name'), name), field(t('Description'), desc), field(t('Group scope'), scope), field(t('Group type'), cat))), buttons: [{ label: t('Create'), primary: true, onClick: (api) => {
      try { dir.createGroup({ name: name.value, scope: scope.value, category: cat.value, container: containerDn, description: desc.value }); if (done) done(); } catch (e) { api.error(e.message); return false; }
    } }, { label: t('Cancel'), cancel: true }] });
  }
  function newOU(parentDn, done) {
    const name = txt(''), desc = txt('');
    const prot = chk(t('Protect container from accidental deletion'), true);
    dialog({ title: t('New Object - Organizational Unit'), width: 440, body: h('div', null, h('p', { class: 'hint', style: 'margin:0 0 10px' }, t('Create in:') + ' ' + parentDn), h('div', { class: 'form' }, field(t('Name'), name), field(t('Description'), desc), h('div', { class: 'span2' }, prot))), buttons: [{ label: t('Create'), primary: true, onClick: (api) => {
      try { dir.createOU({ name: name.value, parent: parentDn, description: desc.value, protected: prot.querySelector('input').checked }); if (done) done(); } catch (e) { api.error(e.message); return false; }
    } }, { label: t('Cancel'), cancel: true }] });
  }
  function newComputer(containerDn, done) {
    const name = txt(''), desc = txt('');
    dialog({ title: t('New Object - Computer'), width: 440, body: h('div', null, h('p', { class: 'hint', style: 'margin:0 0 10px' }, t('Create in:') + ' ' + containerDn), h('div', { class: 'form' }, field(t('Computer name'), name), field(t('Description'), desc)), h('p', { class: 'hint' }, t('This creates the computer account only. A PC gets its account automatically when it joins the domain.'))), buttons: [{ label: t('Create'), primary: true, onClick: (api) => {
      try { dir.createComputer({ name: name.value, description: desc.value, container: containerDn }); if (done) done(); } catch (e) { api.error(e.message); return false; }
    } }, { label: t('Cancel'), cancel: true }] });
  }
  function resetPassword(u) {
    const pw = h('input', { type: 'password', autocomplete: 'new-password' }), pw2 = h('input', { type: 'password', autocomplete: 'new-password' });
    const must = chk(t('User must change password at next logon'), true), unlock = chk(t('Unlock the user\'s account'), u.locked);
    dialog({ title: t('Reset Password') + ' - ' + u.name, width: 440, body: h('div', { class: 'form' }, field(t('New password'), pw), field(t('Confirm password'), pw2), h('div', { class: 'span2' }, must), h('div', { class: 'span2' }, unlock)), buttons: [{ label: t('OK'), primary: true, onClick: (api) => {
      if (pw.value !== pw2.value) { api.error(t('The passwords do not match.')); return false; }
      try { dir.setPassword(u, pw.value, { mustChange: must.querySelector('input').checked, unlock: unlock.querySelector('input').checked }); } catch (e) { api.error(e.message); return false; }
      alertBox(t('The password for {name} has been changed.', { name: u.name }));
    } }, { label: t('Cancel'), cancel: true }] });
  }

  /* ---------- properties ---------- */
  function memberList(getItems, opts) {
    const box = h('div', { class: 'listbox' });
    let selId = null;
    const draw = () => {
      box.textContent = '';
      const items = getItems();
      if (!items.length) box.appendChild(h('div', { class: 'empty' }, t('None')));
      items.forEach((x) => box.appendChild(h('div', { class: 'row' + (selId === x.id ? ' sel' : ''), onclick: () => { selId = x.id; draw(); } }, h('span', { html: iconOf(x), style: 'display:contents' }), x.name, h('span', { class: 'hint', style: 'margin-left:auto' }, typeLabel(x)))));
    };
    draw();
    const add = h('button', { class: 'btn small', type: 'button', onclick: () => opts.add(draw) }, t('Add...'));
    const rem = h('button', { class: 'btn small', type: 'button', onclick: () => { const o = selId && dir.byId(selId); if (!o) return; try { opts.remove(o); selId = null; draw(); } catch (e) { alertBox(e.message); } } }, t('Remove'));
    return { el: h('div', null, box, h('div', { class: 'mini-actions' }, add, rem)), draw };
  }
  function memberOfTab(o) {
    return memberList(() => dir.explicitGroupsOf(o).sort(byName), {
      add: (redraw) => pick({ kinds: ['group'], multi: true, title: t('Select groups'), exclude: dir.explicitGroupsOf(o).map((g) => g.id).concat(o.kind === 'group' ? [o.id] : []), onPick: (gs) => { gs.forEach((g) => dir.addMember(g, o)); redraw(); } }),
      remove: (g) => dir.removeMember(g, o),
    });
  }

  function properties(o, done) {
    if (o.kind === 'user') return userProps(o, done);
    if (o.kind === 'group') return groupProps(o, done);
    if (o.kind === 'computer') return computerProps(o, done);
    if (o.kind === 'ou') return ouProps(o, done);
  }
  function propDialog(title, o, body, collect, done) {
    const apply = (api) => {
      try { collect(); if (done) done(); return true; } catch (e) { api.error(e.message); return false; }
    };
    dialog({ title, width: 520, body, buttons: [
      { label: t('OK'), primary: true, onClick: (api) => apply(api) },
      { label: t('Cancel'), cancel: true },
      { label: t('Apply'), keep: true, onClick: (api) => { if (apply(api)) api.error(''); return false; } },
    ] });
  }
  function userProps(u, done) {
    const given = txt(u.given), sur = txt(u.surname), disp = txt(u.display), desc = txt(u.description), office = txt(u.office), mail = txt(u.email);
    const title = txt(u.title), dept = txt(u.department);
    const upn = txt(u.upn), sam = txt(u.sam);
    const dis = chk(t('Account is disabled'), !u.enabled), lock = chk(t('Account is locked out'), u.locked), never = chk(t('Password never expires'), u.neverExpires), must = chk(t('User must change password at next logon'), u.mustChange);
    const lockIn = lock.querySelector('input');
    if (!u.locked) lockIn.disabled = true;
    const mo = memberOfTab(u);
    const expIn = h('input', { type: 'date', value: u.accountExpires ? u.accountExpires.slice(0, 10) : '' });
    const pe = dir.pwdExpiresAt(u);
    const body = tabs([
      { label: t('General'), body: h('div', { class: 'form' }, field(t('First name'), given), field(t('Last name'), sur), field(t('Display name'), disp), field(t('Description'), desc), field(t('Office'), office), field(t('E-mail'), mail)) },
      { label: t('Organization'), body: h('div', { class: 'form' }, field(t('Job title'), title), field(t('Department'), dept), field(t('Manager'), txt('', true))) },
      { label: t('Account'), body: h('div', { class: 'form' }, field(t('User logon name'), upn), field(t('Logon name (pre-Windows 2000)'), sam), field(t('Account expires'), expIn), field(t('Password expires'), txt(pe ? Lab.fmtDate(pe) : t('Never'), true)), field(t('Last logon'), txt(u.lastLogon ? Lab.fmtDate(u.lastLogon) : t('Never'), true)), h('div', { class: 'span2' }, dis), h('div', { class: 'span2' }, lock), h('div', { class: 'span2' }, never), h('div', { class: 'span2' }, must)) },
      { label: t('Member Of'), body: mo.el },
    ]);
    propDialog(t('Properties') + ' - ' + u.name, u, body, () => {
      dir.update(u, { given: given.value, surname: sur.value, display: disp.value, description: desc.value, office: office.value, email: mail.value, title: title.value, department: dept.value, upn: upn.value, sam: sam.value, enabled: !dis.querySelector('input').checked, locked: lockIn.checked, neverExpires: never.querySelector('input').checked, mustChange: must.querySelector('input').checked, accountExpires: expIn.value ? new Date(expIn.value + 'T23:59:59').toISOString() : null });
    }, done);
  }
  function groupProps(g, done) {
    const desc = txt(g.description), sam = txt(g.sam, g.builtin);
    const scope = h('select', null, h('option', { value: 'Global' }, t('Global')), h('option', { value: 'DomainLocal' }, t('Domain local')), h('option', { value: 'Universal' }, t('Universal')));
    scope.value = g.scope;
    const cat = h('select', null, h('option', { value: 'Security' }, t('Security')), h('option', { value: 'Distribution' }, t('Distribution')));
    cat.value = g.category;
    if (g.builtin) { scope.disabled = true; cat.disabled = true; }
    const members = memberList(() => dir.membersOf(g, false).sort(byName), {
      add: (redraw) => pick({ kinds: ['user', 'group', 'computer'], multi: true, title: t('Select members'), exclude: g.members.concat([g.id]), onPick: (ms) => { ms.forEach((m) => dir.addMember(g, m)); redraw(); } }),
      remove: (m) => dir.removeMember(g, m),
    });
    const mo = memberOfTab(g);
    const body = tabs([
      { label: t('General'), body: h('div', { class: 'form' }, field(t('Group name'), txt(g.name, true)), field(t('Logon name (pre-Windows 2000)'), sam), field(t('Description'), desc), field(t('Group scope'), scope), field(t('Group type'), cat)) },
      { label: t('Members'), body: members.el },
      { label: t('Member Of'), body: mo.el },
    ]);
    propDialog(t('Properties') + ' - ' + g.name, g, body, () => {
      const ch = { description: desc.value };
      if (!g.builtin) { ch.sam = sam.value; ch.scope = scope.value; ch.category = cat.value; }
      dir.update(g, ch);
    }, done);
  }
  function computerProps(c, done) {
    const m = dir.machineOf(c);
    const desc = txt(c.description);
    const en = chk(t('Account is enabled'), c.enabled);
    const mo = memberOfTab(c);
    const body = tabs([
      { label: t('General'), body: h('div', { class: 'form' }, field(t('Computer name'), txt(c.name, true)), field(t('DNS name'), txt(c.name.toLowerCase() + '.' + D.name, true)), field(t('Operating system'), txt(m ? m.os : '-', true)), field(t('IPv4 address'), txt(m ? m.ip : '-', true)), field(t('MAC address'), txt(m ? m.mac : '-', true)), field(t('Status'), txt(m ? (m.online ? t('Online') : t('Offline')) : t('No computer is joined to this account'), true)), field(t('Description'), desc), h('div', { class: 'span2' }, en)) },
      { label: t('Member Of'), body: mo.el },
    ]);
    propDialog(t('Properties') + ' - ' + c.name, c, body, () => dir.update(c, { description: desc.value, enabled: en.querySelector('input').checked }), done);
  }
  function ouProps(o, done) {
    const desc = txt(o.description);
    const prot = chk(t('Protect object from accidental deletion'), o.protected);
    const body = h('div', { class: 'form' }, field(t('Name'), txt(o.name, true)), field(t('Description'), desc), field(t('Distinguished name'), txt(o.dn, true)), h('div', { class: 'span2' }, prot));
    propDialog(t('Properties') + ' - ' + o.name, o, body, () => dir.update(o, { description: desc.value, protected: prot.querySelector('input').checked }), done);
  }

  /* ---------- main window ---------- */
  function open() {
    const state = { dn: D.dn, sel: new Set(), last: -1, expanded: new Set([lc(D.dn)]), q: '', rows: [] };
    let unsub = null;
    let alive = true;
    Lab.wm.open({
      id: 'aduc', singleton: true, title: t('Active Directory Users and Computers'), icon: Lab.icons.domain, w: 960, h: 580, x: 140, y: 20,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const tree = h('div', { class: 'tree', role: 'tree', 'aria-label': t('Containers') });
        const listpane = h('div', { class: 'listpane', tabindex: '0' });
        const status = h('div', { class: 'statusbar', role: 'status' });
        const search = h('input', { type: 'search', placeholder: t('Find in this container'), 'aria-label': t('Find') });
        const tb = {};
        const mk = (key, icon, label, fn) => (tb[key] = h('button', { class: 'tb', type: 'button', onclick: fn, html: undefined }, h('span', { html: Lab.icons[icon], style: 'display:contents' }), label));
        const refresh = () => { draw(); };
        const container = () => dir.getContainer(state.dn) || { kind: 'domain', dn: D.dn, name: D.name };
        const canNewOU = () => container().kind !== 'container';
        const selObjs = () => Array.from(state.sel).map((id) => dir.byId(id)).filter(Boolean);

        const toolbar = h('div', { class: 'tools', role: 'toolbar' },
          mk('nu', 'user', t('New user'), () => newUser(state.dn, refresh)),
          mk('ng', 'group', t('New group'), () => newGroup(state.dn === D.dn ? dir.DN_USERS : state.dn, refresh)),
          mk('nc', 'computer', t('New computer'), () => newComputer(state.dn, refresh)),
          mk('no', 'ou', t('New OU'), () => newOU(state.dn, () => { state.expanded.add(lc(state.dn)); refresh(); })),
          h('span', { class: 'sep' }),
          mk('del', 'cross', t('Delete'), () => del()),
          mk('mv', 'move', t('Move...'), () => move()),
          mk('pw', 'key', t('Reset password...'), () => { const o = selObjs()[0]; if (o && o.kind === 'user') resetPassword(o); }),
          mk('en', 'enable', t('Enable'), () => setEnabled(true)),
          mk('di', 'disable', t('Disable'), () => setEnabled(false)),
          mk('pr', 'props', t('Properties'), () => { const o = selObjs()[0]; if (o) properties(o, refresh); }),
          mk('rf', 'refresh', t('Refresh'), refresh), search);
        win.body.appendChild(h('div', { class: 'aduc' }, toolbar, h('div', { class: 'aduc-main' }, tree, listpane), status));

        function del() {
          const objs = selObjs();
          if (!objs.length) return;
          const msg = objs.length === 1 ? t('Are you sure you want to delete {name}?', { name: objs[0].name }) : t('Are you sure you want to delete the {n} selected objects?', { n: objs.length });
          confirmBox(msg + (dir.data.features.recycleBin ? '' : '\n\n' + t('The Recycle Bin is not enabled, so this cannot be undone.')), () => {
            const errs = [];
            objs.forEach((o) => {
              try { dir.remove(o); } catch (e) {
                if (e.code === 'NotLeaf') confirmBox(t('{name} contains other objects. Delete it and everything inside it?', { name: o.name }), () => { try { dir.remove(o, { recursive: true }); state.sel.clear(); refresh(); } catch (e2) { alertBox(delMsg(o, e2)); } });
                else errs.push(delMsg(o, e));
              }
            });
            state.sel.clear();
            refresh();
            if (errs.length) alertBox(errs.join('\n\n'));
          }, t('Active Directory Domain Services'));
        }
        function delMsg(o, e) {
          if (e.code === 'Access') return o.kind === 'ou' && o.protected ? t('You do not have sufficient privileges to delete {name}, or this object is protected from accidental deletion. Clear the protection in its Properties, then try again.', { name: o.name }) : t('You do not have sufficient privileges to delete {name}.', { name: o.name });
          return e.message;
        }
        function move() {
          const objs = selObjs();
          if (!objs.length) return;
          chooseContainer(t('Move'), state.dn, (target) => { objs.forEach((o) => dir.move(o, target)); state.sel.clear(); refresh(); });
        }
        function setEnabled(v) {
          const errs = [];
          selObjs().filter((o) => o.kind === 'user' || o.kind === 'computer').forEach((o) => { try { dir.update(o, { enabled: v }); } catch (e) { errs.push(o.name + ': ' + e.message); } });
          refresh();
          if (errs.length) alertBox(errs.join('\n'));
        }

        function rowsFor() {
          const s = lc(state.q.trim());
          if (s) {
            const all = [].concat(dir.data.ous, dir.data.users, dir.data.groups, dir.data.computers).filter((o) => lc(o.name).includes(s) || lc(o.sam).includes(s) || lc(o.description).includes(s));
            return { rows: all.sort(byName), search: true };
          }
          const kids = dir.childContainers(state.dn);
          if (lc(state.dn) === lc(D.dn)) {
            const extra = [{ kind: 'container', dn: dir.DN_COMPUTERS, name: 'Computers', description: 'Default container for upgraded computer accounts', id: 'ct-c' }, { kind: 'container', dn: dir.DN_USERS, name: 'Users', description: 'Default container for upgraded user accounts', id: 'ct-u' }];
            return { rows: kids.concat(extra).sort(byName).concat(dir.objectsIn(state.dn).sort(byName)) };
          }
          return { rows: kids.concat(dir.objectsIn(state.dn).sort(byName)) };
        }
        function draw() {
          if (!dir.getContainer(state.dn)) state.dn = D.dn;
          /* tree */
          tree.textContent = '';
          const addNode = (c, depth) => {
            const kids = treeKids(c.dn);
            const open = state.expanded.has(lc(c.dn));
            const row = h('div', { class: 'tn' + (lc(state.dn) === lc(c.dn) ? ' sel' : ''), role: 'treeitem', 'aria-expanded': kids.length ? String(open) : null, style: 'padding-left:' + (6 + depth * 16) + 'px', onclick: () => { state.dn = c.dn; state.sel.clear(); state.q = ''; search.value = ''; draw(); } },
              h('span', { class: 'tg' + (open ? ' open' : ''), onclick: (e) => { e.stopPropagation(); if (open) state.expanded.delete(lc(c.dn)); else state.expanded.add(lc(c.dn)); draw(); } }, kids.length ? h('i') : null),
              h('span', { html: iconOf(c), style: 'display:contents' }), c.name);
            tree.appendChild(row);
            if (open) kids.forEach((k) => addNode(k, depth + 1));
          };
          addNode({ kind: 'domain', dn: D.dn, name: D.name }, 0);
          /* list */
          const { rows, search: isSearch } = rowsFor();
          state.rows = rows;
          listpane.textContent = '';
          if (!rows.length) listpane.appendChild(h('div', { class: 'empty' }, isSearch ? t('No objects match your search.') : t('There are no items to show in this container.')));
          else {
            const tbody = h('tbody');
            rows.forEach((o, i) => {
              const id = o.id;
              const tr = h('tr', { class: (state.sel.has(id) ? 'sel' : '') + ((o.kind === 'user' || o.kind === 'computer') && !o.enabled ? ' dis' : ''), 'data-id': id },
                h('td', null, h('span', { class: 'ci' }, h('span', { html: iconOf(o), style: 'display:contents' }), o.name)),
                h('td', null, typeLabel(o)),
                h('td', null, isSearch ? (o.kind === 'ou' ? dir.parentDn(o) : o.container || '') : o.description || ''));
              tr.addEventListener('click', (e) => {
                if (e.shiftKey && state.last >= 0) { state.sel.clear(); const [a, b] = [Math.min(state.last, i), Math.max(state.last, i)]; rows.slice(a, b + 1).forEach((r) => state.sel.add(r.id)); }
                else if (e.ctrlKey || e.metaKey) { state.sel.has(id) ? state.sel.delete(id) : state.sel.add(id); state.last = i; }
                else { state.sel.clear(); state.sel.add(id); state.last = i; }
                draw();
              });
              tr.addEventListener('dblclick', () => {
                if (o.kind === 'ou' || o.kind === 'container') { state.dn = o.dn; state.expanded.add(lc(dir.parentDn(o.kind === 'container' ? { kind: 'ou', dn: o.dn } : o))); state.q = ''; search.value = ''; state.sel.clear(); draw(); }
                else properties(o, refresh);
              });
              tr.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!state.sel.has(id)) { state.sel.clear(); state.sel.add(id); state.last = i; draw(); } ctx(e.clientX, e.clientY); });
              tbody.appendChild(tr);
            });
            listpane.appendChild(h('table', { class: 'grid-list' }, h('thead', null, h('tr', null, h('th', null, t('Name')), h('th', null, t('Type')), h('th', null, isSearch ? t('Location') : t('Description')))), tbody));
          }
          /* toolbar state */
          const sel = Array.from(state.sel).map((id) => dir.byId(id)).filter(Boolean);
          const real = sel.filter((o) => o.kind !== 'container');
          const c = container();
          tb.nu.disabled = c.kind === 'domain' ? false : false;
          tb.no.disabled = !canNewOU();
          tb.del.disabled = !real.length;
          tb.mv.disabled = !real.length;
          tb.pw.disabled = !(real.length === 1 && real[0].kind === 'user');
          tb.en.disabled = !real.some((o) => o.kind === 'user' || o.kind === 'computer');
          tb.di.disabled = tb.en.disabled;
          tb.pr.disabled = !real.length;
          status.textContent = real.length ? t('{n} selected', { n: real.length }) + ' - ' + real.map((o) => o.name).slice(0, 3).join(', ') + (real.length > 3 ? '...' : '') : t('{n} objects', { n: rows.length }) + ' - ' + (isSearch ? t('search results') : c.dn);
        }
        function ctx(x, y) {
          const objs = selObjs().filter((o) => o.kind !== 'container');
          const one = objs.length === 1 ? objs[0] : null;
          menu(x, y, [
            { label: t('New user...'), run: () => newUser(state.dn, refresh) },
            { label: t('New group...'), run: () => newGroup(state.dn === D.dn ? dir.DN_USERS : state.dn, refresh) },
            { label: t('New computer...'), run: () => newComputer(state.dn, refresh) },
            { label: t('New organizational unit...'), disabled: !canNewOU(), run: () => newOU(state.dn, refresh) }, '-',
            { label: t('Move...'), disabled: !objs.length, run: move },
            { label: t('Reset password...'), disabled: !(one && one.kind === 'user'), run: () => resetPassword(one) },
            { label: t('Enable account'), disabled: !objs.some((o) => o.kind !== 'group' && o.kind !== 'ou'), run: () => setEnabled(true) },
            { label: t('Disable account'), disabled: !objs.some((o) => o.kind !== 'group' && o.kind !== 'ou'), run: () => setEnabled(false) }, '-',
            { label: t('Delete'), disabled: !objs.length, run: del },
            { label: t('Properties'), disabled: !one, run: () => properties(one, refresh) },
          ]);
        }
        listpane.addEventListener('contextmenu', (e) => { if (e.target === listpane || !e.target.closest('tr')) { e.preventDefault(); state.sel.clear(); draw(); ctx(e.clientX, e.clientY); } });
        listpane.addEventListener('keydown', (e) => {
          if (e.key === 'Delete') del();
          else if (e.key === 'Enter') { const o = selObjs()[0]; if (o && o.kind !== 'ou' && o.kind !== 'container') properties(o, refresh); }
          else if (e.key === 'F5') { e.preventDefault(); refresh(); }
        });
        search.addEventListener('input', () => { state.q = search.value; state.sel.clear(); draw(); });
        unsub = dir.on(() => { if (alive) draw(); });
        draw();
      },
    });
  }

  Lab.apps.aduc = open;
  Lab.apps.pick = pick;
})(typeof globalThis !== 'undefined' ? globalThis : window);
