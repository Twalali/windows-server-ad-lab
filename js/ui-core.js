/* UI core: DOM helper, SVG icons, window manager, dialogs, menus. */
(function (G) {
  'use strict';
  const Lab = (G.Lab = G.Lab || {});
  const t = Lab.t;

  /* ---------- DOM helper ---------- */
  function h(tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (['value', 'checked', 'disabled', 'selected', 'readOnly'].includes(k)) el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (let i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) kid.forEach((k) => add(el, k));
    else if (kid instanceof Node) el.appendChild(kid);
    else el.appendChild(document.createTextNode(String(kid)));
  }
  const svg = (inner, vb) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + (vb || '0 0 16 16') + '" aria-hidden="true" focusable="false">' + inner + '</svg>';

  /* ---------- icons (flat shapes, no emoji) ---------- */
  Lab.icons = {
    user: svg('<circle cx="8" cy="5" r="3" fill="#1f78d1"/><path d="M2 14.5c0-3.4 2.6-5 6-5s6 1.6 6 5z" fill="#1f78d1"/>'),
    group: svg('<circle cx="5.5" cy="5.5" r="2.4" fill="#1f78d1"/><circle cx="11" cy="6" r="2.1" fill="#5aa6e8"/><path d="M1 13.5c0-2.8 2-4 4.5-4s4.5 1.2 4.5 4zM9.5 13.5c0-1.6-.5-2.8-1.4-3.5.8-.3 1.8-.5 2.9-.5 2.1 0 4 1 4 4z" fill="#1f78d1"/>'),
    computer: svg('<rect x="1.5" y="2.5" width="13" height="8.5" rx="1" fill="#3a4a5c"/><rect x="3" y="4" width="10" height="5.5" fill="#7cc4f5"/><rect x="6.5" y="11" width="3" height="2" fill="#3a4a5c"/><rect x="4" y="13" width="8" height="1.3" fill="#3a4a5c"/>'),
    ou: svg('<path d="M1 3.5h5l1.5 1.7H15v8H1z" fill="#e8b830"/><path d="M1 6.2h14v7H1z" fill="#f5cf55"/>'),
    container: svg('<path d="M1 3.5h5l1.5 1.7H15v8H1z" fill="#8a96a5"/><path d="M1 6.2h14v7H1z" fill="#a9b4c2"/>'),
    domain: svg('<circle cx="8" cy="8" r="6.3" fill="none" stroke="#1f78d1" stroke-width="1.4"/><ellipse cx="8" cy="8" rx="2.6" ry="6.3" fill="none" stroke="#1f78d1" stroke-width="1.2"/><path d="M1.7 8h12.6" stroke="#1f78d1" stroke-width="1.2"/>'),
    server: svg('<rect x="2" y="1.5" width="12" height="4" rx=".8" fill="#3a4a5c"/><rect x="2" y="6" width="12" height="4" rx=".8" fill="#4d6178"/><rect x="2" y="10.5" width="12" height="4" rx=".8" fill="#3a4a5c"/><circle cx="4.3" cy="3.5" r=".8" fill="#59d46a"/><circle cx="4.3" cy="8" r=".8" fill="#59d46a"/><circle cx="4.3" cy="12.5" r=".8" fill="#59d46a"/>'),
    cmd: svg('<rect x="1" y="2" width="14" height="12" rx="1" fill="#1c1c1c"/><path d="M3.5 5.5l2.6 2.3-2.6 2.3" fill="none" stroke="#e6e6e6" stroke-width="1.3"/><path d="M7.5 10.5h4" stroke="#e6e6e6" stroke-width="1.3"/>'),
    ps: svg('<rect x="1" y="2" width="14" height="12" rx="1" fill="#0d3a7a"/><path d="M3.5 5.5l2.6 2.3-2.6 2.3" fill="none" stroke="#fff" stroke-width="1.3"/><path d="M7.5 10.5h4" stroke="#fff" stroke-width="1.3"/>'),
    network: svg('<rect x="6" y="1.5" width="4" height="3.4" fill="#1f78d1"/><rect x="1" y="11" width="4" height="3.4" fill="#1f78d1"/><rect x="11" y="11" width="4" height="3.4" fill="#1f78d1"/><path d="M8 5v3M3 11V8h10v3" fill="none" stroke="#5b6470" stroke-width="1.2"/>'),
    plus: svg('<path d="M8 3v10M3 8h10" stroke="#107c10" stroke-width="1.8"/>'),
    cross: svg('<path d="M4 4l8 8M12 4l-8 8" stroke="#c42b1c" stroke-width="1.8"/>'),
    key: svg('<circle cx="5" cy="8" r="2.8" fill="none" stroke="#9d5d00" stroke-width="1.5"/><path d="M7.8 8H14M12 8v2.5M14 8v1.8" stroke="#9d5d00" stroke-width="1.5" fill="none"/>'),
    move: svg('<path d="M2 8h10M8.5 4.5L12 8l-3.5 3.5" fill="none" stroke="#1f78d1" stroke-width="1.6"/>'),
    props: svg('<rect x="2.5" y="1.5" width="11" height="13" fill="#fff" stroke="#5b6470"/><path d="M5 5h6M5 8h6M5 11h4" stroke="#5b6470"/>'),
    refresh: svg('<path d="M13 8a5 5 0 1 1-1.6-3.7" fill="none" stroke="#1f78d1" stroke-width="1.6"/><path d="M13.5 1.8v3.6H10" fill="none" stroke="#1f78d1" stroke-width="1.6"/>'),
    enable: svg('<circle cx="8" cy="8" r="6" fill="#107c10"/><path d="M5 8.2l2 2L11 6" fill="none" stroke="#fff" stroke-width="1.6"/>'),
    disable: svg('<circle cx="8" cy="8" r="6" fill="#c42b1c"/><path d="M5.5 8h5" stroke="#fff" stroke-width="1.8"/>'),
    power: svg('<path d="M8 1.8v6" stroke="#5b6470" stroke-width="1.6"/><path d="M4.6 4.4a5 5 0 1 0 6.8 0" fill="none" stroke="#5b6470" stroke-width="1.6"/>'),
    log: svg('<rect x="2" y="1.5" width="12" height="13" fill="#fff" stroke="#5b6470"/><path d="M4.5 5h7M4.5 8h7M4.5 11h4" stroke="#1f78d1" stroke-width="1.3"/><circle cx="12" cy="12" r="2.4" fill="#c42b1c"/>'),
    builder: svg('<rect x="1.5" y="3" width="6" height="5" fill="#3a4a5c"/><rect x="2.5" y="4" width="4" height="3" fill="#7cc4f5"/><rect x="9" y="3" width="6" height="5" fill="#3a4a5c"/><rect x="10" y="4" width="4" height="3" fill="#7cc4f5"/><rect x="5" y="10" width="6" height="4" fill="#3a4a5c"/><path d="M12.5 10.5v3M11 12h3" stroke="#107c10" stroke-width="1.6"/>'),
    bin: svg('<path d="M3.5 4.5h9l-.8 9.5H4.3z" fill="#8a96a5"/><rect x="2.5" y="3" width="11" height="1.6" fill="#5b6470"/><rect x="6.2" y="1.6" width="3.6" height="1.6" fill="#5b6470"/><path d="M6.4 6.5v5M9.6 6.5v5" stroke="#fff" stroke-width="1"/>'),
    policy: svg('<path d="M8 1.5l5.5 2v4.2c0 3.3-2.3 5.7-5.5 7-3.2-1.3-5.5-3.7-5.5-7V3.5z" fill="#1f78d1"/><path d="M5.4 8.2l1.9 1.9 3.4-3.6" fill="none" stroke="#fff" stroke-width="1.6"/>'),
    lock: svg('<rect x="3" y="7" width="10" height="7.5" rx="1" fill="#5b6470"/><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="#5b6470" stroke-width="1.6"/><circle cx="8" cy="10.6" r="1.1" fill="#fff"/>'),
    guide: svg('<path d="M2 3.2c2.4-.8 4.6-.6 6 .8 1.4-1.4 3.6-1.6 6-.8v9.4c-2.4-.8-4.6-.6-6 .8-1.4-1.4-3.6-1.6-6-.8z" fill="#1f78d1"/><path d="M8 4v9.4" stroke="#fff" stroke-width="1.1"/><path d="M3.6 5.4c1.2-.2 2.3 0 3.1.5M3.6 7.6c1.2-.2 2.3 0 3.1.5M9.3 5.9c.8-.5 1.9-.7 3.1-.5M9.3 8.1c.8-.5 1.9-.7 3.1-.5" stroke="#fff" stroke-width=".8" fill="none"/>'),
    rdp: svg('<rect x="1.5" y="2" width="9" height="7" rx=".8" fill="#3a4a5c"/><rect x="2.7" y="3.2" width="6.6" height="4.6" fill="#7cc4f5"/><rect x="5.5" y="9" width="1" height="1.6" fill="#3a4a5c"/><rect x="7" y="7" width="7.5" height="6" rx=".8" fill="#1f78d1"/><path d="M8.6 10h4.2M11.4 8.6l1.4 1.4-1.4 1.4" stroke="#fff" stroke-width="1.1" fill="none"/>'),
    firewall: svg('<rect x="1.5" y="3" width="13" height="10" fill="#c4581f"/><path d="M1.5 6.3h13M1.5 9.6h13M5.8 3v3.3M10.2 6.3v3.3M5.8 9.6V13" stroke="#f3d9c8" stroke-width="1"/>'),
    reset: svg('<path d="M3 8a5 5 0 1 0 1.6-3.7" fill="none" stroke="#c42b1c" stroke-width="1.6"/><path d="M2.5 1.8v3.6H6" fill="none" stroke="#c42b1c" stroke-width="1.6"/>'),
  };

  /* ---------- window manager ---------- */
  const wm = (Lab.wm = { z: 10, wins: new Map(), n: 0 });
  const mq = () => window.innerWidth < 760;

  /* A context is a nested desktop (the screen of a Remote Desktop session). Windows opened while a
     context is active appear inside it. The active context follows the last user event. */
  wm.ctxs = new Map();
  wm.ctx = function () {
    const c = Lab.ctx;
    return c && c.desk && c.desk.isConnected ? c : null;
  };
  wm.open = function (o) {
    const cx = wm.ctx();
    const desk = cx ? cx.desk : document.getElementById('desktop');
    const tbar = cx ? cx.tbar : document.getElementById('tb-apps');
    const prefix = cx ? cx.key + ':' : '';
    if (o.singleton && wm.wins.has(prefix + o.id)) {
      const w = wm.wins.get(prefix + o.id);
      wm.restore(w.id);
      return w;
    }
    const id = o.singleton ? prefix + o.id : prefix + (o.id || 'win') + '-' + ++wm.n;
    const dw = desk.clientWidth, dh = desk.clientHeight;
    const w = Math.min(o.w || 720, dw - 8);
    const hh = Math.min(o.h || 480, dh - 8);
    const off = (wm.wins.size % 6) * 26;
    const el = h('div', { class: 'win', role: 'dialog', 'aria-label': o.title, style: 'left:' + Math.max(4, Math.min(dw - w - 4, (o.x != null ? o.x : 90) + off)) + 'px;top:' + Math.max(4, Math.min(dh - hh - 4, (o.y != null ? o.y : 30) + off)) + 'px;width:' + w + 'px;height:' + hh + 'px' });
    const titleEl = h('span', { class: 'win-name' }, o.title);
    const bar = h('div', { class: 'win-title' },
      h('span', { class: 'win-icon', html: o.icon || '' }), titleEl,
      h('div', { class: 'win-btns' },
        h('button', { class: 'wb-min', title: t('Minimize'), 'aria-label': t('Minimize'), onclick: (e) => { e.stopPropagation(); wm.minimize(id); } }, h('i')),
        h('button', { class: 'wb-max', title: t('Maximize'), 'aria-label': t('Maximize'), onclick: (e) => { e.stopPropagation(); wm.toggleMax(id); } }, h('i')),
        h('button', { class: 'x wb-x', title: t('Close'), 'aria-label': t('Close'), onclick: (e) => { e.stopPropagation(); wm.close(id); } }, h('i'))));
    const body = h('div', { class: 'win-body' });
    el.append(bar, body);
    desk.appendChild(el);
    const win = { id, el, body, titleEl, icon: o.icon || '', title: o.title, onClose: o.onClose, onFocus: o.onFocus, desk };
    wm.wins.set(id, win);

    const tbBtn = h('button', { class: 'tb-btn open', title: o.title, onclick: () => wm.taskClick(id) }, h('span', { html: o.icon || '', style: 'display:contents' }), h('span', null, o.title));
    win.tb = tbBtn;
    tbar.appendChild(tbBtn);

    el.addEventListener('mousedown', () => wm.focus(id), true);
    bar.addEventListener('dblclick', () => wm.toggleMax(id));
    let drag = null;
    bar.style.touchAction = 'none';
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.win-btns') || el.classList.contains('max')) return;
      drag = { x: e.clientX - el.offsetLeft, y: e.clientY - el.offsetTop };
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    bar.addEventListener('pointermove', (e) => {
      if (!drag) return;
      el.style.left = Math.max(-w + 80, Math.min(dw - 60, e.clientX - drag.x)) + 'px';
      el.style.top = Math.max(0, Math.min(dh - 32, e.clientY - drag.y)) + 'px';
    });
    const endDrag = () => (drag = null);
    bar.addEventListener('pointerup', endDrag);
    bar.addEventListener('pointercancel', endDrag);
    if (mq()) el.classList.add('max');
    if (o.build) o.build(win);
    wm.focus(id);
    return win;
  };
  wm.setTitle = function (id, title) {
    const w = wm.wins.get(id);
    if (!w) return;
    w.title = title;
    w.titleEl.textContent = title;
    w.tb.lastChild.textContent = title;
    w.tb.title = title;
  };
  wm.focus = function (id) {
    const w = wm.wins.get(id);
    if (!w) return;
    wm.wins.forEach((x) => { if (x.desk !== w.desk) return; x.el.classList.remove('active'); x.tb.classList.remove('active'); });
    w.el.classList.remove('min');
    w.el.classList.add('active');
    w.tb.classList.add('active');
    w.el.style.zIndex = ++wm.z;
    if (w.onFocus) w.onFocus();
  };
  wm.restore = (id) => wm.focus(id);
  wm.minimize = function (id) {
    const w = wm.wins.get(id);
    if (!w) return;
    w.el.classList.add('min');
    w.el.classList.remove('active');
    w.tb.classList.remove('active');
  };
  wm.toggleMax = function (id) {
    const w = wm.wins.get(id);
    if (w) w.el.classList.toggle('max');
  };
  wm.taskClick = function (id) {
    const w = wm.wins.get(id);
    if (!w) return;
    if (w.el.classList.contains('min') || !w.el.classList.contains('active')) wm.focus(id);
    else wm.minimize(id);
  };
  wm.close = function (id) {
    const w = wm.wins.get(id);
    if (!w) return;
    if (w.onClose) w.onClose();
    w.el.remove();
    w.tb.remove();
    wm.wins.delete(id);
  };
  wm.closeAll = function () {
    Array.from(wm.wins.keys()).forEach((k) => wm.close(k));
  };

  ['mousedown', 'pointerdown', 'click', 'dblclick', 'keydown', 'input', 'change', 'contextmenu', 'focusin'].forEach((evn) => document.addEventListener(evn, (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-ctx]') : null;
    const c = el ? wm.ctxs.get(el.getAttribute('data-ctx')) : null;
    Lab.ctx = c || null;
    if (Lab.dir) Lab.dir.actor = c ? c.user : 'Administrator';
  }, true));

  /* ---------- dialogs ---------- */
  function dialog(o) {
    const cx = wm.ctx();
    const desk = cx ? cx.desk : document.getElementById('desktop');
    const errEl = h('p', { class: 'dlg-err', role: 'alert' });
    const back = h('div', { class: 'modal-back' });
    const api = {
      close() {
        back.remove();
        document.removeEventListener('keydown', onKey, true);
        if (o.onClose) o.onClose();
      },
      error(msg) { errEl.textContent = msg || ''; },
      el: back,
    };
    const foot = h('div', { class: 'dlg-foot' });
    (o.buttons || [{ label: t('OK'), primary: true }]).forEach((b) => {
      const btn = h('button', { class: 'btn' + (b.primary ? ' primary' : ''), type: 'button', onclick: () => {
        api.error('');
        const r = b.onClick ? b.onClick(api) : undefined;
        if (r !== false && !b.keep) api.close();
      } }, b.label);
      b.el = btn;
      foot.appendChild(btn);
    });
    const dlg = h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title, style: 'width:' + (o.width || 420) + 'px' },
      h('div', { class: 'dlg-title' }, o.title), h('div', { class: 'dlg-body' }, o.body, o.noError ? null : errEl), foot);
    back.appendChild(dlg);
    desk.appendChild(back);
    function onKey(e) {
      if (!back.isConnected || back !== desk.lastElementChild) return;
      if (e.key === 'Escape') { e.stopPropagation(); const c = (o.buttons || []).find((b) => b.cancel); if (c && c.onClick) c.onClick(api); api.close(); }
      else if (e.key === 'Enter' && !(e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'BUTTON'))) {
        const p = (o.buttons || [{ el: foot.firstChild }]).find((b) => b.primary) || (o.buttons || [{ el: foot.firstChild }])[0];
        if (p && p.el) { e.preventDefault(); p.el.click(); }
      }
    }
    document.addEventListener('keydown', onKey, true);
    const first = dlg.querySelector('input:not([readonly]):not([type=checkbox]):not([type=radio]), select, textarea');
    setTimeout(() => (first || foot.lastChild).focus(), 0);
    return api;
  }
  function alertBox(msg, title) {
    return dialog({ title: title || t('Active Directory'), width: 400, noError: true, body: h('p', { style: 'margin:0;white-space:pre-wrap;line-height:1.45' }, msg), buttons: [{ label: t('OK'), primary: true }] });
  }
  function confirmBox(msg, onYes, title, yesLabel) {
    return dialog({ title: title || t('Active Directory'), width: 420, noError: true, body: h('p', { style: 'margin:0;white-space:pre-wrap;line-height:1.45' }, msg), buttons: [{ label: yesLabel || t('Yes'), primary: true, onClick: () => { onYes(); } }, { label: t('No'), cancel: true }] });
  }

  /* ---------- context menu ---------- */
  let menuOff = null;
  function menu(x, y, items) {
    closeMenu();
    const m = h('div', { class: 'ctx', role: 'menu' });
    const cxm = wm.ctx();
    if (cxm) m.setAttribute('data-ctx', cxm.key);
    items.forEach((it) => {
      if (it === '-') return m.appendChild(h('hr'));
      m.appendChild(h('button', { role: 'menuitem', type: 'button', disabled: !!it.disabled, onclick: () => { closeMenu(); it.run(); } }, it.label));
    });
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(0, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    m.style.top = Math.max(0, Math.min(y, window.innerHeight - r.height - 44)) + 'px';
    /* Close on an outside press, but never on a press inside the menu itself:
       otherwise the menu disappears before the click reaches the item. */
    const off = (e) => {
      if (e.type === 'keydown') { if (e.key !== 'Escape') return; }
      else if (m.contains(e.target)) return;
      closeMenu();
    };
    setTimeout(() => {
      document.addEventListener('mousedown', off, true);
      document.addEventListener('touchstart', off, true);
      document.addEventListener('keydown', off, true);
      menuOff = off;
    }, 0);
  }
  function closeMenu() {
    if (menuOff) {
      document.removeEventListener('mousedown', menuOff, true);
      document.removeEventListener('touchstart', menuOff, true);
      document.removeEventListener('keydown', menuOff, true);
      menuOff = null;
    }
    document.querySelectorAll('.ctx').forEach((n) => n.remove());
  }

  /* ---------- shared form helpers ---------- */
  function field(label, input) {
    return [h('label', { class: 'l' }, label), input];
  }
  function tabs(defs) {
    const bar = h('div', { class: 'tabs', role: 'tablist' });
    const wrap = h('div');
    const panes = [];
    defs.forEach((d, i) => {
      const b = h('button', { type: 'button', role: 'tab', class: i === 0 ? 'on' : '', onclick: () => sel(i) }, d.label);
      const p = h('div', { class: 'tabpane' + (i === 0 ? ' on' : ''), role: 'tabpanel' }, d.body);
      bar.appendChild(b);
      panes.push([b, p]);
    });
    function sel(i) {
      panes.forEach(([b, p], k) => { b.classList.toggle('on', k === i); p.classList.toggle('on', k === i); });
    }
    wrap.appendChild(bar);
    panes.forEach(([, p]) => wrap.appendChild(p));
    return wrap;
  }
  function typeLabel(o) {
    if (o.kind === 'user') return t('User');
    if (o.kind === 'computer') return t('Computer');
    if (o.kind === 'ou') return t('Organizational Unit');
    if (o.kind === 'container') return t('Container');
    return (o.category === 'Security' ? t('Security Group') : t('Distribution Group')) + ' - ' + (o.scope === 'DomainLocal' ? t('Domain local') : o.scope === 'Global' ? t('Global') : t('Universal'));
  }
  const iconOf = (o) => Lab.icons[o.kind === 'ou' ? 'ou' : o.kind === 'container' ? 'container' : o.kind === 'domain' ? 'domain' : o.kind];

  Lab.ui = { h, dialog, alert: alertBox, confirm: confirmBox, menu, closeMenu, field, tabs, typeLabel, iconOf, svg };
  Lab.apps = {};
})(typeof globalThis !== 'undefined' ? globalThis : window);
