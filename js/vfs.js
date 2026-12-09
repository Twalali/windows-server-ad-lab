/* Virtual file system: one small C: drive per machine, saved in the browser.
   Directory node: { t:'d', c:{ name: node } }   File node: { t:'f', text:'...' } */
(function (G) {
  'use strict';
  const Lab = (G.Lab = G.Lab || {});
  const lc = (s) => String(s == null ? '' : s).toLowerCase();
  const d = (c) => ({ t: 'd', c: c || {} });
  const f = (text) => ({ t: 'f', text: text || '' });

  const SAMPLE_CSV = [
    'GivenName,Surname,SamAccountName,Department,Title,OU,Password',
    'Alice,Mukiza,amukiza,IT,Support Engineer,"OU=IT,DC=corp,DC=local",Temp#Pass2026!',
    'Bruno,Hatungimana,bhatungimana,Finance,Bookkeeper,"OU=Finance,DC=corp,DC=local",Temp#Pass2026!',
    'Clarisse,Nzeyimana,cnzeyimana,HR,Training Officer,"OU=HR,DC=corp,DC=local",Temp#Pass2026!',
    'David,Niragira,dniragira,Sales,Field Agent,"OU=Sales,DC=corp,DC=local",Temp#Pass2026!',
    'Esther,Bizimana,ebizimana,Management,Assistant,"OU=Management,DC=corp,DC=local",Temp#Pass2026!',
  ].join('\r\n');
  const README = [
    'Practice files',
    '--------------',
    'new-users.csv   Five new employees. Try:',
    '  Import-Csv C:\\Lab\\new-users.csv | ForEach-Object { New-ADUser -Name "$($_.GivenName) $($_.Surname)" -GivenName $_.GivenName -Surname $_.Surname -SamAccountName $_.SamAccountName -Path $_.OU -Department $_.Department -Title $_.Title -AccountPassword (ConvertTo-SecureString $_.Password -AsPlainText -Force) -Enabled $true }',
    '',
    'Use the Upload file button above the terminal to bring your own CSV or text files into this PC.',
  ].join('\r\n');

  function template(m) {
    const root = d({
      PerfLogs: d(),
      'Program Files': d({ 'Common Files': d(), 'Windows NT': d() }),
      'Program Files (x86)': d(),
      Users: d({ Public: d({ Documents: d(), Downloads: d() }) }),
      Windows: d({ System32: d({ 'cmd.exe': f('x'.repeat(289)), 'notepad.exe': f('x'.repeat(201)) }), Temp: d() }),
    });
    if (m.isDC) root.c.Lab = d({ 'new-users.csv': f(SAMPLE_CSV), 'README.txt': f(README) });
    return root;
  }

  const vfs = (Lab.vfs = {
    root(m) {
      const store = Lab.dir.data.fs;
      if (!store[m.id]) store[m.id] = template(m);
      return store[m.id];
    },
    ensureUser(m, user) {
      const u = this.root(m).c.Users.c;
      if (!Object.keys(u).some((k) => lc(k) === lc(user))) u[user] = d({ Desktop: d(), Documents: d(), Downloads: d() });
      return Object.keys(u).find((k) => lc(k) === lc(user));
    },
    get(m, parts) {
      let n = this.root(m);
      for (const p of parts) {
        if (n.t !== 'd') return null;
        const k = Object.keys(n.c).find((x) => lc(x) === lc(p));
        if (!k) return null;
        n = n.c[k];
      }
      return n;
    },
    canonical(m, parts) {
      let n = this.root(m);
      return parts.map((p) => {
        const k = n && n.t === 'd' ? Object.keys(n.c).find((x) => lc(x) === lc(p)) : null;
        if (!k) return p;
        n = n.c[k];
        return k;
      });
    },
    list(m, parts) {
      const n = this.get(m, parts);
      if (!n || n.t !== 'd') return null;
      return Object.keys(n.c).sort((a, b) => lc(a).localeCompare(lc(b))).map((k) => ({ name: k, dir: n.c[k].t === 'd', size: n.c[k].t === 'f' ? n.c[k].text.length : 0 }));
    },
    read(m, parts) {
      const n = this.get(m, parts);
      return n && n.t === 'f' ? n.text : null;
    },
    /* returns an error string, or null on success */
    write(m, parts, text, append) {
      if (!parts.length) return 'Access to the path is denied.';
      const name = parts[parts.length - 1];
      const parent = this.get(m, parts.slice(0, -1));
      if (!parent || parent.t !== 'd') return 'Could not find a part of the path.';
      const k = Object.keys(parent.c).find((x) => lc(x) === lc(name));
      if (k && parent.c[k].t === 'd') return 'Access to the path is denied.';
      if (k) parent.c[k].text = append ? parent.c[k].text + text : text;
      else parent.c[name] = f(text);
      Lab.dir.save();
      return null;
    },
    mkdir(m, parts) {
      const name = parts[parts.length - 1];
      const parent = this.get(m, parts.slice(0, -1));
      if (!parent || parent.t !== 'd') return 'The system cannot find the path specified.';
      if (Object.keys(parent.c).some((x) => lc(x) === lc(name))) return 'A subdirectory or file ' + name + ' already exists.';
      parent.c[name] = d();
      Lab.dir.save();
      return null;
    },
    remove(m, parts, recurse) {
      if (parts.length < 2) return 'Access is denied.';
      const parent = this.get(m, parts.slice(0, -1));
      const k = parent && parent.t === 'd' ? Object.keys(parent.c).find((x) => lc(x) === lc(parts[parts.length - 1])) : null;
      if (!k) return 'Cannot find path because it does not exist.';
      if (parent.c[k].t === 'd' && Object.keys(parent.c[k].c).length && !recurse) return 'The directory is not empty.';
      delete parent.c[k];
      Lab.dir.save();
      return null;
    },
    copy(m, from, to) {
      const src = this.get(m, from);
      if (!src || src.t !== 'f') return 'Cannot find path because it does not exist.';
      let dest = to;
      const dn = this.get(m, to);
      if (dn && dn.t === 'd') dest = to.concat(from[from.length - 1]);
      return this.write(m, dest, src.text, false);
    },
  });

  /* ---------- CSV helpers (PowerShell-style: every field quoted on export) ---------- */
  Lab.csv = {
    parse(text, delim) {
      delim = delim || ',';
      const rows = [];
      let row = [], cur = '', q = false;
      const src = String(text).replace(/^\uFEFF/, '');
      for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (q) {
          if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; }
          else cur += c;
        } else if (c === '"') q = true;
        else if (c === delim) { row.push(cur); cur = ''; }
        else if (c === '\n' || c === '\r') {
          if (c === '\r' && src[i + 1] === '\n') i++;
          row.push(cur); cur = '';
          if (row.some((x) => x !== '') || row.length > 1) rows.push(row);
          row = [];
        } else cur += c;
      }
      if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
      return rows.filter((r) => !(r.length === 1 && r[0].startsWith('#TYPE')));
    },
    quote(v, delim) {
      return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
