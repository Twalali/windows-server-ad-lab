/* Server Manager window. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, menu } = Lab.ui;
  const dir = Lab.dir;
  const D = dir.domain;

  function open() {
    let unsub = null;
    let alive = true;
    let page = 'dash';
    Lab.wm.open({
      id: 'sm', singleton: true, title: t('Server Manager'), icon: Lab.icons.server, w: 940, h: 560, x: 120, y: 14,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const nav = h('div', { class: 'sm-nav', role: 'navigation' });
        const main = h('div', { class: 'sm-main' });
        win.body.appendChild(h('div', { class: 'sm' }, nav, main));
        const pages = [
          ['dash', t('Dashboard'), true], ['local', t('Local Server'), true], ['adds', t('AD DS'), true],
          ['dns', t('DNS'), false], ['files', t('File and Storage Services'), false], ['dhcp', t('DHCP'), false], ['print', t('Print Services'), false],
        ];
        const kv = (rows) => h('div', { class: 'kv' }, rows.map(([k, v]) => h('div', null, h('span', { class: 'k' }, k), h('span', null, v))));
        const dc = () => dir.dcMachine();

        function head(title) {
          const tools = h('button', { class: 'btn small', type: 'button', onclick: (e) => {
            const r = e.currentTarget.getBoundingClientRect();
            menu(r.left, r.bottom + 2, [
              { label: t('Active Directory Users and Computers'), run: () => Lab.apps.aduc() },
              { label: t('Event Viewer'), run: () => Lab.apps.eventviewer() },
              { label: t('Group Policy: Default Domain Policy'), run: () => Lab.apps.policy() },
              { label: t('Active Directory Recycle Bin (Deleted Objects)'), run: () => Lab.apps.deleted() },
              { label: t('Remote Desktop Connection'), run: () => Lab.apps.rdp(dc()) },
              { label: t('Windows Defender Firewall with Advanced Security'), run: () => Lab.apps.firewall(dc()) },
              { label: t('Remote Sessions'), run: () => Lab.apps.sessions(dc()) },
              { label: t('Windows PowerShell'), run: () => Lab.apps.terminal(dc(), 'ps') },
              { label: t('Command Prompt'), run: () => Lab.apps.terminal(dc(), 'cmd') },
              { label: t('Lab Network'), run: () => Lab.apps.network() },
            ]);
          } }, t('Tools'));
          return h('div', { class: 'sm-head' }, h('h1', null, title), tools);
        }
        function render() {
          nav.textContent = '';
          pages.forEach(([id, label, on]) => nav.appendChild(h('button', { class: (page === id ? 'on ' : '') + (on ? '' : 'off'), onclick: () => { page = id; render(); } }, label)));
          main.textContent = '';
          const d = dir.data;
          if (page === 'dash') {
            main.append(head(t('Server Manager') + ' - ' + t('Dashboard')), h('div', { class: 'sm-body' },
              h('div', { class: 'welcome' }, h('h2', { style: 'margin:0;font-size:18px;font-weight:400' }, t('Welcome to your practice domain')),
                h('p', null, t('This lab simulates one domain controller ({dc}) and {n} workstations in the domain {dom}. Everything you change is saved in this browser.', { dc: D.dcName, n: d.machines.filter((m) => !m.isDC).length, dom: D.name })),
                h('div', { class: 'quick' },
                  h('button', { class: 'btn primary', onclick: () => Lab.apps.aduc() }, t('Open Active Directory Users and Computers')),
                  h('button', { class: 'btn', onclick: () => Lab.apps.guide() }, t('Open Lab Guide')),
                  h('button', { class: 'btn', onclick: () => Lab.apps.terminal(dc(), 'ps') }, t('Open PowerShell')),
                  h('button', { class: 'btn', onclick: () => Lab.apps.network() }, t('Open Lab Network')))),
              h('div', null, h('h2', null, t('Domain at a glance')), h('div', { class: 'stats' },
                [[d.users.length, t('User accounts')], [d.groups.length, t('Groups')], [d.computers.length, t('Computer accounts')], [d.ous.length, t('Organizational units')], [d.machines.filter((m) => m.online).length, t('Computers online')]].map(([n, l]) => h('div', { class: 'stat' }, h('b', null, n), h('span', null, l))))),
              h('div', null, h('h2', null, t('Roles and server groups')), h('div', { class: 'roles' },
                [[t('AD DS'), true, t('Manageable')], [t('DNS'), true, t('Manageable')], [t('File and Storage Services'), false, t('Not installed yet')], [t('DHCP'), false, t('Not installed yet')], [t('Print Services'), false, t('Not installed yet')]].map(([n, on, st]) =>
                  h('div', { class: 'role' + (on ? '' : ' off') }, h('h3', null, n), h('div', null, t('Servers: {n}', { n: on ? 1 : 0 })), h('div', { class: 'st' + (on ? ' good' : '') }, st)))))));
          } else if (page === 'local') {
            const c = dc();
            main.append(head(t('Local Server')), h('div', { class: 'sm-body' }, h('div', null, h('h2', null, t('Properties for {name}', { name: c.name })), kv([
              [t('Computer name'), c.name], [t('Domain'), D.name], [t('Remote management'), t('Enabled')],
              [t('Remote Desktop'), dir.cfg(c).rdp.enabled ? t('Enabled') : t('Disabled')], [t('Windows Defender Firewall'), t('Domain: On')], [t('IPv4 address'), c.ip + ' (static)'], [t('Default gateway'), D.gateway], [t('DNS server'), D.dcIp],
              [t('Operating system'), c.os], [t('Time zone'), '(UTC+02:00) Harare, Pretoria'],
            ])), h('div', { class: 'quick' }, h('button', { class: 'btn', onclick: () => Lab.apps.rdpSettings(c) }, t('Remote Desktop settings...')), h('button', { class: 'btn', onclick: () => Lab.apps.firewall(c) }, t('Windows Defender Firewall...')), h('button', { class: 'btn', onclick: () => Lab.apps.sessions(c) }, t('Remote sessions...')))));
          } else if (page === 'adds') {
            const c = dc();
            main.append(head(t('AD DS')), h('div', { class: 'sm-body' },
              h('div', null, h('h2', null, t('Domain controllers')), kv([[t('Server'), c.name + '.' + D.name], [t('IPv4 address'), c.ip], [t('Domain functional level'), 'Windows Server 2016'], [t('Forest functional level'), 'Windows Server 2016'], [t('Global catalog'), t('Yes')]])),
              h('div', null, h('h2', null, t('Manage')), h('div', { class: 'quick' }, h('button', { class: 'btn primary', onclick: () => Lab.apps.aduc() }, t('Active Directory Users and Computers'))))));
          } else {
            main.append(head(pages.find((p) => p[0] === page)[1]), h('div', { class: 'sm-body' }, h('div', { class: 'welcome' }, h('h2', { style: 'margin:0' }, t('This role is not installed yet')), h('p', null, t('It is planned for a later release of the lab. Active Directory, users, groups, OUs, computers and the terminals are available now.')))));
          }
        }
        unsub = dir.on(() => { if (alive) render(); });
        render();
      },
    });
  }
  Lab.apps.servermanager = open;
})(typeof globalThis !== 'undefined' ? globalThis : window);
