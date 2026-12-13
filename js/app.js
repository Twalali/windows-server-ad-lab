/* Boot: desktop, taskbar, start menu. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, confirm: confirmBox, alert: alertBox } = Lab.ui;

  const dc = () => Lab.dir.dcMachine();
  const APPS = [
    { id: 'sm', label: () => t('Server Manager'), icon: 'server', desk: true, run: () => Lab.apps.servermanager() },
    { id: 'guide', label: () => t('Lab Guide'), icon: 'guide', desk: true, run: () => Lab.apps.guide() },
    { id: 'aduc', label: () => t('Active Directory Users and Computers'), short: () => t('AD Users and Computers'), icon: 'domain', desk: true, run: () => Lab.apps.aduc() },
    { id: 'cmd', label: () => t('Command Prompt'), icon: 'cmd', desk: true, run: () => Lab.apps.terminal(dc(), 'cmd') },
    { id: 'ps', label: () => t('Windows PowerShell'), icon: 'ps', desk: true, run: () => Lab.apps.terminal(dc(), 'ps') },
    { id: 'evv', label: () => t('Event Viewer'), icon: 'log', desk: true, run: () => Lab.apps.eventviewer() },
    { id: 'net', label: () => t('Lab Network'), icon: 'network', desk: true, run: () => Lab.apps.network() },
    { id: 'lab', label: () => t('Lab Builder'), icon: 'builder', desk: true, run: () => Lab.apps.builder() },
    { id: 'rdc', label: () => t('Remote Desktop Connection'), icon: 'rdp', run: () => Lab.apps.rdp(dc()) },
    { id: 'rds', label: () => t('Remote Sessions'), icon: 'rdp', run: () => Lab.apps.sessions(dc()) },
    { id: 'fw', label: () => t('Windows Defender Firewall'), icon: 'firewall', run: () => Lab.apps.firewall(dc()) },
    { id: 'bin', label: () => t('Deleted Objects'), icon: 'bin', run: () => Lab.apps.deleted() },
    { id: 'pol', label: () => t('Default Domain Policy'), icon: 'policy', run: () => Lab.apps.policy() },
  ];

  function boot() {
    Lab.dir.init();
    const desk = document.getElementById('desktop');
    const icons = h('div', { id: 'icons' });
    APPS.filter((a) => a.desk).forEach((a) => icons.appendChild(h('button', { class: 'dicon', type: 'button', onclick: a.run, 'aria-label': a.label() },
      h('span', { class: 'ic', html: Lab.icons[a.icon] }), h('span', { class: 'lb' }, (a.short || a.label)()))));
    desk.appendChild(icons);

    const startBtn = document.getElementById('start-btn');
    const menu = document.getElementById('start-menu');
    APPS.forEach((a) => menu.appendChild(h('button', { type: 'button', onclick: () => { closeStart(); a.run(); } }, h('span', { html: Lab.icons[a.icon], style: 'display:contents' }), a.label())));
    menu.appendChild(h('hr'));
    menu.appendChild(h('button', { type: 'button', onclick: () => { closeStart(); confirmBox(t('Reset the lab to its original state? All users, groups, OUs, computers, PCs and files you created or changed will be lost.'), () => { Lab.wm.closeAll(); Lab.dir.reset(); Lab.apps.servermanager(); }, t('Reset lab'), t('Reset')); } }, h('span', { html: Lab.icons.reset, style: 'display:contents' }), t('Reset lab')));
    menu.appendChild(h('button', { type: 'button', onclick: () => { closeStart(); alertBox(t('Windows Server practice lab. A browser simulation of a Windows Server domain for learning Active Directory, PowerShell and CMD. It is a learning tool, not real Windows.'), t('About')); } }, h('span', { html: Lab.icons.props, style: 'display:contents' }), t('About')));
    function closeStart() { menu.classList.remove('on'); startBtn.classList.remove('on'); }
    startBtn.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('on'); startBtn.classList.toggle('on'); });
    document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target) && e.target !== startBtn && !startBtn.contains(e.target)) closeStart(); });

    const clock = document.getElementById('tray');
    const tick = () => { const n = new Date(); clock.innerHTML = ''; clock.append(h('div', null, n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), h('br'), n.toLocaleDateString())); };
    tick(); setInterval(tick, 15000);

    Lab.apps.servermanager();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof globalThis !== 'undefined' ? globalThis : window);
