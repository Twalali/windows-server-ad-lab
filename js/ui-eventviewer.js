/* Event Viewer (Security log of any computer in the lab). */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, confirm: confirmBox } = Lab.ui;
  const dir = Lab.dir;
  const lc = (s) => String(s == null ? '' : s).toLowerCase();

  function open(computer) {
    let unsub = null;
    let alive = true;
    const st = { computer: computer || dir.domain.dcName, id: '', level: '', q: '', sel: null };
    Lab.wm.open({
      id: 'evv', singleton: true, title: t('Event Viewer'), icon: Lab.icons.log, w: 980, h: 600, x: 130, y: 16,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const comp = h('select', { 'aria-label': t('Computer') });
        const lvl = h('select', { 'aria-label': t('Level') }, h('option', { value: '' }, t('All events')), h('option', { value: 'Audit Success' }, t('Audit Success')), h('option', { value: 'Audit Failure' }, t('Audit Failure')));
        const idIn = h('input', { type: 'text', placeholder: t('Event ID'), 'aria-label': t('Event ID') });
        const qIn = h('input', { type: 'search', placeholder: t('Find text in events'), 'aria-label': t('Find') });
        const clear = h('button', { class: 'tb', type: 'button', onclick: () => confirmBox(t('Clear the Security log on {c}? This cannot be undone.', { c: st.computer }), () => { dir.clearLog(st.computer); st.sel = null; }, t('Clear Log'), t('Clear')) }, h('span', { html: Lab.icons.cross, style: 'display:contents' }), t('Clear log'));
        const refresh = h('button', { class: 'tb', type: 'button', onclick: () => draw() }, h('span', { html: Lab.icons.refresh, style: 'display:contents' }), t('Refresh'));
        const list = h('div', { class: 'evv-list' });
        const detail = h('div', { class: 'evv-detail' });
        const status = h('div', { class: 'statusbar', role: 'status' });
        win.body.appendChild(h('div', { class: 'evv' }, h('div', { class: 'tools', role: 'toolbar' }, h('label', { class: 'hint' }, t('Computer') + ': '), comp, lvl, idIn, qIn, h('span', { class: 'sep' }), refresh, clear), list, detail, status));
        const fillComputers = () => {
          const cur = st.computer;
          comp.textContent = '';
          dir.data.machines.filter((m) => m.online).forEach((m) => comp.appendChild(h('option', { value: m.name, selected: lc(m.name) === lc(cur) }, m.name + (m.isDC ? ' (DC)' : ''))));
          comp.value = cur;
        };
        comp.addEventListener('change', () => { st.computer = comp.value; st.sel = null; draw(); });
        lvl.addEventListener('change', () => { st.level = lvl.value; draw(); });
        idIn.addEventListener('input', () => { st.id = idIn.value.trim(); draw(); });
        qIn.addEventListener('input', () => { st.q = qIn.value; draw(); });
        function draw() {
          fillComputers();
          let evs = dir.eventsFor(st.computer);
          const total = evs.length;
          if (st.level) evs = evs.filter((e) => e.level === st.level);
          if (st.id) evs = evs.filter((e) => String(e.id).startsWith(st.id));
          if (st.q) { const q = lc(st.q); evs = evs.filter((e) => lc(dir.eventMessage(e)).includes(q)); }
          list.textContent = '';
          if (!evs.length) list.appendChild(h('div', { class: 'empty' }, t('No events match.')));
          else {
            const tb = h('tbody');
            evs.slice(0, 400).forEach((e) => {
              const tr = h('tr', { class: st.sel === e.n ? 'sel' : '', onclick: () => { st.sel = e.n; draw(); } },
                h('td', null, h('span', { class: 'lvl' + (e.level === 'Audit Failure' ? ' fail' : '') }, h('i'), e.level)),
                h('td', null, Lab.fmtDate(e.time)), h('td', null, 'Microsoft Windows security auditing.'), h('td', null, String(e.id)), h('td', null, (dir.EV[e.id] || [])[1] || ''));
              tb.appendChild(tr);
            });
            list.appendChild(h('table', { class: 'grid-list' }, h('thead', null, h('tr', null, ['Level', 'Date and Time', 'Source', 'Event ID', 'Task Category'].map((c) => h('th', null, t(c))))), tb));
          }
          detail.textContent = '';
          const e = st.sel && dir.data.events.find((x) => x.n === st.sel);
          if (e) detail.append(h('h4', null, t('Event {id}, {cat}', { id: e.id, cat: (dir.EV[e.id] || [])[1] || '' })), h('pre', null, dir.eventMessage(e)));
          else detail.appendChild(h('p', { class: 'hint' }, t('Select an event to see its details.')));
          status.textContent = t('Security - {n} events shown of {total} on {c}', { n: Math.min(evs.length, 400), total, c: st.computer });
        }
        unsub = dir.on(() => { if (alive) draw(); });
        draw();
      },
    });
  }
  Lab.apps.eventviewer = open;
})(typeof globalThis !== 'undefined' ? globalThis : window);
