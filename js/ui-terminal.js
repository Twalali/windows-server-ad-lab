/* Terminal window (Command Prompt and Windows PowerShell) with file upload and download. */
(function (G) {
  'use strict';
  const Lab = G.Lab;
  const t = Lab.t;
  const { h, dialog, alert: alertBox } = Lab.ui;

  const registry = new Map();
  function openTerminal(host, mode, asUser) {
    host = host || Lab.dir.dcMachine();
    mode = mode || 'cmd';
    if (!host.online) { alertBox(t('This computer is powered off.')); return; }
    if (!host.isDC && !host.loggedOn && !asUser) { alertBox(t('Sign in to {name} first.', { name: host.name })); return; }
    const key = host.id + ':' + mode + ':' + (asUser || '');
    const shell = new Lab.Shell(host, [mode], asUser);
    const label = () => (shell.mode === 'ps' ? t('Windows PowerShell') : t('Command Prompt'));
    const winTitle = () => (host.isDC ? t('Administrator: {app}', { app: label() }) : label() + ' - ' + host.name + ' (' + shell.user + ')');
    let inputEl = null;
    Lab.wm.open({
      id: mode === 'ps' ? 'ps' : 'cmd', title: winTitle(), icon: mode === 'ps' ? Lab.icons.ps : Lab.icons.cmd, w: 840, h: 480, x: 160, y: 50,
      onFocus: () => setTimeout(() => inputEl && inputEl.focus(), 0),
      build(win) {
        const out = h('div', { class: 'term-scroll', style: 'display:contents' });
        const pr = h('span', { class: 'pr' });
        const input = h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-label': t('Command line') });
        const row = h('div', { class: 'term-row' }, pr, input);
        const root = h('div', { class: 'term cmd' }, out, row);
        const where = h('span', { class: 'hint' });
        const fileIn = h('input', { type: 'file', accept: '.csv,.txt,.ps1,.cmd,.log', style: 'display:none' });
        const tools = h('div', { class: 'term-tools' },
          h('button', { class: 'btn small', type: 'button', onclick: () => fileIn.click() }, t('Upload file...')),
          h('button', { class: 'btn small', type: 'button', onclick: download }, t('Download file...')), where, fileIn);
        win.body.appendChild(h('div', { class: 'term-wrap' }, tools, root));
        let busy = false, hi = -1, draft = '';

        const sync = () => {
          root.className = 'term ' + (shell.mode === 'ps' ? 'ps' : 'cmd');
          pr.textContent = shell.prompt;
          where.textContent = shell.cwdStr();
          Lab.wm.setTitle(win.id, winTitle());
        };
        const line = (l) => {
          const o = typeof l === 'string' ? { text: l } : l;
          out.appendChild(h('div', { class: 'ln' + (o.cls ? ' ' + o.cls : '') }, o.text === '' ? '\u00a0' : o.text));
          while (out.childElementCount > 2500) out.removeChild(out.firstChild);
        };
        const scroll = () => (root.scrollTop = root.scrollHeight);
        const print = (lines, slow, done) => {
          if (!slow) { lines.forEach(line); scroll(); return done && done(); }
          busy = true; row.style.visibility = 'hidden';
          let i = 0;
          const step = () => {
            if (!root.isConnected) return;
            while (i < lines.length) {
              const l = lines[i++];
              line(l);
              const tx = typeof l === 'string' ? l : l.text;
              if (/^(Reply from|Request timed out)/.test(tx)) { scroll(); setTimeout(step, 500); return; }
            }
            busy = false; row.style.visibility = ''; input.focus(); scroll();
            if (done) done();
          };
          step();
        };

        function upload(file) {
          const rd = new FileReader();
          rd.onload = () => {
            const parts = shell.cwd.concat(file.name.replace(/[\\/:*?"<>|]/g, '_'));
            const e = Lab.vfs.write(host, parts, String(rd.result), false);
            line(e ? e : t('Uploaded {f} to {p}', { f: file.name, p: 'C:\\' + parts.join('\\') }));
            scroll();
          };
          rd.readAsText(file);
        }
        fileIn.addEventListener('change', () => { if (fileIn.files[0]) upload(fileIn.files[0]); fileIn.value = ''; });
        function download() {
          const name = h('input', { type: 'text', placeholder: 'users.csv', spellcheck: 'false' });
          dialog({ title: t('Download file'), width: 420, body: h('div', null, h('p', { style: 'margin:0 0 8px' }, t('File name (relative to {p}):', { p: shell.cwdStr() })), name), buttons: [{ label: t('Download'), primary: true, onClick: (api) => {
            const parts = shell.resolvePath(name.value.trim());
            const text = Lab.vfs.read(host, parts);
            if (text === null) { api.error(t('The file was not found.')); return false; }
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
            a.download = parts[parts.length - 1];
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          } }, { label: t('Cancel'), cancel: true }] });
        }

        shell.banner().forEach(line);
        sync();
        const unsub = Lab.dir.on(() => { if (!host.online || (!host.isDC && !host.loggedOn && !asUser)) Lab.wm.close(win.id); });
        win.onClose = () => { unsub(); registry.delete(key); };

        input.addEventListener('keydown', (e) => {
          if (busy) { e.preventDefault(); return; }
          if (e.key === 'Enter') {
            const cmd = input.value;
            line(shell.prompt + cmd);
            input.value = ''; hi = -1;
            const r = shell.exec(cmd);
            if (r.clear) out.textContent = '';
            if (r.app && r.app.name === 'rdp' && Lab.apps.rdp) Lab.apps.rdp(host, r.app.arg);
            if (r.exit) { Lab.wm.close(win.id); return; }
            print(r.lines, r.slow, sync);
            if (!r.slow) sync();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!shell.history.length) return;
            if (hi === -1) { draft = input.value; hi = shell.history.length; }
            hi = Math.max(0, hi - 1); input.value = shell.history[hi];
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (hi === -1) return;
            hi++; input.value = hi >= shell.history.length ? ((hi = -1), draft) : shell.history[hi];
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const c = shell.complete(input.value);
            if (c.hints.length > 1) { line(shell.prompt + input.value); line(c.hints.join('   ')); scroll(); }
            input.value = c.line;
          } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); out.textContent = ''; }
          else if (e.key === 'c' && e.ctrlKey && !window.getSelection().toString()) { e.preventDefault(); line(shell.prompt + input.value + '^C'); input.value = ''; scroll(); }
        });
        root.addEventListener('mouseup', () => { if (!window.getSelection().toString()) input.focus(); });
        inputEl = input;
        registry.set(key, { id: win.id, input });
        setTimeout(() => input.focus(), 0);
      },
    });
  }
  Lab.apps.terminal = openTerminal;
  /* Opens (or reuses) a terminal and puts a command on its line without running it. */
  Lab.apps.sendToTerminal = function (host, mode, text) {
    const key = host.id + ':' + mode + ':';
    if (!registry.has(key)) openTerminal(host, mode);
    const r = registry.get(key);
    if (!r) return;
    Lab.wm.focus(r.id);
    r.input.value = text;
    setTimeout(() => r.input.focus(), 0);
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
