/* Lab Network: the 35+ workstations and the domain controller. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, alert: alertBox } = Lab.ui;
  const dir = Lab.dir;
  const D = dir.domain;

  function open() {
    let unsub = null;
    let alive = true;
    let selId = null;
    Lab.wm.open({
      id: 'net', singleton: true, title: t('Lab Network'), icon: Lab.icons.network, w: 940, h: 560, x: 150, y: 30,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const left = h('div', { class: 'net-left' });
        const right = h('div', { class: 'net-right' });
        win.body.appendChild(h('div', { class: 'net' }, left, right));
        function render() {
          const ms = dir.data.machines.slice().sort((a, b) => (a.isDC === b.isDC ? a.name.localeCompare(b.name) : a.isDC ? -1 : 1));
          left.textContent = '';
          left.appendChild(h('p', { class: 'net-info' }, t('Network {net} - gateway {gw} - DNS {dns}. Click a computer to see details.', { net: '192.168.10.0/24', gw: D.gateway, dns: D.dcIp })));
          const grid = h('div', { class: 'pcs' });
          ms.forEach((c) => grid.appendChild(h('button', { class: 'pc' + (c.online ? '' : ' off') + (c.isDC ? ' dc' : '') + (selId === c.id ? ' sel' : ''), type: 'button', onclick: () => { selId = c.id; render(); } },
            h('span', { class: 'dot', title: c.online ? t('Online') : t('Offline') }), h('b', null, c.name), h('small', null, c.ip),
            h('small', null, !c.online ? t('Powered off') : c.loggedOn || t('No user signed in')), !c.joined && !c.isDC ? h('small', { class: 'tag' }, t('Workgroup')) : null)));
          left.appendChild(grid);
          const c = selId && dir.data.machines.find((x) => x.id === selId);
          right.textContent = '';
          if (!c) { right.appendChild(h('p', { class: 'hint' }, t('Select a computer to see its details, sign in, and open a terminal on it.'))); return; }
          const ad = dir.adOf(c);
          const ou = ad ? dir.getContainer(ad.container) : null;
          const acct = !c.joined && !c.isDC ? t('None (workgroup)') : !ad ? t('Missing') : ad.enabled ? t('Enabled') : t('Disabled');
          right.append(h('h2', null, c.name),
            h('div', { class: 'kv' }, [[t('Status'), c.online ? t('Online') : t('Offline')], [t('IPv4'), c.ip], [t('MAC'), c.mac], [t('System'), c.os], [t('Member of'), c.joined ? D.name : t('Workgroup')], [t('Signed in'), c.loggedOn || '-'], [t('Container'), ou ? ou.name : '-'], [t('Account'), acct], [t('Remote Desktop'), dir.cfg(c).rdp.enabled ? t('Enabled') : t('Disabled')]].map(([k, v]) => h('div', null, h('span', { class: 'k' }, k), h('span', null, v)))),
            h('div', { class: 'acts' },
              c.isDC ? null : c.loggedOn
                ? h('button', { class: 'btn primary', onclick: () => Lab.apps.session(c) }, t('Open session'))
                : h('button', { class: 'btn primary', disabled: !c.online, onclick: () => Lab.apps.signIn(c) }, t('Sign in...')),
              h('button', { class: 'btn', disabled: !c.online || (!c.isDC && !c.loggedOn), onclick: () => Lab.apps.terminal(c, 'cmd') }, t('Open Command Prompt')),
              h('button', { class: 'btn', disabled: !c.online || (!c.isDC && !c.loggedOn), onclick: () => Lab.apps.terminal(c, 'ps') }, t('Open PowerShell')),
              !c.isDC && c.loggedOn ? h('button', { class: 'btn', onclick: () => dir.signOut(c) }, t('Sign out')) : null,
              h('button', { class: 'btn', onclick: () => {
                try { dir.setPower(c, !c.online); } catch (e) { alertBox(e.message); }
              } }, c.online ? t('Power off') : t('Power on'))));
        }
        unsub = dir.on(() => { if (alive) render(); });
        render();
      },
    });
  }
  Lab.apps.network = open;
})(typeof globalThis !== 'undefined' ? globalThis : window);
