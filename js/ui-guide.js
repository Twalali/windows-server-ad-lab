/* Lab Guide window: exercises with hints, step-by-step solutions and automatic checks. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h } = Lab.ui;
  const dir = Lab.dir;

  function copyText(text, done) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) { /* ignore */ }
      ta.remove();
      done();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }
  const doneMap = () => ((dir.data.guide = dir.data.guide || {}).done = dir.data.guide.done || {});

  function open(startId) {
    const exs = Lab.guide.exercises;
    const st = { id: startId || exs[0].id, hints: {}, sol: {}, ans: {}, res: {} };
    let unsub = null;
    let alive = true;
    Lab.wm.open({
      id: 'guide', singleton: true, title: t('Lab Guide'), icon: Lab.icons.guide, w: 980, h: 600, x: 120, y: 16,
      onClose: () => { alive = false; unsub && unsub(); },
      build(win) {
        const list = h('div', { class: 'g-list', role: 'listbox', 'aria-label': t('Exercises') });
        const main = h('div', { class: 'g-main' });
        win.body.appendChild(h('div', { class: 'guide' }, list, main));

        function drawList() {
          list.textContent = '';
          const done = doneMap();
          const n = exs.filter((e) => done[e.id]).length;
          list.appendChild(h('div', { class: 'g-progress' }, t('{n} of {total} done', { n, total: exs.length }), h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.round((n / exs.length) * 100) + '%' }))));
          exs.forEach((e, i) => list.appendChild(h('button', { type: 'button', role: 'option', 'aria-selected': String(st.id === e.id), class: 'g-item' + (st.id === e.id ? ' on' : ''), onclick: () => { st.id = e.id; draw(); } },
            h('span', { class: 'num' + (done[e.id] ? ' ok' : '') }, done[e.id] ? t('Done') : String(i + 1)),
            h('span', { class: 'tt' }, e.title, h('small', null, t(e.level) + ' - ' + t(e.topic) + (e.gui ? ' - ' + t('GUI only') : ''))))));
        }
        function codeBlock(step, ex) {
          const isDc = step.on === dir.domain.dcName;
          const row = h('div', { class: 'g-code' }, h('pre', null, step.code));
          const acts = h('div', { class: 'g-code-acts' });
          const copy = h('button', { class: 'btn small', type: 'button', onclick: () => copyText(step.code, () => { copy.textContent = t('Copied'); setTimeout(() => (copy.textContent = t('Copy')), 1200); }) }, t('Copy'));
          acts.appendChild(copy);
          if (isDc) acts.appendChild(h('button', { class: 'btn small primary', type: 'button', onclick: () => Lab.apps.sendToTerminal(dir.dcMachine(), 'ps', step.code) }, t('Send to PowerShell')));
          else {
            acts.appendChild(h('span', { class: 'hint' }, t('Run this on {pc}. Sign in to it first.', { pc: step.on })));
            const m = dir.machineByName(step.on);
            if (m) acts.appendChild(h('button', { class: 'btn small', type: 'button', onclick: () => Lab.apps.session(m) }, t('Open {pc}', { pc: step.on })));
          }
          row.appendChild(acts);
          return row;
        }
        function draw() {
          drawList();
          const ex = exs.find((e) => e.id === st.id);
          main.textContent = '';
          const shownH = st.hints[ex.id] || 0;
          const res = st.res[ex.id];
          main.appendChild(h('div', { class: 'g-head' }, h('h2', null, ex.title), h('span', { class: 'pill ' + ex.level.toLowerCase() }, t(ex.level)), ex.gui ? h('span', { class: 'pill gui' }, t('GUI only')) : null, h('span', { class: 'hint' }, t(ex.topic))));
          main.appendChild(h('p', { class: 'g-goal' }, h('b', null, t('Goal') + ': '), ex.goal));
          if (ex.quiz) {
            const q = h('div', { class: 'form g-quiz' });
            ex.quiz.forEach((it, i) => {
              const inp = h('input', { type: 'text', value: (st.ans[ex.id] || [])[i] || '', 'aria-label': t(it.label), spellcheck: 'false' });
              inp.addEventListener('input', () => { (st.ans[ex.id] = st.ans[ex.id] || [])[i] = inp.value; });
              q.append(h('label', { class: 'l' }, t(it.label)), inp);
            });
            main.appendChild(q);
          }
          main.appendChild(h('div', { class: 'g-actions' },
            h('button', { class: 'btn', type: 'button', disabled: shownH >= ex.hints.length, onclick: () => { st.hints[ex.id] = shownH + 1; draw(); } }, t('Show a hint') + ' (' + shownH + '/' + ex.hints.length + ')'),
            h('button', { class: 'btn', type: 'button', onclick: () => { st.sol[ex.id] = !st.sol[ex.id]; draw(); } }, st.sol[ex.id] ? t('Hide solution') : t('Show solution')),
            h('button', { class: 'btn primary', type: 'button', onclick: () => {
              const r = ex.check(dir, st.ans[ex.id] || []);
              st.res[ex.id] = r;
              if (r.ok && !doneMap()[ex.id]) { doneMap()[ex.id] = true; dir.save(); }
              draw();
            } }, t('Check my work'))));
          if (res) main.appendChild(h('p', { class: 'note' + (res.ok ? ' good' : ''), role: 'status' }, res.ok ? t('Correct.') + ' ' + res.msg : res.msg));
          if (shownH) {
            const ul = h('ol', { class: 'g-hints' });
            ex.hints.slice(0, shownH).forEach((x) => ul.appendChild(h('li', null, x)));
            main.append(h('h3', null, t('Hints')), ul);
          }
          if (st.sol[ex.id]) {
            main.appendChild(h('h3', null, t('Solution')));
            const steps = h('ol', { class: 'g-steps' });
            ex.steps.forEach((s) => {
              const li = h('li', null, h('p', null, s.t));
              if (s.ui) li.appendChild(h('p', { class: 'g-ui' }, h('b', null, t('In the lab') + ': '), s.ui));
              if (s.code) li.appendChild(codeBlock(s, ex));
              steps.appendChild(li);
            });
            main.append(steps, h('div', { class: 'note good g-why' }, h('b', null, t('Why it works') + ': '), ex.explain));
          }
        }
        unsub = dir.on(() => { if (alive) drawList(); });
        draw();
      },
    });
  }
  Lab.apps.guide = open;
})(typeof globalThis !== 'undefined' ? globalThis : window);
