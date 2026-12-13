/* Terminal engine: simulated CMD and PowerShell. No DOM here.
   Shell.exec(line) returns { lines, clear, exit, slow }.
   Each line is a string or { text, cls } where cls is 'err' | 'warn'. */
(function (G) {
  'use strict';
  const Lab = (G.Lab = G.Lab || {});
  const dir = Lab.dir;
  const D = dir.domain;
  const lc = (s) => String(s == null ? '' : s).toLowerCase();

  /* ================= parsing helpers ================= */
  function splitTop(s, isSep) {
    const test = typeof isSep === 'function' ? isSep : (c) => c === isSep;
    const out = [];
    let cur = '', q = null, d = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        cur += c;
        if (c === q) {
          if (s[i + 1] === q) cur += s[++i];
          else q = null;
        } else if (c === '`' && q === '"') cur += s[++i] || '';
        continue;
      }
      if (c === "'" || c === '"') { q = c; cur += c; continue; }
      if (c === '(' || c === '{' || c === '[') { d++; cur += c; continue; }
      if (c === ')' || c === '}' || c === ']') { d--; cur += c; continue; }
      if (d === 0 && test(c)) { out.push(cur); cur = ''; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }
  function tokenize(seg) {
    let toks = splitTop(seg, (c) => /\s/.test(c)).filter((t) => t !== '');
    const merged = [];
    for (let i = 0; i < toks.length; i++) {
      let t = toks[i];
      while ((t.endsWith(',') || (toks[i + 1] && toks[i + 1].startsWith(','))) && toks[i + 1] !== undefined) {
        t += toks[++i];
      }
      merged.push(t);
    }
    return merged;
  }

  class PSError extends Error {
    constructor(msg, cat, id, exc) {
      super(msg);
      this.category = cat || 'NotSpecified';
      this.fqid = id || 'RuntimeException';
      this.exc = exc || 'RuntimeException';
    }
  }
  const quote = (v) => "'" + String(v) + "'";

  /* ================= expression evaluator ================= */
  function getProp(v, name) {
    if (v == null) return null;
    if (Array.isArray(v)) {
      if (/^(count|length)$/i.test(name)) return v.length;
      return v.map((x) => getProp(x, name));
    }
    if (typeof v === 'string' && /^length$/i.test(name)) return v.length;
    if (typeof v === 'object') {
      const k = Object.keys(v).find((x) => lc(x) === lc(name));
      if (k !== undefined) return v[k];
      if (/^(count|length)$/i.test(name)) return 1;
    }
    return null;
  }
  function truthy(v) {
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'string') return v.length > 0;
    return !!v;
  }
  function wildcard(pat) {
    return new RegExp('^' + String(pat).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '[\\s\\S]*').replace(/\?/g, '[\\s\\S]') + '$', 'i');
  }
  function eq(a, b) {
    if (typeof a === 'boolean') {
      if (typeof b === 'string') return a === (lc(b) === 'true');
      return a === truthy(b);
    }
    if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
    if (a == null || b == null) return a == null && b == null;
    return lc(a) === lc(b);
  }
  function cmpNum(a, b) {
    if (a instanceof Date) a = a.getTime();
    if (b instanceof Date) b = b.getTime();
    const na = Number(a), nb = Number(b);
    if (!isNaN(na) && !isNaN(nb) && a !== '' && b !== '') return na - nb;
    return lc(a) < lc(b) ? -1 : lc(a) > lc(b) ? 1 : 0;
  }
  function compare(op, a, b) {
    if (Array.isArray(a) && !/^(contains|notcontains|in|notin)$/.test(op)) {
      const hit = a.some((x) => compare(op, x, b));
      return /^(ne|notlike|notmatch)$/.test(op) ? !a.some((x) => !compare(op, x, b)) && a.length > 0 : hit;
    }
    switch (op) {
      case 'eq': return eq(a, b);
      case 'ne': return !eq(a, b);
      case 'gt': return cmpNum(a, b) > 0;
      case 'ge': return cmpNum(a, b) >= 0;
      case 'lt': return cmpNum(a, b) < 0;
      case 'le': return cmpNum(a, b) <= 0;
      case 'like': return a != null && wildcard(b).test(String(a));
      case 'notlike': return !(a != null && wildcard(b).test(String(a)));
      case 'match': try { return a != null && new RegExp(b, 'i').test(String(a)); } catch (e) { return false; }
      case 'notmatch': try { return !(a != null && new RegExp(b, 'i').test(String(a))); } catch (e) { return true; }
      case 'contains': return Array.isArray(a) ? a.some((x) => eq(x, b)) : eq(a, b);
      case 'notcontains': return !(Array.isArray(a) ? a.some((x) => eq(x, b)) : eq(a, b));
      case 'in': return Array.isArray(b) ? b.some((x) => eq(a, x)) : eq(a, b);
      case 'notin': return !(Array.isArray(b) ? b.some((x) => eq(a, x)) : eq(a, b));
    }
    return false;
  }
  const CMP_OPS = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'like', 'notlike', 'match', 'notmatch', 'contains', 'notcontains', 'in', 'notin'];

  function lexExpr(src) {
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "'" || c === '"') {
        let j = i + 1, s = '';
        while (j < src.length) {
          if (src[j] === c) { if (src[j + 1] === c) { s += c; j += 2; continue; } break; }
          if (c === '"' && src[j] === '`') { s += src[j + 1] || ''; j += 2; continue; }
          s += src[j++];
        }
        toks.push({ t: 'str', v: s, interp: c === '"' });
        i = j + 1;
        continue;
      }
      if (c === '(') {
        let d = 0, j = i, q = null;
        for (; j < src.length; j++) {
          const x = src[j];
          if (q) { if (x === q) q = null; continue; }
          if (x === "'" || x === '"') q = x;
          else if (x === '(') d++;
          else if (x === ')') { d--; if (d === 0) break; }
        }
        toks.push({ t: 'paren', v: src.slice(i + 1, j) });
        i = j + 1;
        continue;
      }
      if (c === ')') { i++; continue; }
      if (c === ',') { toks.push({ t: 'comma' }); i++; continue; }
      if (c === '!') { toks.push({ t: 'not' }); i++; continue; }
      if (c === '-' && /[A-Za-z]/.test(src[i + 1] || '')) {
        const m = /^-([A-Za-z]+)/.exec(src.slice(i));
        const w = lc(m[1]);
        if (CMP_OPS.includes(w) || w === 'and' || w === 'or' || w === 'not') {
          toks.push({ t: w === 'and' ? 'and' : w === 'or' ? 'or' : w === 'not' ? 'not' : 'op', v: w });
          i += m[0].length;
          continue;
        }
      }
      if (c === '$') {
        const m = /^\$(?:(env):)?([A-Za-z_][A-Za-z0-9_]*|\?)((?:\.[A-Za-z_][A-Za-z0-9_]*)*)/.exec(src.slice(i));
        if (m) {
          toks.push({ t: 'var', env: !!m[1], name: m[2], path: m[3] ? m[3].slice(1).split('.') : [] });
          i += m[0].length;
          continue;
        }
      }
      if (/[0-9]/.test(c) || (c === '-' && /[0-9]/.test(src[i + 1] || ''))) {
        const m = /^-?[0-9]+(\.[0-9]+)?/.exec(src.slice(i));
        toks.push({ t: 'num', v: Number(m[0]) });
        i += m[0].length;
        continue;
      }
      if (c === '.' && toks.length && /[A-Za-z_]/.test(src[i + 1] || '')) {
        const m = /^\.([A-Za-z_][A-Za-z0-9_]*)/.exec(src.slice(i));
        toks.push({ t: 'dot', v: m[1] });
        i += m[0].length;
        continue;
      }
      const m = /^[^\s()'"!]+/.exec(src.slice(i));
      if (!m) { i++; continue; }
      toks.push({ t: 'id', v: m[0] });
      i += m[0].length;
    }
    return toks;
  }

  function evalExpr(src, ctx) {
    const toks = lexExpr(src);
    let p = 0;
    const peek = () => toks[p];
    function primary() {
      const tk = toks[p++];
      if (!tk) throw new PSError('Missing expression after operator.', 'ParserError', 'ExpectedExpression', 'ParseException');
      let val;
      if (tk.t === 'str') val = tk.interp ? interpolate(tk.v, ctx) : tk.v;
      else if (tk.t === 'num') val = tk.v;
      else if (tk.t === 'var') val = readVar(tk, ctx);
      else if (tk.t === 'paren') {
        const inner = tk.v.trim();
        if (looksLikeCommand(inner, ctx)) {
          const r = runPipeline(inner, ctx);
          val = r.length === 1 ? r[0] : r;
        } else val = evalExpr(inner, ctx);
      } else if (tk.t === 'id') {
        if (ctx.obj && Object.prototype.hasOwnProperty.call(ctx, 'obj')) {
          val = getProp(ctx.obj, tk.v);
          if (val === null && !hasKey(ctx.obj, tk.v) && !/^[a-z]+$/i.test(tk.v)) val = tk.v;
        } else val = tk.v;
        const lw = lc(tk.v);
        if (lw === 'true' || lw === 'false') val = lw === 'true';
      } else throw new PSError('Unexpected token in expression.', 'ParserError', 'UnexpectedToken', 'ParseException');
      while (peek() && peek().t === 'dot') val = getProp(val, toks[p++].v);
      return val;
    }
    function unary() {
      if (peek() && peek().t === 'not') { p++; return !truthy(unary()); }
      let v = primary();
      if (peek() && peek().t === 'comma') {
        const arr = [v];
        while (peek() && peek().t === 'comma') { p++; arr.push(primary()); }
        v = arr;
      }
      return v;
    }
    function comparison() {
      let left = unary();
      while (peek() && peek().t === 'op') {
        const op = toks[p++].v;
        const right = unary();
        left = compare(op, left, right);
      }
      return left;
    }
    function and() {
      let l = comparison();
      while (peek() && peek().t === 'and') { p++; const r = comparison(); l = truthy(l) && truthy(r); }
      return l;
    }
    function or() {
      let l = and();
      while (peek() && peek().t === 'or') { p++; const r = and(); l = truthy(l) || truthy(r); }
      return l;
    }
    const v = or();
    if (p < toks.length) throw new PSError('Unexpected token \'' + (toks[p].v || toks[p].t) + '\' in expression or statement.', 'ParserError', 'UnexpectedToken', 'ParseException');
    return v;
  }
  function hasKey(o, k) {
    return o && typeof o === 'object' && Object.keys(o).some((x) => lc(x) === lc(k));
  }
  function readVar(tk, ctx) {
    let v;
    const n = lc(tk.name);
    if (tk.env) {
      const env = { computername: ctx.shell.host.name, username: ctx.shell.user, userdomain: D.netbios, userdnsdomain: D.name.toUpperCase() };
      v = env[n] != null ? env[n] : null;
    } else if (n === 'true') v = true;
    else if (n === 'false') v = false;
    else if (n === 'null') v = null;
    else if (n === '?') v = true;
    else v = ctx.vars[n] !== undefined ? ctx.vars[n] : null;
    tk.path.forEach((pp) => (v = getProp(v, pp)));
    return v;
  }
  function str(v) {
    if (v == null) return '';
    if (v instanceof Date) return Lab.fmtDate(v);
    if (Array.isArray(v)) return v.map(str).join(' ');
    if (typeof v === 'boolean') return v ? 'True' : 'False';
    if (typeof v === 'object') {
      if (v.__secure !== undefined) return 'System.Security.SecureString';
      return v.Name != null ? String(v.Name) : '';
    }
    return String(v);
  }
  function interpolate(s, ctx) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '$' && s[i + 1] === '(') {
        let d = 0, j = i + 1;
        for (; j < s.length; j++) {
          if (s[j] === '(') d++;
          else if (s[j] === ')') { d--; if (d === 0) break; }
        }
        out += str(unwrap(runPipeline(s.slice(i + 2, j), ctx)));
        i = j;
      } else if (s[i] === '$') {
        const m = /^\$(?:env:)?([A-Za-z_][A-Za-z0-9_]*)/.exec(s.slice(i));
        if (m) {
          out += str(readVar({ env: /^\$env:/i.test(m[0]), name: m[1], path: [] }, ctx));
          i += m[0].length - 1;
        } else out += s[i];
      } else out += s[i];
    }
    return out;
  }
  const unwrap = (arr) => (arr.length === 0 ? null : arr.length === 1 ? arr[0] : arr);

  /* ================= cmdlet registry ================= */
  const cmdlets = {};
  const aliases = {
    ls: 'Get-ChildItem', dir: 'Get-ChildItem', gci: 'Get-ChildItem', cd: 'Set-Location', sl: 'Set-Location',
    chdir: 'Set-Location', pwd: 'Get-Location', gl: 'Get-Location', cls: 'Clear-Host', clear: 'Clear-Host',
    echo: 'Write-Output', write: 'Write-Output', select: 'Select-Object', where: 'Where-Object', '?': 'Where-Object',
    sort: 'Sort-Object', ft: 'Format-Table', fl: 'Format-List', '%': 'ForEach-Object', foreach: 'ForEach-Object',
    measure: 'Measure-Object', group: 'Group-Object', gsv: 'Get-Service', gcm: 'Get-Command', man: 'Get-Help',
    help: 'Get-Help', gdr: 'Get-Date', sasv: 'Start-Service', spsv: 'Stop-Service', gc: 'Get-Content',
  };
  aliases.gdr = undefined;
  delete aliases.gdr;
  function def(name, spec) {
    spec.name = name;
    spec.params = spec.params || {};
    cmdlets[lc(name)] = spec;
  }
  const findCmdlet = (n) => cmdlets[lc(n)] || (aliases[lc(n)] ? cmdlets[lc(aliases[lc(n)])] : null);
  const ADONLY = (n) => /^(Get|New|Set|Remove|Add|Move|Rename|Enable|Disable|Unlock|Search|Restore|Clear)-AD/.test(n);

  function looksLikeCommand(text, ctx) {
    const first = (text.trim().split(/\s+/)[0] || '');
    return !!findCmdlet(first) || /\|/.test(text) || (/^[A-Za-z]+-[A-Za-z]+$/.test(first));
  }

  function evalToken(tok, ctx) {
    tok = tok.trim();
    if (!tok) return null;
    const parts = splitTop(tok, ',');
    if (parts.length > 1) return parts.map((x) => evalToken(x, ctx));
    const c = tok[0];
    if ((c === "'" || c === '"') && tok.length >= 2 && tok.endsWith(c)) return evalExpr(tok, ctx);
    if (c === '{' && tok.endsWith('}')) return { __sb: tok.slice(1, -1) };
    if (c === '(' || c === '$') return evalExpr(tok, ctx);
    if (tok.startsWith('@(') && tok.endsWith(')')) {
      const inner = tok.slice(2, -1).trim();
      if (!inner) return [];
      const v = splitTop(inner, ',').map((x) => evalToken(x, ctx));
      return v;
    }
    if (tok.startsWith('@{') && tok.endsWith('}')) {
      const h = { __hash: {} };
      splitTop(tok.slice(2, -1), (ch) => ch === ';' || ch === '\n').forEach((pair) => {
        const eqi = pair.indexOf('=');
        if (eqi < 0) return;
        h.__hash[pair.slice(0, eqi).trim()] = evalToken(pair.slice(eqi + 1), ctx);
      });
      return h;
    }
    if (/^-?[0-9]+(\.[0-9]+)?$/.test(tok)) return Number(tok);
    return tok;
  }

  function bind(spec, tokens, ctx) {
    const named = {};
    const pos = [];
    const names = Object.keys(spec.params);
    const COMMON = ['Confirm', 'WhatIf', 'Verbose', 'ErrorAction', 'Debug'];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const m = /^-([A-Za-z][A-Za-z0-9]*)(?::(.*))?$/.exec(tok);
      if (m) {
        let pn = names.find((n) => lc(n) === lc(m[1]));
        if (!pn) {
          const cands = names.filter((n) => lc(n).startsWith(lc(m[1])));
          if (cands.length === 1) pn = cands[0];
          else if (cands.length > 1)
            throw new PSError("Parameter cannot be processed because the parameter name '" + m[1] + "' is ambiguous. Possible matches include: " + cands.map((x) => '-' + x).join(' ') + '.', 'InvalidArgument', 'AmbiguousParameter', 'ParameterBindingException');
        }
        if (!pn) {
          if (COMMON.some((n) => lc(n) === lc(m[1]))) { if (m[2] === undefined && lc(m[1]) !== 'confirm' && lc(m[1]) !== 'whatif') i++; continue; }
          throw new PSError("A parameter cannot be found that matches parameter name '" + m[1] + "'.", 'InvalidArgument', 'NamedParameterNotFound', 'ParameterBindingException');
        }
        const pd = spec.params[pn];
        if (pd.type === 'switch') {
          named[pn] = m[2] !== undefined ? truthy(evalToken(m[2], ctx)) : true;
        } else {
          const vt = m[2] !== undefined ? m[2] : tokens[++i];
          if (vt === undefined)
            throw new PSError("Missing an argument for parameter '" + pn + "'. Specify a parameter of type '" + typeName(pd.type) + "' and try again.", 'InvalidArgument', 'MissingArgument', 'ParameterBindingException');
          named[pn] = coerce(pn, pd, evalToken(vt, ctx));
        }
      } else pos.push(tok);
    }
    const order = names.filter((n) => spec.params[n].pos != null).sort((a, b) => spec.params[a].pos - spec.params[b].pos);
    pos.forEach((tok) => {
      const nx = order.find((n) => !(n in named));
      if (!nx) throw new PSError("A positional parameter cannot be found that accepts argument '" + tok + "'.", 'InvalidArgument', 'PositionalParameterNotFound', 'ParameterBindingException');
      named[nx] = coerce(nx, spec.params[nx], evalToken(tok, ctx));
    });
    return named;
  }
  function typeName(t) {
    return { str: 'System.String', list: 'System.String[]', bool: 'System.Boolean', int: 'System.Int32', secure: 'System.Security.SecureString' }[t] || 'System.Object';
  }
  function coerce(pn, pd, v) {
    switch (pd.type) {
      case 'str': return Array.isArray(v) ? v.map(str).join(' ') : v && v.__sb !== undefined ? v : str(v);
      case 'list': return v == null ? [] : (Array.isArray(v) ? v : [v]).map((x) => (typeof x === 'object' && x ? x : str(x)));
      case 'bool': return typeof v === 'boolean' ? v : /^(true|1|yes)$/i.test(str(v)) ? true : /^(false|0|no)$/i.test(str(v)) ? false : (function () { throw new PSError("Cannot process argument transformation on parameter '" + pn + "'. Cannot convert value \"" + str(v) + '" to type "System.Boolean". Boolean parameters accept only Boolean values and numbers, such as $True, $False, 1 or 0.', 'InvalidData', 'ParameterArgumentTransformationError', 'ParameterBindingArgumentTransformationException'); })();
      case 'int': return Number(v);
      case 'secure':
        if (v && typeof v === 'object' && v.__secure !== undefined) return v;
        throw new PSError("Cannot bind parameter '" + pn + '\'. Cannot convert the "' + str(v) + '" value of type "System.String" to type "System.Security.SecureString".', 'InvalidArgument', 'CannotConvertArgumentNoMessage', 'ParameterBindingException');
      default: return v;
    }
  }

  /* ================= pipeline runner ================= */
  function runPipeline(text, ctx) {
    text = text.trim();
    if (!text || text[0] === '#') return [];
    const asg = /^\$([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/.exec(text);
    if (asg) {
      ctx.vars[lc(asg[1])] = unwrap(runPipeline(asg[2], ctx));
      return [];
    }
    const segs = splitTop(text, '|');
    let items = [];
    segs.forEach((seg, idx) => {
      seg = seg.trim();
      if (!seg) throw new PSError('An empty pipe element is not allowed.', 'ParserError', 'EmptyPipeElement', 'ParseException');
      if (idx === 0 && /^[$'"(@0-9]/.test(seg)) {
        const v = evalExpr(seg.startsWith('@(') ? seg.slice(1) : seg, ctx);
        items = v == null ? [] : Array.isArray(v) ? v : [v];
      } else items = invoke(seg, ctx, items, idx === 0);
    });
    return items;
  }
  function invoke(seg, ctx, input, first) {
    try {
      return invokeInner(seg, ctx, input, first);
    } catch (e) {
      if (e instanceof PSError && !e.cmdName) {
        const nm = tokenize(seg)[0] || '';
        e.cmdName = (findCmdlet(nm) || {}).name || nm;
        e.seg = seg.trim();
      }
      throw e;
    }
  }
  function invokeInner(seg, ctx, input, first) {
    const toks = tokenize(seg);
    const name = toks[0];
    const spec = findCmdlet(name);
    if (spec) {
      if (ADONLY(spec.name) && !ctx.shell.host.isDC) throw notRecognized(name);
      if (spec.dcOnly && !ctx.shell.host.isDC) throw notRecognized(name);
      if (spec.clientOnly && ctx.shell.host.isDC) throw new PSError('This operation is not supported on a domain controller.', 'InvalidOperation', 'DomainControllerNotSupported', 'InvalidOperationException');
      const rest = toks.slice(1);
      if (spec.raw) return spec.run(rest, ctx, input, seg);
      const a = bind(spec, rest, ctx);
      Object.keys(spec.params).forEach((k) => {
        if (spec.params[k].mand && a[k] === undefined && !(spec.params[k].pipe && input.length))
          throw new PSError('Cannot process command because of one or more missing mandatory parameters: ' + k + '.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
      });
      try {
        return spec.run(a, ctx, input) || [];
      } catch (e) {
        if (e instanceof dir.DirError) throw fromDir(e, name, spec);
        throw e;
      }
    }
    const native = Lab.cmdNative && Lab.cmdNative[lc(name)];
    if (native) {
      const raw = seg.trim().slice(name.length).trim();
      const r = ctx.shell.runNative(name, raw);
      return r.map((l) => ({ __raw: [l] }));
    }
    throw notRecognized(name);
  }
  function notRecognized(name) {
    return new PSError("The term '" + name + "' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was included, verify that the path is correct and try again.", 'ObjectNotFound', 'CommandNotFoundException', 'CommandNotFoundException');
  }
  function fromDir(e, name, spec) {
    const cls = (spec ? spec.name : name).replace(/-/g, '');
    const map = {
      NotFound: ['ObjectNotFound', 'ActiveDirectoryCmdlet:Microsoft.ActiveDirectory.Management.ADIdentityNotFoundException,Microsoft.ActiveDirectory.Management.Commands.' + cls, 'ADIdentityNotFoundException'],
      AlreadyExists: ['ResourceExists', 'ActiveDirectoryServer:8305,Microsoft.ActiveDirectory.Management.Commands.' + cls, 'ADException'],
      Password: ['InvalidOperation', 'ActiveDirectoryServer:1325,Microsoft.ActiveDirectory.Management.Commands.' + cls, 'ADPasswordComplexityException'],
      Access: ['PermissionDenied', 'ActiveDirectoryServer:8344,Microsoft.ActiveDirectory.Management.Commands.' + cls, 'ADException'],
      NotLeaf: ['InvalidOperation', 'ActiveDirectoryServer:8213,Microsoft.ActiveDirectory.Management.Commands.' + cls, 'ADException'],
    };
    const m = map[e.code] || ['InvalidOperation', 'ActiveDirectoryServer:1,Microsoft.ActiveDirectory.Management.Commands.' + cls, 'ADException'];
    return new PSError(e.message, m[0], m[1], m[2]);
  }
  const nf = (ident) => new dir.DirError("Cannot find an object with identity: '" + (typeof ident === 'object' && ident ? ident.SamAccountName || ident.Name || ident.DistinguishedName : ident) + "' under: '" + D.dn + "'.", 'NotFound');

  /* ---- filters used by -Filter and Where-Object ---- */
  function makeFilter(text) {
    if (text && typeof text === 'object' && text.__sb !== undefined) text = text.__sb;
    text = String(text || '').trim();
    if (text === '*') return null;
    try { evalExpr(text, { obj: {}, vars: {}, shell: { host: {} } }); } catch (e) {
      if (e instanceof PSError && e.exc === 'ParseException')
        throw new PSError("Error parsing query: '" + text + "' Error Message: 'syntax error' at position: '1'.", 'ParserError', 'ActiveDirectoryCmdlet:Microsoft.ActiveDirectory.Management.ADFilterParsingException', 'ADFilterParsingException');
    }
    return (props) => truthy(evalExpr(text, { obj: props, vars: { _: props }, shell: { host: {}, user: '' } }));
  }
  function adGet(kind, a, input) {
    const pr = a.Properties && a.Properties.length ? a.Properties : null;
    if (a.Identity != null) {
      const o = dir.resolve(a.Identity, [kind]);
      if (!o || (kind === 'ou' && lc(typeof a.Identity === 'string' ? a.Identity : '') && !dir.dnOf(o))) throw nf(a.Identity);
      return [dir.view(o, pr)];
    }
    if (a.Filter != null) {
      const f = makeFilter(a.Filter);
      return dir.search(kind, { filter: f, base: a.SearchBase, scope: a.SearchScope }).map((o) => dir.view(o, pr));
    }
    if (input.length) return input.map((i) => { const o = dir.resolve(i, [kind]); if (!o) throw nf(i); return dir.view(o, pr); });
    throw new PSError('Cannot process command because of one or more missing mandatory parameters: Filter.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
  }
  const idParam = { pos: 0, type: 'obj', pipe: true };
  const need = (a, kinds, key) => {
    const o = dir.resolve(a[key || 'Identity'], kinds);
    if (!o) throw nf(a[key || 'Identity']);
    return o;
  };
  const targets = (a, kinds, input, key) => {
    key = key || 'Identity';
    if (a[key] != null) return [need(a, kinds, key)];
    return input.map((i) => { const o = dir.resolve(i, kinds); if (!o) throw nf(i); return o; });
  };
  const passthru = (a, objs) => (a.PassThru ? objs.map((o) => dir.view(o)) : []);

  /* ---- Active Directory cmdlets ---- */
  const SEARCH = { Identity: idParam, Filter: { type: 'str' }, Properties: { type: 'list' }, SearchBase: { type: 'str' }, SearchScope: { type: 'str' }, LDAPFilter: { type: 'str' } };
  def('Get-ADUser', { syn: 'Gets one or more Active Directory users.', params: Object.assign({}, SEARCH), run: (a, c, i) => adGet('user', a, i) });
  def('Get-ADGroup', { syn: 'Gets one or more Active Directory groups.', params: Object.assign({}, SEARCH), run: (a, c, i) => adGet('group', a, i) });
  def('Get-ADComputer', { syn: 'Gets one or more Active Directory computers.', params: Object.assign({}, SEARCH), run: (a, c, i) => adGet('computer', a, i) });
  def('Get-ADOrganizationalUnit', { syn: 'Gets one or more Active Directory organizational units.', params: Object.assign({}, SEARCH), run: (a, c, i) => {
    if (a.Identity != null) {
      const o = dir.resolve(a.Identity, ['ou']);
      if (!o || lc(dir.dnOf(o)) !== lc(typeof a.Identity === 'object' ? a.Identity.DistinguishedName || '' : a.Identity) && lc(o.guid) !== lc(a.Identity)) throw nf(a.Identity);
      return [dir.view(o, a.Properties)];
    }
    return adGet('ou', a, i);
  } });
  def('Get-ADGroupMember', { syn: 'Gets the members of an Active Directory group.', params: { Identity: { pos: 0, type: 'obj', mand: true, pipe: true }, Recursive: { type: 'switch' } },
    run(a, c, i) {
      const g = targets(a, ['group'], i)[0];
      const names = ['DistinguishedName', 'Name', 'ObjectClass', 'ObjectGUID', 'SamAccountName', 'SID'];
      return dir.membersOf(g, a.Recursive).map((m) => dir.view(m, null, names));
    } });
  def('Get-ADPrincipalGroupMembership', { syn: 'Gets the Active Directory groups that have a specified user, computer, group, or service account as a member.', params: { Identity: { pos: 0, type: 'obj', mand: true, pipe: true } },
    run(a, c, i) {
      const o = targets(a, ['user', 'computer', 'group'], i)[0];
      return dir.groupsOf(o, { implicit: true }).map((g) => dir.view(g, null, ['DistinguishedName', 'GroupCategory', 'GroupScope', 'Name', 'ObjectClass', 'ObjectGUID', 'SamAccountName', 'SID']));
    } });
  def('Get-ADDomain', { syn: 'Gets an Active Directory domain.', params: {}, run() {
    const v = {
      DistinguishedName: D.dn, DNSRoot: D.name, DomainMode: 'Windows2016Domain', DomainSID: D.sid, Forest: D.name,
      InfrastructureMaster: D.dcName.toLowerCase() + '.' + D.name, Name: D.netbios.toLowerCase(), NetBIOSName: D.netbios,
      ObjectClass: 'domainDNS', PDCEmulator: D.dcName.toLowerCase() + '.' + D.name, RIDMaster: D.dcName.toLowerCase() + '.' + D.name,
      UsersContainer: dir.DN_USERS, ComputersContainer: dir.DN_COMPUTERS, DomainControllersContainer: dir.DN_DC,
    };
    Object.defineProperty(v, '__type', { value: 'ADDomain' });
    return [v];
  } });
  def('Get-ADDomainController', { syn: 'Gets one or more Active Directory domain controllers.', params: { Filter: { type: 'str' }, Identity: { pos: 0, type: 'str' } }, run() {
    const dc = dir.data.computers.find((x) => x.isDC);
    const v = { ComputerObjectDN: dir.dnOf(dc), Domain: D.name, Forest: D.name, HostName: dc.name.toLowerCase() + '.' + D.name, IPv4Address: dc.ip, IsGlobalCatalog: true, IsReadOnly: false, Name: dc.name, OperatingSystem: dc.os, Site: 'Default-First-Site-Name' };
    Object.defineProperty(v, '__type', { value: 'ADDomainController' });
    return [v];
  } });

  const USER_SET = {
    GivenName: { type: 'str' }, Surname: { type: 'str' }, DisplayName: { type: 'str' }, Description: { type: 'str' },
    Department: { type: 'str' }, Title: { type: 'str' }, EmailAddress: { type: 'str' }, Office: { type: 'str' },
    UserPrincipalName: { type: 'str' }, Enabled: { type: 'bool' }, ChangePasswordAtLogon: { type: 'bool' }, PasswordNeverExpires: { type: 'bool' }, AccountExpirationDate: { type: 'str' },
  };
  def('New-ADUser', { syn: 'Creates an Active Directory user.', params: Object.assign({ Name: { pos: 0, type: 'str', mand: true }, SamAccountName: { type: 'str' }, Path: { type: 'str' }, AccountPassword: { type: 'secure' }, PassThru: { type: 'switch' } }, USER_SET),
    run(a) {
      const u = dir.createUser({ name: a.Name, sam: a.SamAccountName, given: a.GivenName, surname: a.Surname, display: a.DisplayName, upn: a.UserPrincipalName, container: a.Path || dir.DN_USERS, password: a.AccountPassword ? a.AccountPassword.__secure : null, enabled: a.Enabled, changePwd: a.ChangePasswordAtLogon, neverExpires: a.PasswordNeverExpires, accountExpires: a.AccountExpirationDate ? expiryOf(a.AccountExpirationDate) : null, department: a.Department, title: a.Title, description: a.Description, email: a.EmailAddress, office: a.Office });
      return passthru(a, [u]);
    } });
  def('Set-ADUser', { syn: 'Modifies an Active Directory user.', params: Object.assign({ Identity: Object.assign({ mand: true }, idParam), PassThru: { type: 'switch' } }, USER_SET),
    run(a, c, i) {
      const out = targets(a, ['user'], i).map((u) => {
        const ch = {};
        const map = { GivenName: 'given', Surname: 'surname', DisplayName: 'display', Description: 'description', Department: 'department', Title: 'title', EmailAddress: 'email', Office: 'office', UserPrincipalName: 'upn', Enabled: 'enabled', ChangePasswordAtLogon: 'mustChange', PasswordNeverExpires: 'neverExpires' };
        if (a.AccountExpirationDate !== undefined) ch.accountExpires = expiryOf(a.AccountExpirationDate);
        Object.keys(map).forEach((k) => { if (a[k] !== undefined) ch[map[k]] = a[k]; });
        dir.update(u, ch);
        return u;
      });
      return passthru(a, out);
    } });
  def('Remove-ADUser', { syn: 'Removes an Active Directory user.', params: { Identity: Object.assign({ mand: true }, idParam), Confirm: { type: 'switch' } }, run(a, c, i) { targets(a, ['user'], i).forEach((u) => dir.remove(u)); } });
  def('New-ADGroup', { syn: 'Creates an Active Directory group.', params: { Name: { pos: 0, type: 'str', mand: true }, GroupScope: { pos: 1, type: 'str', mand: true }, GroupCategory: { type: 'str' }, SamAccountName: { type: 'str' }, Path: { type: 'str' }, Description: { type: 'str' }, PassThru: { type: 'switch' } },
    run(a) {
      const sc = { global: 'Global', domainlocal: 'DomainLocal', universal: 'Universal' }[lc(a.GroupScope)] || a.GroupScope;
      const cat = a.GroupCategory ? { security: 'Security', distribution: 'Distribution' }[lc(a.GroupCategory)] || a.GroupCategory : 'Security';
      const g = dir.createGroup({ name: a.Name, sam: a.SamAccountName, scope: sc, category: cat, container: a.Path || dir.DN_USERS, description: a.Description });
      return passthru(a, [g]);
    } });
  def('Set-ADGroup', { syn: 'Modifies an Active Directory group.', params: { Identity: Object.assign({ mand: true }, idParam), Description: { type: 'str' }, GroupScope: { type: 'str' }, GroupCategory: { type: 'str' }, PassThru: { type: 'switch' } },
    run(a, c, i) {
      const out = targets(a, ['group'], i).map((g) => {
        const ch = {};
        if (a.Description !== undefined) ch.description = a.Description;
        if (a.GroupScope) ch.scope = { global: 'Global', domainlocal: 'DomainLocal', universal: 'Universal' }[lc(a.GroupScope)] || a.GroupScope;
        if (a.GroupCategory) ch.category = { security: 'Security', distribution: 'Distribution' }[lc(a.GroupCategory)] || a.GroupCategory;
        return dir.update(g, ch);
      });
      return passthru(a, out);
    } });
  def('Remove-ADGroup', { syn: 'Removes an Active Directory group.', params: { Identity: Object.assign({ mand: true }, idParam), Confirm: { type: 'switch' } }, run(a, c, i) { targets(a, ['group'], i).forEach((g) => dir.remove(g)); } });
  def('Add-ADGroupMember', { syn: 'Adds one or more members to an Active Directory group.', params: { Identity: { pos: 0, type: 'obj', mand: true }, Members: { pos: 1, type: 'list', mand: true, pipe: true }, PassThru: { type: 'switch' } },
    run(a, c, i) {
      const g = need(a, ['group']);
      const list = (a.Members || []).concat(i);
      list.forEach((m) => { const o = dir.resolve(m, ['user', 'group', 'computer']); if (!o) throw nf(m); dir.addMember(g, o); });
    } });
  def('Remove-ADGroupMember', { syn: 'Removes one or more members from an Active Directory group.', params: { Identity: { pos: 0, type: 'obj', mand: true }, Members: { pos: 1, type: 'list', mand: true, pipe: true }, Confirm: { type: 'switch' } },
    run(a, c, i) {
      const g = need(a, ['group']);
      (a.Members || []).concat(i).forEach((m) => { const o = dir.resolve(m, ['user', 'group', 'computer']); if (!o) throw nf(m); dir.removeMember(g, o); });
    } });
  def('New-ADOrganizationalUnit', { syn: 'Creates an Active Directory organizational unit.', params: { Name: { pos: 0, type: 'str', mand: true }, Path: { type: 'str' }, Description: { type: 'str' }, ProtectedFromAccidentalDeletion: { type: 'bool' }, PassThru: { type: 'switch' } },
    run(a) { const o = dir.createOU({ name: a.Name, parent: a.Path || D.dn, description: a.Description, protected: a.ProtectedFromAccidentalDeletion }); return passthru(a, [o]); } });
  def('Set-ADOrganizationalUnit', { syn: 'Modifies an Active Directory organizational unit.', params: { Identity: Object.assign({ mand: true }, idParam), Description: { type: 'str' }, ProtectedFromAccidentalDeletion: { type: 'bool' }, PassThru: { type: 'switch' } },
    run(a, c, i) {
      const out = targets(a, ['ou'], i).map((o) => {
        const ch = {};
        if (a.Description !== undefined) ch.description = a.Description;
        if (a.ProtectedFromAccidentalDeletion !== undefined) ch.protected = a.ProtectedFromAccidentalDeletion;
        return dir.update(o, ch);
      });
      return passthru(a, out);
    } });
  def('Remove-ADOrganizationalUnit', { syn: 'Removes an Active Directory organizational unit.', params: { Identity: Object.assign({ mand: true }, idParam), Recursive: { type: 'switch' }, Confirm: { type: 'switch' } }, run(a, c, i) { targets(a, ['ou'], i).forEach((o) => dir.remove(o, { recursive: a.Recursive })); } });
  def('New-ADComputer', { syn: 'Creates a new Active Directory computer object.', params: { Name: { pos: 0, type: 'str', mand: true }, SamAccountName: { type: 'str' }, Path: { type: 'str' }, Description: { type: 'str' }, Enabled: { type: 'bool' }, PassThru: { type: 'switch' } },
    run(a) { const o = dir.createComputer({ name: a.Name, container: a.Path || dir.DN_COMPUTERS, description: a.Description, enabled: a.Enabled }); return passthru(a, [o]); } });
  def('Set-ADComputer', { syn: 'Modifies an Active Directory computer.', params: { Identity: Object.assign({ mand: true }, idParam), Description: { type: 'str' }, Enabled: { type: 'bool' }, PassThru: { type: 'switch' } },
    run(a, c, i) {
      const out = targets(a, ['computer'], i).map((o) => {
        const ch = {};
        if (a.Description !== undefined) ch.description = a.Description;
        if (a.Enabled !== undefined) ch.enabled = a.Enabled;
        return dir.update(o, ch);
      });
      return passthru(a, out);
    } });
  def('Remove-ADComputer', { syn: 'Removes an Active Directory computer.', params: { Identity: Object.assign({ mand: true }, idParam), Confirm: { type: 'switch' } }, run(a, c, i) { targets(a, ['computer'], i).forEach((o) => dir.remove(o)); } });
  def('Move-ADObject', { syn: 'Moves an Active Directory object or a container of objects to a different container or domain.', params: { Identity: Object.assign({ mand: true }, idParam), TargetPath: { type: 'str', mand: true }, Confirm: { type: 'switch' } },
    run(a, c, i) { targets(a, null, i).forEach((o) => dir.move(o, a.TargetPath)); } });
  def('Rename-ADObject', { syn: 'Changes the name of an Active Directory object.', params: { Identity: Object.assign({ mand: true }, idParam), NewName: { pos: 1, type: 'str', mand: true } }, run(a, c, i) { targets(a, null, i).forEach((o) => dir.rename(o, a.NewName)); } });
  def('Enable-ADAccount', { syn: 'Enables an Active Directory account.', params: { Identity: Object.assign({ mand: true }, idParam) }, run(a, c, i) { targets(a, ['user', 'computer'], i).forEach((o) => dir.update(o, { enabled: true })); } });
  def('Disable-ADAccount', { syn: 'Disables an Active Directory account.', params: { Identity: Object.assign({ mand: true }, idParam) }, run(a, c, i) { targets(a, ['user', 'computer'], i).forEach((o) => dir.update(o, { enabled: false })); } });
  def('Unlock-ADAccount', { syn: 'Unlocks an Active Directory account.', params: { Identity: Object.assign({ mand: true }, idParam) }, run(a, c, i) { targets(a, ['user'], i).forEach((o) => dir.update(o, { locked: false })); } });
  def('Set-ADAccountPassword', { syn: 'Modifies the password of an Active Directory account.', params: { Identity: Object.assign({ mand: true }, idParam), NewPassword: { type: 'secure' }, Reset: { type: 'switch' }, OldPassword: { type: 'secure' } },
    run(a) {
      const u = need(a, ['user']);
      if (!a.Reset) throw new PSError('Specify -Reset together with -NewPassword to set a password without the old one.', 'InvalidArgument', 'ResetRequired', 'ParameterBindingException');
      if (!a.NewPassword) throw new PSError('Cannot process command because of one or more missing mandatory parameters: NewPassword.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
      dir.setPassword(u, a.NewPassword.__secure, {});
    } });
  def('Search-ADAccount', { syn: 'Gets Active Directory user, computer, or service accounts.', params: { LockedOut: { type: 'switch' }, AccountDisabled: { type: 'switch' }, PasswordNeverExpires: { type: 'switch' }, PasswordExpired: { type: 'switch' }, AccountExpired: { type: 'switch' }, UsersOnly: { type: 'switch' }, ComputersOnly: { type: 'switch' }, SearchBase: { type: 'str' } },
    run(a) {
      const kinds = a.ComputersOnly ? ['computer'] : a.UsersOnly || a.PasswordExpired || a.AccountExpired ? ['user'] : ['user', 'computer'];
      let out = [];
      kinds.forEach((k) => {
        out = out.concat(dir.search(k, { base: a.SearchBase, filter: (p) => (a.LockedOut ? p.LockedOut === true : a.AccountDisabled ? p.Enabled === false : a.PasswordNeverExpires ? p.PasswordNeverExpires === true : a.PasswordExpired ? p.PasswordExpired === true : a.AccountExpired ? !!p.AccountExpirationDate && p.AccountExpirationDate.getTime() < Date.now() : true) }));
      });
      return out.map((o) => dir.view(o, ['LastLogonDate']));
    } });
  def('ConvertTo-SecureString', { syn: 'Converts plain text to secure strings.', params: { String: { pos: 0, type: 'str', mand: true, pipe: true }, AsPlainText: { type: 'switch' }, Force: { type: 'switch' } },
    run(a, c, i) {
      const s = a.String != null ? a.String : str(i[0]);
      if (!a.AsPlainText) throw new PSError('Key not valid for use in specified state.', 'InvalidArgument', 'ImportSecureString_InvalidArgument_CryptographicError', 'CryptographicException');
      if (!a.Force) throw new PSError('The system cannot protect plain text output. To suppress this warning and convert a plain text string to a secure string, use the Force parameter.', 'InvalidArgument', 'ImportSecureString_UsingPlainText', 'ArgumentException');
      const v = { __secure: s };
      Object.defineProperty(v, '__type', { value: 'SecureString' });
      return [v];
    } });

  /* ---- generic cmdlets ---- */
  def('Select-Object', { syn: 'Selects objects or object properties.', params: { Property: { pos: 0, type: 'obj' }, First: { type: 'int' }, Last: { type: 'int' }, Skip: { type: 'int' }, ExpandProperty: { type: 'str' }, Unique: { type: 'switch' } },
    run(a, ctx, input) {
      let items = input.slice();
      if (a.Skip) items = items.slice(a.Skip);
      if (a.First != null) items = items.slice(0, a.First);
      if (a.Last != null) items = items.slice(-a.Last);
      if (a.ExpandProperty) {
        const r = [];
        items.forEach((it) => { const v = getProp(it, a.ExpandProperty); if (Array.isArray(v)) r.push(...v); else if (v != null) r.push(v); });
        return a.Unique ? Array.from(new Set(r.map((x) => str(x)))) : r;
      }
      if (a.Property == null) return items;
      const props = Array.isArray(a.Property) ? a.Property : [a.Property];
      const out = items.map((it) => {
        const o = {};
        props.forEach((p) => {
          if (p && p.__hash) {
            const h = p.__hash;
            const nm = h.Name || h.N || h.n || h.Label || h.name || h.l || 'Property';
            const ex = h.Expression || h.E || h.e || h.expression;
            o[str(nm)] = ex && ex.__sb !== undefined ? unwrap(runPipeline(ex.__sb, child(ctx, it))) : ex;
          } else if (p === '*') Object.keys(it).forEach((k) => (o[k] = it[k]));
          else if (typeof p === 'string' && p.includes('*')) {
            const re = wildcard(p);
            Object.keys(it).filter((k) => re.test(k)).forEach((k) => (o[k] = it[k]));
          } else {
            const k = it && typeof it === 'object' ? Object.keys(it).find((x) => lc(x) === lc(p)) : undefined;
            o[k || p] = k ? it[k] : null;
          }
        });
        return o;
      });
      if (a.Unique) { const seen = new Set(); return out.filter((o) => { const k = JSON.stringify(o); if (seen.has(k)) return false; seen.add(k); return true; }); }
      return out;
    } });
  function child(ctx, item) {
    const vars = Object.create(ctx.vars);
    vars._ = item;
    return { shell: ctx.shell, vars, display: ctx.display, obj: undefined };
  }
  def('Where-Object', { syn: 'Selects objects from a collection based on their property values.', raw: true, params: {}, run(toks, ctx, input) {
    if (!toks.length) throw new PSError('Cannot process command because of one or more missing mandatory parameters: FilterScript.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
    let expr = toks.join(' ');
    if (toks[0][0] === '{') expr = toks[0].slice(1, -1);
    return input.filter((it) => {
      const cx = child(ctx, it);
      cx.obj = it;
      return truthy(evalExpr(expr, cx));
    });
  } });
  def('ForEach-Object', { syn: 'Performs an operation against each item in a collection of input objects.', raw: true, params: {}, run(toks, ctx, input) {
    const body = toks.join(' ').trim();
    if (!body) throw new PSError("Cannot process command because of one or more missing mandatory parameters: Process.", 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
    const src = body[0] === '{' && body.endsWith('}') ? body.slice(1, -1) : body;
    let out = [];
    input.forEach((it) => {
      const cx = child(ctx, it);
      splitTop(src, ';').forEach((st) => { out = out.concat(runPipeline(st, cx)); });
    });
    return out;
  } });
  def('Sort-Object', { syn: 'Sorts objects by property values.', params: { Property: { pos: 0, type: 'list' }, Descending: { type: 'switch' }, Unique: { type: 'switch' } }, run(a, c, input) {
    const props = a.Property && a.Property.length ? a.Property : null;
    const arr = input.slice().sort((x, y) => {
      if (!props) return cmpNum(x, y);
      for (const p of props) { const r = cmpNum(getProp(x, p), getProp(y, p)); if (r) return r; }
      return 0;
    });
    if (a.Descending) arr.reverse();
    return arr;
  } });
  def('Measure-Object', { syn: 'Calculates the numeric properties of objects, and the characters, words, and lines in string objects.', params: { Property: { pos: 0, type: 'str' }, Sum: { type: 'switch' }, Average: { type: 'switch' }, Maximum: { type: 'switch' }, Minimum: { type: 'switch' } }, run(a, c, input) {
    const o = { Count: input.length, Average: null, Sum: null, Maximum: null, Minimum: null, Property: a.Property || null };
    if (a.Property) {
      const nums = input.map((x) => Number(getProp(x, a.Property))).filter((n) => !isNaN(n));
      if (nums.length) {
        if (a.Sum) o.Sum = nums.reduce((s, n) => s + n, 0);
        if (a.Average) o.Average = nums.reduce((s, n) => s + n, 0) / nums.length;
        if (a.Maximum) o.Maximum = Math.max(...nums);
        if (a.Minimum) o.Minimum = Math.min(...nums);
      }
    }
    Object.defineProperty(o, '__view', { value: 'list' });
    return [o];
  } });
  def('Group-Object', { syn: 'Groups objects that contain the same value for specified properties.', params: { Property: { pos: 0, type: 'list' }, NoElement: { type: 'switch' } }, run(a, c, input) {
    const groups = new Map();
    input.forEach((it) => {
      const k = (a.Property || []).map((p) => str(getProp(it, p))).join(', ');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    });
    const out = [];
    groups.forEach((v, k) => { const o = { Count: v.length, Name: k }; if (!a.NoElement) o.Group = v; out.push(o); });
    return out.sort((x, y) => cmpNum(x.Name, y.Name));
  } });
  def('Format-Table', { syn: 'Formats the output as a table.', params: { Property: { pos: 0, type: 'list' }, AutoSize: { type: 'switch' }, Wrap: { type: 'switch' } }, run: (a, c, i) => [{ __fmt: 'table', items: i, props: a.Property }] });
  def('Format-List', { syn: 'Formats the output as a list of properties.', params: { Property: { pos: 0, type: 'list' } }, run: (a, c, i) => [{ __fmt: 'list', items: i, props: a.Property }] });
  def('Out-Null', { syn: 'Hides the output instead of sending it down the pipeline.', params: {}, run: () => [] });
  def('Out-String', { syn: 'Sends objects to the host as a series of strings.', params: {}, run: (a, c, i) => [renderItems(i, c).map((l) => (typeof l === 'string' ? l : l.text)).join('\n')] });
  def('Write-Output', { syn: 'Sends the specified objects to the next command in the pipeline.', params: { InputObject: { pos: 0, type: 'obj' } }, run: (a, c, i) => (a.InputObject !== undefined ? (Array.isArray(a.InputObject) ? a.InputObject : [a.InputObject]) : i) });
  def('Write-Host', { syn: 'Writes customized output to a host.', raw: true, params: {}, run(toks, ctx) {
    const parts = toks.filter((t) => !/^-(ForegroundColor|BackgroundColor|NoNewline|Separator)/i.test(t)).map((t) => str(evalToken(t, ctx)));
    ctx.display.push(parts.join(' '));
    return [];
  } });
  def('Write-Warning', { syn: 'Writes a warning message.', raw: true, params: {}, run(toks, ctx) { ctx.display.push({ text: 'WARNING: ' + toks.map((t) => str(evalToken(t, ctx))).join(' '), cls: 'warn' }); return []; } });
  def('Get-Date', { syn: 'Gets the current date and time.', params: { Format: { type: 'str' } }, run(a) {
    const n = new Date();
    if (a.Format) {
      const p = (x, l) => String(x).padStart(l || 2, '0');
      return [a.Format.replace(/yyyy|MM|dd|HH|mm|ss/g, (t) => ({ yyyy: n.getFullYear(), MM: p(n.getMonth() + 1), dd: p(n.getDate()), HH: p(n.getHours()), mm: p(n.getMinutes()), ss: p(n.getSeconds()) }[t]))];
    }
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const mon = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    let h = n.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return [{ __raw: [days[n.getDay()] + ', ' + mon[n.getMonth()] + ' ' + n.getDate() + ', ' + n.getFullYear() + ' ' + h + ':' + String(n.getMinutes()).padStart(2, '0') + ':' + String(n.getSeconds()).padStart(2, '0') + ' ' + ap] }];
  } });
  def('Clear-Host', { syn: 'Clears the display in the host program.', params: {}, run(a, c) { c.shell.signal.clear = true; return []; } });
  def('Test-Connection', { syn: 'Sends ICMP echo request packets (pings) to one or more computers.', params: { ComputerName: { pos: 0, type: 'str', mand: true }, Count: { type: 'int' }, Quiet: { type: 'switch' } }, run(a, c) {
    const t = c.shell.resolveHost(a.ComputerName);
    if (!t || !t.reachable) {
      if (a.Quiet) return [false];
      throw new PSError('Testing connection to computer \'' + a.ComputerName + '\' failed: ' + (t ? 'Error due to lack of resources' : 'No such host is known'), 'ResourceUnavailable', 'TestConnectionException', 'PingException');
    }
    if (a.Quiet) return [true];
    const out = [];
    for (let k = 0; k < (a.Count || 4); k++) {
      const o = { Source: c.shell.host.name, Destination: a.ComputerName, IPV4Address: t.ip, IPV6Address: '', Bytes: 32, 'Time(ms)': 1 + (k % 3) };
      Object.defineProperty(o, '__view', { value: 'table' });
      out.push(o);
    }
    return out;
  } });
  const SERVICES = [
    ['ADWS', 'Active Directory Web Services'], ['DFSR', 'DFS Replication'], ['Dnscache', 'DNS Client'], ['DNS', 'DNS Server'],
    ['EventLog', 'Windows Event Log'], ['KDC', 'Kerberos Key Distribution Center'], ['LanmanServer', 'Server'],
    ['LanmanWorkstation', 'Workstation'], ['Netlogon', 'Netlogon'], ['NTDS', 'Active Directory Domain Services'],
    ['Spooler', 'Print Spooler'], ['W32Time', 'Windows Time'], ['WinRM', 'Windows Remote Management (WS-Management)'],
  ];
  const svcState = {};
  SERVICES.forEach((s) => (svcState[s[0]] = 'Running'));
  const svcFilter = (a) => SERVICES.filter((s) => !a.Name || (a.Name || []).some((n) => wildcard(n).test(s[0]) || wildcard(n).test(s[1])));
  def('Get-Service', { syn: 'Gets the services on the computer.', dcOnly: false, params: { Name: { pos: 0, type: 'list' } }, run(a) {
    const r = svcFilter(a);
    if (a.Name && !r.length) throw new PSError("Cannot find any service with service name '" + a.Name[0] + "'.", 'ObjectNotFound', 'NoServiceFoundForGivenName', 'ServiceCommandException');
    return r.map((s) => ({ Status: svcState[s[0]], Name: s[0], DisplayName: s[1] }));
  } });
  [['Start-Service', 'Running'], ['Stop-Service', 'Stopped'], ['Restart-Service', 'Running']].forEach(([n, st]) =>
    def(n, { syn: n.split('-')[0] + 's a service.', params: { Name: { pos: 0, type: 'list', mand: true }, PassThru: { type: 'switch' } }, run(a) {
      const r = svcFilter(a);
      if (!r.length) throw new PSError("Cannot find any service with service name '" + a.Name[0] + "'.", 'ObjectNotFound', 'NoServiceFoundForGivenName', 'ServiceCommandException');
      r.forEach((s) => (svcState[s[0]] = st));
      return a.PassThru ? r.map((s) => ({ Status: svcState[s[0]], Name: s[0], DisplayName: s[1] })) : [];
    } }));
  def('Get-Command', { syn: 'Gets all commands.', params: { Name: { pos: 0, type: 'str' } }, run(a, c) {
    const re = wildcard(a.Name || '*');
    return Object.keys(cmdlets).map((k) => cmdlets[k]).filter((s) => re.test(s.name) && (c.shell.host.isDC || !ADONLY(s.name))).sort((x, y) => (x.name < y.name ? -1 : 1)).map((s) => ({ CommandType: 'Cmdlet', Name: s.name, Version: '1.0.0.0', Source: /AD/.test(s.name) ? 'ActiveDirectory' : 'Microsoft.PowerShell.Utility' }));
  } });
  def('Get-Help', { syn: 'Displays information about PowerShell commands and concepts.', params: { Name: { pos: 0, type: 'str' } }, run(a, c) {
    if (!a.Name) return [{ __raw: ['', 'TOPIC', '    Windows PowerShell Help System', '', 'SHORT DESCRIPTION', '    Use Get-Command to list the cmdlets available in this lab,', '    and Get-Help <cmdlet> for the syntax of one cmdlet.', ''] }];
    const s = findCmdlet(a.Name);
    if (!s) throw new PSError('Get-Help could not find ' + a.Name + ' in a help file in this session.', 'ObjectNotFound', 'HelpNotFound', 'HelpNotFoundException');
    const ps = Object.keys(s.params).map((k) => '[-' + k + (s.params[k].type === 'switch' ? '' : ' <' + typeName(s.params[k].type).replace('System.', '') + '>') + ']');
    return [{ __raw: ['', 'NAME', '    ' + s.name, '', 'SYNOPSIS', '    ' + (s.syn || ''), '', 'SYNTAX', '    ' + s.name + ' ' + ps.join(' '), ''] }];
  } });

  /* ================= v2 cmdlets: files, CSV, events, recycle bin, policy, join ================= */
  function expiryOf(v) {
    const t = str(v).trim();
    if (!t) return null;
    const d = new Date(t);
    if (isNaN(d.getTime())) throw new PSError("Cannot convert value \"" + t + "\" to type \"System.DateTime\".", 'InvalidData', 'ParameterArgumentTransformationError', 'ParameterBindingArgumentTransformationException');
    return d.toISOString();
  }
  const fsErr = (msg, path) => new PSError(msg.replace('Cannot find path because it does not exist.', "Cannot find path '" + path + "' because it does not exist."), 'ObjectNotFound', 'PathNotFound', 'ItemNotFoundException');
  const credOf = (v, pn) => {
    if (v && typeof v === 'object' && v.__cred) return v.__cred;
    throw new PSError("Cannot process argument transformation on parameter '" + pn + "'. Use New-Object System.Management.Automation.PSCredential(\"CORP\\Administrator\", $securePassword) to build a credential.", 'InvalidData', 'ParameterArgumentTransformationError', 'ParameterBindingArgumentTransformationException');
  };
  const cwdParts = (ctx, p) => ctx.shell.resolvePath(p);

  def('Get-Location', { syn: 'Gets information about the current working location.', params: {}, run: (a, c) => [{ __raw: ['', 'Path', '----', c.shell.cwdStr(), ''] }] });
  def('Set-Location', { syn: 'Sets the current working location.', params: { Path: { pos: 0, type: 'str' } }, run(a, c) { const r = c.shell.cd(a.Path || ''); if (r) throw new PSError('Cannot find path \'' + a.Path + '\' because it does not exist.', 'ObjectNotFound', 'PathNotFound', 'ItemNotFoundException'); return []; } });
  def('Get-ChildItem', { syn: 'Gets the items and child items in one or more specified locations.', params: { Path: { pos: 0, type: 'str' } }, run(a, c) { return [{ __raw: c.shell.psDir(a.Path) }]; } });
  def('Get-Content', { syn: 'Gets the content of the item at the specified location.', params: { Path: { pos: 0, type: 'str', mand: true }, TotalCount: { type: 'int' }, First: { type: 'int' }, Tail: { type: 'int' } }, run(a, c) {
    const t = Lab.vfs.read(c.shell.host, cwdParts(c, a.Path));
    if (t === null) throw fsErr('Cannot find path because it does not exist.', a.Path);
    let lines = t.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const n = a.TotalCount != null ? a.TotalCount : a.First;
    if (n != null) lines = lines.slice(0, n);
    if (a.Tail != null) lines = lines.slice(-a.Tail);
    return lines;
  } });
  const toText = (items, ctx) => renderItems(items, ctx).map((l) => (typeof l === 'string' ? l : l.text)).join('\r\n');
  const writeOut = (ctx, path, text, append) => {
    const e = Lab.vfs.write(ctx.shell.host, cwdParts(ctx, path), text, append);
    if (e) throw new PSError(e + " ('" + path + "')", 'OpenError', 'FileOpenFailure', 'DirectoryNotFoundException');
  };
  def('Set-Content', { syn: 'Writes new content or replaces existing content in a file.', params: { Path: { pos: 0, type: 'str', mand: true }, Value: { pos: 1, type: 'obj', pipe: true } }, run(a, c, i) {
    const items = a.Value !== undefined ? (Array.isArray(a.Value) ? a.Value : [a.Value]) : i;
    writeOut(c, a.Path, items.map(str).join('\r\n') + '\r\n', false);
  } });
  def('Add-Content', { syn: 'Appends content to a file.', params: { Path: { pos: 0, type: 'str', mand: true }, Value: { pos: 1, type: 'obj', pipe: true } }, run(a, c, i) {
    const items = a.Value !== undefined ? (Array.isArray(a.Value) ? a.Value : [a.Value]) : i;
    writeOut(c, a.Path, items.map(str).join('\r\n') + '\r\n', true);
  } });
  def('Out-File', { syn: 'Sends output to a file.', params: { FilePath: { pos: 0, type: 'str', mand: true }, Append: { type: 'switch' } }, run(a, c, i) { writeOut(c, a.FilePath, toText(i, c) + '\r\n', a.Append); } });
  def('Remove-Item', { syn: 'Deletes the specified items.', params: { Path: { pos: 0, type: 'str', mand: true }, Recurse: { type: 'switch' }, Force: { type: 'switch' } }, run(a, c) {
    const e = Lab.vfs.remove(c.shell.host, cwdParts(c, a.Path), a.Recurse);
    if (e) throw fsErr(e, a.Path);
  } });
  def('New-Item', { syn: 'Creates a new item.', params: { Path: { pos: 0, type: 'str' }, Name: { type: 'str' }, ItemType: { type: 'str' }, Value: { type: 'str' } }, run(a, c) {
    const parts = cwdParts(c, a.Name ? (a.Path ? a.Path + '\\' : '') + a.Name : a.Path || '');
    const isDir = /^dir/i.test(a.ItemType || '');
    const e = isDir ? Lab.vfs.mkdir(c.shell.host, parts) : Lab.vfs.write(c.shell.host, parts, a.Value || '', false);
    if (e) throw new PSError(e, 'WriteError', 'NewItemIOError', 'IOException');
    return [{ __raw: c.shell.psDir(parts.slice(0, -1).join('\\') ? 'C:\\' + parts.slice(0, -1).join('\\') : 'C:\\') }];
  } });
  def('Test-Path', { syn: 'Determines whether all elements of a path exist.', params: { Path: { pos: 0, type: 'str', mand: true } }, run: (a, c) => [!!Lab.vfs.get(c.shell.host, cwdParts(c, a.Path))] });
  def('Copy-Item', { syn: 'Copies an item from one location to another.', params: { Path: { pos: 0, type: 'str', mand: true }, Destination: { pos: 1, type: 'str', mand: true } }, run(a, c) {
    const e = Lab.vfs.copy(c.shell.host, cwdParts(c, a.Path), cwdParts(c, a.Destination));
    if (e) throw fsErr(e, a.Path);
  } });

  def('Import-Csv', { syn: 'Creates table-like custom objects from the items in a CSV file.', params: { Path: { pos: 0, type: 'str', mand: true }, Delimiter: { type: 'str' } }, run(a, c) {
    const t = Lab.vfs.read(c.shell.host, cwdParts(c, a.Path));
    if (t === null) throw fsErr('Cannot find path because it does not exist.', a.Path);
    const rows = Lab.csv.parse(t, a.Delimiter || ',');
    if (!rows.length) return [];
    const head = rows[0];
    return rows.slice(1).map((r) => { const o = {}; head.forEach((h, k) => (o[h] = r[k] !== undefined ? r[k] : '')); return o; });
  } });
  def('Export-Csv', { syn: 'Converts objects into a series of CSV strings and saves them in a file.', params: { Path: { pos: 0, type: 'str', mand: true }, NoTypeInformation: { type: 'switch' }, Delimiter: { type: 'str' }, Append: { type: 'switch' } }, run(a, c, i) {
    const objs = i.filter((x) => x && typeof x === 'object');
    if (!objs.length) return [];
    const dl = a.Delimiter || ',';
    const keys = Object.keys(objs[0]);
    const cell = (v) => Lab.csv.quote(Array.isArray(v) ? v.map(fmtVal).join(';') : fmtVal(v));
    const lines = [];
    if (!a.NoTypeInformation) lines.push('#TYPE Selected.' + (objs[0].__type ? 'Microsoft.ActiveDirectory.Management.' + objs[0].__type : 'System.Management.Automation.PSCustomObject'));
    lines.push(keys.map((k) => Lab.csv.quote(k)).join(dl));
    objs.forEach((o) => lines.push(keys.map((k) => cell(o[k])).join(dl)));
    writeOut(c, a.Path, lines.join('\r\n') + '\r\n', a.Append);
  } });

  /* event logs */
  const evView = (e) => {
    const v = {
      TimeCreated: new Date(e.time), Id: e.id, LevelDisplayName: 'Information', ProviderName: 'Microsoft-Windows-Security-Auditing',
      MachineName: e.computer.toLowerCase() + '.' + D.name, KeywordsDisplayNames: [e.level], TaskDisplayName: (dir.EV[e.id] || [])[1] || '', Message: dir.eventMessage(e),
    };
    Object.defineProperty(v, '__cols', { value: ['TimeCreated', 'Id', 'LevelDisplayName', 'Message'] });
    Object.defineProperty(v, '__type', { value: 'EventLogRecord' });
    return v;
  };
  const evHost = (name, c) => {
    const m = name ? dir.machineByName(String(name).replace(/\.corp\.local$/i, '')) : c.shell.host;
    if (!m || !m.online) throw new PSError("The RPC server is unavailable. (Exception from HRESULT: 0x800706BA)", 'ObjectNotFound', 'ComputerNotFound', 'EventLogException');
    if (!c.shell.isLocalAdmin) throw new PSError('Attempted to perform an unauthorized operation.', 'InvalidOperation', 'System.UnauthorizedAccessException', 'UnauthorizedAccessException');
    return m;
  };
  def('Get-WinEvent', { syn: 'Gets events from event logs.', params: { LogName: { pos: 0, type: 'list' }, FilterHashtable: { type: 'obj' }, MaxEvents: { type: 'int' }, ComputerName: { type: 'str' } }, run(a, c) {
    const m = evHost(a.ComputerName, c);
    const h = a.FilterHashtable && a.FilterHashtable.__hash ? a.FilterHashtable.__hash : {};
    const ln = lc(str(h.LogName || (a.LogName && a.LogName[0]) || 'Security'));
    if (ln !== 'security') return [];
    let evs = dir.eventsFor(m.name);
    const ids = h.Id !== undefined ? (Array.isArray(h.Id) ? h.Id : [h.Id]).map(Number) : null;
    if (ids) evs = evs.filter((e) => ids.includes(e.id));
    const st = h.StartTime ? new Date(str(h.StartTime)) : null;
    const en = h.EndTime ? new Date(str(h.EndTime)) : null;
    if (st && !isNaN(st)) evs = evs.filter((e) => new Date(e.time) >= st);
    if (en && !isNaN(en)) evs = evs.filter((e) => new Date(e.time) <= en);
    if (a.MaxEvents) evs = evs.slice(0, a.MaxEvents);
    if (!evs.length && (ids || st)) throw new PSError('No events were found that match the specified selection criteria.', 'ObjectNotFound', 'NoMatchingEventsFound,Microsoft.PowerShell.Commands.GetWinEventCommand', 'Exception');
    return evs.map(evView);
  } });
  def('Get-EventLog', { syn: 'Gets the events in an event log.', params: { LogName: { pos: 0, type: 'str', mand: true }, Newest: { type: 'int' }, InstanceId: { type: 'list' }, EntryType: { type: 'str' }, Message: { type: 'str' }, After: { type: 'str' }, ComputerName: { type: 'str' } }, run(a, c) {
    const m = evHost(a.ComputerName, c);
    if (lc(a.LogName) !== 'security') return [];
    let evs = dir.eventsFor(m.name);
    if (a.InstanceId && a.InstanceId.length) evs = evs.filter((e) => a.InstanceId.map(Number).includes(e.id));
    if (a.EntryType) evs = evs.filter((e) => lc(e.level.includes('Failure') ? 'FailureAudit' : 'SuccessAudit') === lc(a.EntryType));
    if (a.Message) { const re = wildcard(a.Message); evs = evs.filter((e) => re.test(dir.eventMessage(e).replace(/\s+/g, ' '))); }
    if (a.After) { const t = new Date(a.After); if (!isNaN(t)) evs = evs.filter((e) => new Date(e.time) > t); }
    if (a.Newest) evs = evs.slice(0, a.Newest);
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return evs.map((e) => {
      const t = new Date(e.time), p2 = (n) => String(n).padStart(2, '0');
      const v = { Index: e.n, Time: mon[t.getMonth()] + ' ' + p2(t.getDate()) + ' ' + p2(t.getHours()) + ':' + p2(t.getMinutes()), EntryType: e.level.includes('Failure') ? 'FailureAudit' : 'SuccessAudit', Source: 'Microsoft-Windows-Security-Auditing', InstanceID: e.id, Message: dir.eventMessage(e), TimeGenerated: t };
      Object.defineProperty(v, '__cols', { value: ['Index', 'Time', 'EntryType', 'Source', 'InstanceID', 'Message'] });
      return v;
    });
  } });

  /* recycle bin */
  const delProps = (e) => {
    const sn = e.snapshot;
    return { Name: e.name, DistinguishedName: dir.deletedDn(e), ObjectClass: ({ user: 'user', group: 'group', computer: 'computer', ou: 'organizationalUnit' })[e.kind], ObjectGUID: e.guid, isDeleted: true, Deleted: true, LastKnownParent: e.lastParent, SamAccountName: sn.sam || null, whenChanged: new Date(e.deletedAt) };
  };
  const delView = (e, pr) => {
    const props = delProps(e);
    const names = ['Deleted', 'DistinguishedName', 'Name', 'ObjectClass', 'ObjectGUID'];
    const show = pr && pr.includes('*') ? Object.keys(props) : names.concat((pr || []).map((x) => Object.keys(props).find((k) => lc(k) === lc(x))).filter(Boolean));
    const v = {};
    Array.from(new Set(show)).sort((x, y) => (lc(x) < lc(y) ? -1 : 1)).forEach((k) => (v[k] = props[k]));
    Object.defineProperty(v, '__del', { value: e });
    Object.defineProperty(v, '__type', { value: 'ADObject' });
    return v;
  };
  def('Get-ADObject', { syn: 'Gets one or more Active Directory objects.', params: { Identity: idParam, Filter: { type: 'str' }, Properties: { type: 'list' }, SearchBase: { type: 'str' }, SearchScope: { type: 'str' }, IncludeDeletedObjects: { type: 'switch' } }, run(a, c, i) {
    const pr = a.Properties && a.Properties.length ? a.Properties : null;
    const names = ['DistinguishedName', 'Name', 'ObjectClass', 'ObjectGUID'];
    const f = a.Filter != null ? makeFilter(a.Filter) : null;
    const delBase = a.SearchBase && /^CN=Deleted Objects,/i.test(a.SearchBase);
    if (a.Identity != null) {
      const o = dir.resolve(a.Identity);
      if (o) return [dir.view(o, pr, names)];
      if (a.IncludeDeletedObjects) {
        const e = dir.data.deleted.find((x) => lc(x.guid) === lc(str(a.Identity)) || lc(dir.deletedDn(x)) === lc(str(a.Identity)));
        if (e) return [delView(e, pr)];
      }
      throw nf(a.Identity);
    }
    if (!f && a.Filter == null) throw new PSError('Cannot process command because of one or more missing mandatory parameters: Filter.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
    let out = [];
    if (!delBase) out = dir.search(null, { filter: f, base: a.SearchBase && !delBase ? a.SearchBase : null, scope: a.SearchScope }).map((o) => dir.view(o, pr, names));
    if (a.IncludeDeletedObjects || delBase) out = out.concat(dir.deletedList().filter((e) => !f || f(delProps(e))).map((e) => delView(e, pr)));
    return out;
  } });
  def('Restore-ADObject', { syn: 'Restores an Active Directory object from the Recycle Bin.', params: { Identity: Object.assign({ mand: true }, idParam), TargetPath: { type: 'str' }, PassThru: { type: 'switch' }, Confirm: { type: 'switch' } }, run(a, c, i) {
    const ids = a.Identity != null ? [a.Identity] : i;
    const out = [];
    ids.forEach((id) => {
      let e = id && id.__del;
      if (!e) e = dir.data.deleted.find((x) => lc(x.guid) === lc(str(id)) || lc(dir.deletedDn(x)) === lc(str(id)));
      if (!e) throw nf(id);
      const o = dir.restore(e, a.TargetPath);
      out.push(o);
    });
    return a.PassThru ? out.map((o) => dir.view(o)) : [];
  } });
  const FEATURE_DN = 'CN=Recycle Bin Feature,CN=Optional Features,CN=Directory Service,CN=Windows NT,CN=Services,CN=Configuration,' + D.dn;
  const featureView = () => {
    const on = dir.data.features.recycleBin;
    const v = { DistinguishedName: FEATURE_DN, EnabledScopes: on ? ['CN=Partitions,CN=Configuration,' + D.dn, 'CN=NTDS Settings,CN=' + D.dcName + ',CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,' + D.dn] : [], FeatureGUID: '766ddcd8-acd0-445e-f3b9-a7f9b6744f2a', FeatureScope: ['ForestOrConfigurationSet'], IsDisableable: false, Name: 'Recycle Bin Feature', ObjectClass: 'msDS-OptionalFeature', ObjectGUID: '5a2f3c1e-6b3f-4c9e-8d62-7b1c2f0f9a11', RequiredDomainMode: null, RequiredForestMode: 'Windows2008R2Forest' };
    Object.defineProperty(v, '__type', { value: 'ADOptionalFeature' });
    return v;
  };
  def('Get-ADOptionalFeature', { syn: 'Gets one or more Active Directory optional features.', params: { Identity: { pos: 0, type: 'str' }, Filter: { type: 'str' } }, run: () => [featureView()] });
  def('Enable-ADOptionalFeature', { syn: 'Enables an Active Directory optional feature.', params: { Identity: { pos: 0, type: 'str', mand: true }, Scope: { pos: 1, type: 'str', mand: true }, Target: { pos: 2, type: 'str', mand: true }, Confirm: { type: 'switch' } }, run(a, c) {
    if (!/recycle bin/i.test(a.Identity) && lc(a.Identity) !== lc(FEATURE_DN)) throw nf(a.Identity);
    if (lc(a.Scope) !== 'forestorconfigurationset') throw new PSError("The scope '" + a.Scope + "' is not valid. Use ForestOrConfigurationSet.", 'InvalidArgument', 'InvalidScope', 'ArgumentException');
    if (lc(a.Target) !== lc(D.name)) throw new PSError("Cannot find an object with identity: '" + a.Target + "' under: 'CN=Partitions,CN=Configuration," + D.dn + "'.", 'ObjectNotFound', 'ActiveDirectoryCmdlet:Microsoft.ActiveDirectory.Management.ADIdentityNotFoundException', 'ADIdentityNotFoundException');
    if (dir.data.features.recycleBin) throw new PSError('The specified feature is already enabled for this scope.', 'InvalidOperation', 'ActiveDirectoryServer:8556', 'ADException');
    if (!c.shell.isAdmin) throw new PSError('Insufficient access rights to perform the operation.', 'PermissionDenied', 'ActiveDirectoryServer:8344', 'ADException');
    c.display.push({ text: "WARNING: Enabling 'Recycle Bin Feature' on 'CN=Partitions,CN=Configuration," + D.dn + "' is an irreversible action! You will not be able to disable 'Recycle Bin Feature' on '" + D.name + "' if you proceed.", cls: 'warn' });
    dir.enableRecycleBin();
    return [];
  } });

  /* password and lockout policy */
  const policyView = () => {
    const P = dir.policy;
    const v = { ComplexityEnabled: P.complexity, DistinguishedName: D.dn, LockoutDuration: mkTs(P.lockoutDurationMin * 60000), LockoutObservationWindow: mkTs(P.lockoutWindowMin * 60000), LockoutThreshold: P.lockoutThreshold, MaxPasswordAge: mkTs(P.maxAgeDays * 86400000), MinPasswordAge: mkTs(P.minAgeDays * 86400000), MinPasswordLength: P.minLength, objectClass: 'domainDNS', PasswordHistoryCount: P.historyCount, ReversibleEncryptionEnabled: false };
    Object.defineProperty(v, '__type', { value: 'ADDefaultDomainPasswordPolicy' });
    return v;
  };
  def('Get-ADDefaultDomainPasswordPolicy', { syn: 'Gets the default password policy for an Active Directory domain.', params: { Identity: { pos: 0, type: 'str' } }, run: () => [policyView()] });
  def('Set-ADDefaultDomainPasswordPolicy', { syn: 'Modifies the default password policy for an Active Directory domain.', params: { Identity: { pos: 0, type: 'str' }, ComplexityEnabled: { type: 'bool' }, LockoutDuration: { type: 'obj' }, LockoutObservationWindow: { type: 'obj' }, LockoutThreshold: { type: 'int' }, MaxPasswordAge: { type: 'obj' }, MinPasswordAge: { type: 'obj' }, MinPasswordLength: { type: 'int' }, PasswordHistoryCount: { type: 'int' }, ReversibleEncryptionEnabled: { type: 'bool' } }, run(a, c) {
    if (a.Identity && lc(a.Identity) !== lc(D.name) && lc(a.Identity) !== lc(D.dn)) throw nf(a.Identity);
    if (!c.shell.isAdmin) throw new PSError('Insufficient access rights to perform the operation.', 'PermissionDenied', 'ActiveDirectoryServer:8344', 'ADException');
    const ch = {};
    if (a.ComplexityEnabled !== undefined) ch.complexity = a.ComplexityEnabled;
    if (a.LockoutThreshold !== undefined) ch.lockoutThreshold = a.LockoutThreshold;
    if (a.MinPasswordLength !== undefined) ch.minLength = a.MinPasswordLength;
    if (a.PasswordHistoryCount !== undefined) ch.historyCount = a.PasswordHistoryCount;
    if (a.LockoutDuration !== undefined) ch.lockoutDurationMin = Math.round(tsMs(a.LockoutDuration) / 60000);
    if (a.LockoutObservationWindow !== undefined) ch.lockoutWindowMin = Math.round(tsMs(a.LockoutObservationWindow) / 60000);
    if (a.MaxPasswordAge !== undefined) ch.maxAgeDays = Math.round(tsMs(a.MaxPasswordAge) / 86400000);
    if (a.MinPasswordAge !== undefined) ch.minAgeDays = Math.round(tsMs(a.MinPasswordAge) / 86400000);
    dir.setPolicy(ch);
    return [];
  } });
  def('New-TimeSpan', { syn: 'Creates a TimeSpan object.', params: { Days: { type: 'int' }, Hours: { type: 'int' }, Minutes: { type: 'int' }, Seconds: { type: 'int' } }, run: (a) => [mkTs((a.Days || 0) * 86400000 + (a.Hours || 0) * 3600000 + (a.Minutes || 0) * 60000 + (a.Seconds || 0) * 1000)] });
  def('Set-ADAccountExpiration', { syn: 'Sets the expiration date for an Active Directory account.', params: { Identity: Object.assign({ mand: true }, idParam), DateTime: { pos: 1, type: 'str' }, TimeSpan: { type: 'obj' } }, run(a, c, i) {
    targets(a, ['user'], i).forEach((u) => {
      const iso = a.TimeSpan ? new Date(Date.now() + tsMs(a.TimeSpan)).toISOString() : expiryOf(a.DateTime);
      dir.update(u, { accountExpires: iso });
    });
  } });
  def('Clear-ADAccountExpiration', { syn: 'Clears the expiration date for an Active Directory account.', params: { Identity: Object.assign({ mand: true }, idParam) }, run(a, c, i) { targets(a, ['user'], i).forEach((u) => dir.update(u, { accountExpires: null })); } });

  /* credentials and domain join */
  def('New-Object', { syn: 'Creates an instance of a .NET Framework or COM object.', raw: true, params: {}, run(toks, ctx) {
    let rest = toks.slice();
    if (rest[0] && /^-TypeName$/i.test(rest[0])) rest.shift();
    let typeTok = (rest.shift() || '').replace(/^\[|\]$/g, '');
    const pi = typeTok.indexOf('(');
    if (pi > 0) { rest.unshift(typeTok.slice(pi)); typeTok = typeTok.slice(0, pi); }
    const type = typeTok;
    if (!/PSCredential$/i.test(type)) throw new PSError("Cannot find type [" + type + "]: verify that the assembly containing this type is loaded. This lab supports System.Management.Automation.PSCredential.", 'InvalidType', 'TypeNotFound', 'PSArgumentException');
    let argText = rest.join(' ').trim();
    if (/^-ArgumentList/i.test(argText)) argText = argText.replace(/^-ArgumentList\s*/i, '');
    if (argText.startsWith('(') && argText.endsWith(')')) argText = argText.slice(1, -1);
    const args = splitTop(argText, ',').map((x) => evalToken(x, ctx));
    if (args.length !== 2) throw new PSError("Cannot find an overload for \"PSCredential\" and the argument count: \"" + args.length + "\".", 'InvalidOperation', 'ConstructorInvokedThrowException', 'MethodException');
    const pw = coerce('Password', { type: 'secure' }, args[1]);
    const v = { UserName: str(args[0]), Password: pw };
    Object.defineProperty(v, '__cred', { value: { user: str(args[0]), password: pw.__secure } });
    Object.defineProperty(v, '__type', { value: 'PSCredential' });
    return [v];
  } });
  const needLocalAdmin = (c, what) => {
    if (!c.shell.isLocalAdmin) throw new PSError('Access is denied. ' + what, 'PermissionDenied', 'FailToJoinDomain,Microsoft.PowerShell.Commands.AddComputerCommand', 'InvalidOperationException');
  };
  def('Add-Computer', { syn: 'Adds the local computer to a domain or workgroup.', clientOnly: true, params: { DomainName: { pos: 0, type: 'str' }, Credential: { type: 'obj' }, OUPath: { type: 'str' }, Restart: { type: 'switch' }, Force: { type: 'switch' }, PassThru: { type: 'switch' }, WorkgroupName: { type: 'str' } }, run(a, c) {
    const h = c.shell.host;
    needLocalAdmin(c, "You must run this command as a local administrator.");
    if (!a.DomainName) throw new PSError('Cannot process command because of one or more missing mandatory parameters: DomainName.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
    const cr = credOf(a.Credential, 'Credential');
    try {
      dir.joinDomain(h, { domain: a.DomainName, user: cr.user, password: cr.password, ou: a.OUPath });
    } catch (e) {
      if (e instanceof dir.DirError) throw new PSError("Computer '" + h.name + "' failed to join domain '" + a.DomainName + "' from its current workgroup 'WORKGROUP' with following error message: " + e.message, 'OperationStopped', 'FailToJoinDomain,Microsoft.PowerShell.Commands.AddComputerCommand', 'InvalidOperationException');
      throw e;
    }
    c.display.push({ text: 'WARNING: The changes will take effect after you restart the computer ' + h.name + '.', cls: 'warn' });
    if (a.Restart) c.shell.restart();
    return a.PassThru ? [{ HasSucceeded: true, ComputerName: h.name }] : [];
  } });
  def('Remove-Computer', { syn: 'Removes the local computer from its current domain.', clientOnly: true, params: { UnjoinDomainCredential: { type: 'obj' }, WorkgroupName: { pos: 0, type: 'str' }, Restart: { type: 'switch' }, Force: { type: 'switch' }, PassThru: { type: 'switch' } }, run(a, c) {
    const h = c.shell.host;
    needLocalAdmin(c, 'You must run this command as a local administrator.');
    try {
      const cr = a.UnjoinDomainCredential ? credOf(a.UnjoinDomainCredential, 'UnjoinDomainCredential') : null;
      dir.leaveDomain(h, cr ? { user: cr.user, password: cr.password } : {});
    } catch (e) {
      if (e instanceof dir.DirError) throw new PSError("Computer '" + h.name + "' failed to be removed from its domain: " + e.message, 'OperationStopped', 'FailToUnjoinDomain,Microsoft.PowerShell.Commands.RemoveComputerCommand', 'InvalidOperationException');
      throw e;
    }
    c.display.push({ text: 'WARNING: The changes will take effect after you restart the computer ' + h.name + '.', cls: 'warn' });
    if (a.Restart) c.shell.restart();
    return a.PassThru ? [{ HasSucceeded: true, ComputerName: h.name }] : [];
  } });
  def('Restart-Computer', { syn: 'Restarts the operating system on local and remote computers.', params: { Force: { type: 'switch' } }, run(a, c) {
    if (c.shell.host.isDC) throw new PSError('Restarting the domain controller is not supported in this lab.', 'InvalidOperation', 'RestartNotSupported', 'InvalidOperationException');
    c.shell.restart();
    return [];
  } });
  def('Test-ComputerSecureChannel', { syn: 'Tests and repairs the secure channel between the local computer and its domain.', clientOnly: true, params: { Repair: { type: 'switch' }, Credential: { type: 'obj' }, Verbose: { type: 'switch' } }, run(a, c) {
    const h = c.shell.host;
    if (!h.joined) throw new PSError('This computer is not joined to a domain.', 'InvalidOperation', 'ComputerNotInDomain', 'InvalidOperationException');
    if (!dir.trustBroken(h)) return [true];
    if (!a.Repair) return [false];
    if (!c.shell.isLocalAdmin) throw new PSError('Access is denied.', 'PermissionDenied', 'RepairFailed', 'InvalidOperationException');
    const cr = credOf(a.Credential, 'Credential');
    const ad = dir.adOf(h);
    if (!ad) throw new PSError('The secure channel could not be repaired because the computer account no longer exists in the domain. Remove the computer from the domain and join it again.', 'InvalidOperation', 'RepairFailed', 'InvalidOperationException');
    const att = dir._attempt(cr.user, cr.password, h, { domainAuth: true });
    if (!att.ok || !dir.isAdmin(att.user)) throw new PSError('The credentials supplied cannot repair the secure channel.', 'PermissionDenied', 'RepairFailed', 'InvalidOperationException');
    dir.update(ad, { enabled: true });
    return [true];
  } });

  /* ================= v3: Windows Defender Firewall, Remote Desktop, local groups ================= */
  const needAdminPS = (c, what) => {
    if (!c.shell.isLocalAdmin) throw new PSError('Access is denied. ' + (what || 'Run this as an administrator of this computer.'), 'PermissionDenied', 'UnauthorizedAccess', 'UnauthorizedAccessException');
  };
  const fwView = (r) => {
    const v = { Name: r.name, DisplayName: r.name, DisplayGroup: r.group, Enabled: r.enabled, Direction: r.dir, Action: r.action, Profile: r.profile, Protocol: r.proto, LocalPort: r.port };
    Object.defineProperty(v, '__cols', { value: ['DisplayName', 'Enabled', 'Direction', 'Action', 'Profile'] });
    Object.defineProperty(v, '__type', { value: 'NetFirewallRule' });
    return v;
  };
  const fwRulesOf = (c) => dir.cfg(c.shell.host).fw.rules;
  const fwSelect = (c, a, input) => {
    const rules = fwRulesOf(c);
    let sel = [];
    if (a.DisplayName) { const re = wildcard(a.DisplayName); sel = rules.filter((r) => re.test(r.name)); if (!sel.length) throw new PSError("No MSFT_NetFirewallRule objects found with property 'DisplayName' equal to '" + a.DisplayName + "'. Verify the value of the property and retry.", 'ObjectNotFound', 'CmdletizationQuery_NotFound_DisplayName', 'CimJobException'); }
    else if (a.DisplayGroup) { const re = wildcard(a.DisplayGroup); sel = rules.filter((r) => re.test(r.group)); if (!sel.length) throw new PSError("No MSFT_NetFirewallRule objects found with property 'DisplayGroup' equal to '" + a.DisplayGroup + "'. Verify the value of the property and retry.", 'ObjectNotFound', 'CmdletizationQuery_NotFound_DisplayGroup', 'CimJobException'); }
    else if (input.length) sel = input.map((i) => rules.find((r) => lc(r.name) === lc(getProp(i, 'DisplayName')))).filter(Boolean);
    else sel = rules;
    return sel;
  };
  const FWP = { DisplayName: { pos: 0, type: 'str' }, DisplayGroup: { type: 'str' }, Name: { type: 'str' } };
  def('Get-NetFirewallRule', { syn: 'Retrieves firewall rules from the target computer.', params: Object.assign({}, FWP, { Enabled: { type: 'str' } }), run(a, c, i) {
    let sel = fwSelect(c, a.Name && !a.DisplayName ? Object.assign({}, a, { DisplayName: a.Name }) : a, i);
    if (a.Enabled) sel = sel.filter((r) => r.enabled === /^true$/i.test(a.Enabled));
    return sel.map(fwView);
  } });
  def('Enable-NetFirewallRule', { syn: 'Enables a previously disabled firewall rule.', params: FWP, run(a, c, i) {
    needAdminPS(c);
    if (!a.DisplayName && !a.DisplayGroup && !a.Name && !i.length) throw new PSError('Cannot process command because of one or more missing mandatory parameters: DisplayName.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
    fwSelect(c, a.Name && !a.DisplayName ? Object.assign({}, a, { DisplayName: a.Name }) : a, i).forEach((r) => dir.fwSetRule(c.shell.host, r.name, true));
    return [];
  } });
  def('Disable-NetFirewallRule', { syn: 'Disables a firewall rule.', params: FWP, run(a, c, i) {
    needAdminPS(c);
    if (!a.DisplayName && !a.DisplayGroup && !a.Name && !i.length) throw new PSError('Cannot process command because of one or more missing mandatory parameters: DisplayName.', 'InvalidArgument', 'MissingMandatoryParameter', 'ParameterBindingException');
    fwSelect(c, a.Name && !a.DisplayName ? Object.assign({}, a, { DisplayName: a.Name }) : a, i).forEach((r) => dir.fwSetRule(c.shell.host, r.name, false));
    return [];
  } });
  def('Remove-NetFirewallRule', { syn: 'Deletes one or more firewall rules.', params: FWP, run(a, c, i) {
    needAdminPS(c);
    fwSelect(c, a, i).forEach((r) => dir.fwRemoveRule(c.shell.host, r.name));
    return [];
  } });
  def('New-NetFirewallRule', { syn: 'Creates a new inbound or outbound firewall rule.', params: { DisplayName: { pos: 0, type: 'str', mand: true }, Direction: { type: 'str' }, Protocol: { type: 'str' }, LocalPort: { type: 'str' }, Action: { type: 'str' }, Profile: { type: 'str' }, Enabled: { type: 'str' }, Group: { type: 'str' } }, run(a, c) {
    needAdminPS(c);
    if (a.Direction && lc(a.Direction) !== 'inbound') throw new PSError("Only inbound rules are supported in this lab.", 'InvalidArgument', 'UnsupportedDirection', 'CimException');
    const proto = a.Protocol ? ({ tcp: 'TCP', udp: 'UDP', icmpv4: 'ICMPv4', any: 'Any' })[lc(a.Protocol)] : 'Any';
    if (!proto) throw new PSError("The protocol '" + a.Protocol + "' is not supported. Use TCP, UDP, ICMPv4 or Any.", 'InvalidArgument', 'InvalidProtocol', 'CimException');
    dir.fwAddRule(c.shell.host, { name: a.DisplayName, group: a.Group, proto, port: a.LocalPort || 'Any', action: lc(a.Action) === 'block' ? 'Block' : 'Allow', profile: a.Profile ? a.Profile.replace(/\s/g, '') : 'Any', enabled: a.Enabled ? /^true$/i.test(a.Enabled) : true });
    return [];
  } });
  def('Get-NetFirewallProfile', { syn: 'Gets the firewall profile settings.', params: { Name: { pos: 0, type: 'list' } }, run(a, c) {
    const f = dir.cfg(c.shell.host).fw.profiles;
    return Object.keys(f).filter((k) => !a.Name || a.Name.some((n) => lc(n) === lc(k))).map((k) => ({ Name: k, Enabled: f[k] }));
  } });
  def('Set-NetFirewallProfile', { syn: 'Configures settings that apply to the per-profile configurations of the Windows Firewall.', params: { Profile: { pos: 0, type: 'list' }, Enabled: { type: 'str' } }, run(a, c) {
    needAdminPS(c);
    const on = /^true$/i.test(a.Enabled || '');
    (a.Profile && a.Profile.length ? a.Profile : ['Domain', 'Private', 'Public']).forEach((p) => dir.fwSetProfile(c.shell.host, ['Domain', 'Private', 'Public'].find((x) => lc(x) === lc(p)) || p, on));
    return [];
  } });
  def('Test-NetConnection', { syn: 'Displays diagnostic information for a connection.', params: { ComputerName: { pos: 0, type: 'str' }, Port: { type: 'int' }, InformationLevel: { type: 'str' } }, run(a, c) {
    const sh = c.shell;
    const name = a.ComputerName || 'internetbeacon.msedge.net';
    const t = dir.resolveTarget(sh.host, name);
    const quiet = lc(a.InformationLevel || '') === 'quiet';
    if (!t) {
      c.display.push({ text: "WARNING: Name resolution of " + name + " failed", cls: 'warn' });
      if (quiet) return [false];
      const v = { ComputerName: name, RemoteAddress: null, NameResolutionSucceeded: false };
      if (a.Port) v.TcpTestSucceeded = false; else v.PingSucceeded = false;
      Object.defineProperty(v, '__view', { value: 'list' });
      return [v];
    }
    const v = { ComputerName: name, RemoteAddress: t.ip };
    if (a.Port) v.RemotePort = a.Port;
    v.InterfaceAlias = 'Ethernet0';
    v.SourceAddress = sh.host.ip;
    let okv;
    if (a.Port) {
      okv = t.online && dir.fwAllows(t, 'TCP', a.Port) && dir.listening(t, a.Port);
      if (!okv && a.Port === 3389 && sh.host.id !== t.id) dir.noteRdp(t, dir.rdpWhy(t));
      v.TcpTestSucceeded = okv;
      if (!okv) c.display.push({ text: 'WARNING: TCP connect to (' + t.ip + ' : ' + a.Port + ') failed', cls: 'warn' });
    } else {
      okv = t.online && dir.fwAllows(t, 'ICMPv4', 0);
      v.PingSucceeded = okv;
      if (okv) v.PingReplyDetails = '1 ms';
      else c.display.push({ text: 'WARNING: Ping to ' + t.ip + ' failed with status: TimedOut', cls: 'warn' });
    }
    if (quiet) return [okv];
    Object.defineProperty(v, '__view', { value: 'list' });
    return [v];
  } });

  /* registry (only the two Remote Desktop values are present in this lab) */
  const regNorm = (p) => lc(String(p).replace(/\//g, '\\').replace(/^HKEY_LOCAL_MACHINE\\?/i, 'hklm:\\').replace(/^HKLM:?\\?/i, 'hklm:\\').replace(/\\+$/, ''));
  const REGMAP = {
    'hklm:\\system\\currentcontrolset\\control\\terminal server': { fDenyTSConnections: { get: (m) => (dir.cfg(m).rdp.enabled ? 0 : 1), set: (m, v) => dir.setRdp(m, !Number(v)) } },
    'hklm:\\system\\currentcontrolset\\control\\terminal server\\winstations\\rdp-tcp': { UserAuthentication: { get: (m) => (dir.cfg(m).rdp.nla ? 1 : 0), set: (m, v) => dir.setRdp(m, dir.cfg(m).rdp.enabled, !!Number(v)) } },
  };
  const regProp = (path, name) => {
    const key = REGMAP[regNorm(path)];
    if (!key) throw new PSError("Cannot find path '" + path + "' because it does not exist.", 'ObjectNotFound', 'PathNotFound', 'ItemNotFoundException');
    const k = Object.keys(key).find((x) => lc(x) === lc(name));
    if (!k) throw new PSError('Property ' + name + ' does not exist at path ' + path + '.', 'InvalidArgument', 'GetItemPropertyDynamicParameters', 'PSArgumentException');
    return { key, k };
  };
  def('Get-ItemProperty', { syn: 'Gets the properties of a specified item.', params: { Path: { pos: 0, type: 'str', mand: true }, Name: { pos: 1, type: 'str' } }, run(a, c) {
    if (!a.Name) { regProp(a.Path, Object.keys(REGMAP[regNorm(a.Path)] || { x: 1 })[0]); }
    const { key, k } = regProp(a.Path, a.Name);
    const leaf = a.Path.split(/[\\/]/).filter(Boolean).pop();
    const v = { [k]: key[k].get(c.shell.host), PSPath: 'Microsoft.PowerShell.Core\\Registry::' + a.Path.replace(/^HKLM:/i, 'HKEY_LOCAL_MACHINE'), PSChildName: leaf, PSProvider: 'Microsoft.PowerShell.Core\\Registry' };
    Object.defineProperty(v, '__view', { value: 'list' });
    return [v];
  } });
  def('Set-ItemProperty', { syn: 'Creates or changes the value of a property of an item.', params: { Path: { pos: 0, type: 'str', mand: true }, Name: { pos: 1, type: 'str', mand: true }, Value: { pos: 2, type: 'obj', mand: true } }, run(a, c) {
    needAdminPS(c, 'Requested registry access is not allowed.');
    const { key, k } = regProp(a.Path, a.Name);
    key[k].set(c.shell.host, a.Value);
    return [];
  } });

  /* local groups */
  def('Get-LocalGroup', { syn: 'Gets the local security groups.', params: { Name: { pos: 0, type: 'str' } }, run: () => ['Administrators', 'Remote Desktop Users'].map((n) => ({ Name: n, Description: n === 'Administrators' ? 'Administrators have complete and unrestricted access to the computer/domain' : 'Members in this group are granted the right to logon remotely' })) });
  def('Get-LocalGroupMember', { syn: 'Gets members from a local group.', params: { Group: { pos: 0, type: 'str', mand: true } }, run(a, c) {
    return dir.localGroupList(c.shell.host, a.Group).members.map((m) => ({ ObjectClass: m.kind === 'group' ? 'Group' : 'User', Name: m.name, PrincipalSource: m.name.startsWith(D.netbios + '\\') ? 'ActiveDirectory' : 'Local' }));
  } });
  def('Add-LocalGroupMember', { syn: 'Adds members to a local group.', params: { Group: { pos: 0, type: 'str', mand: true }, Member: { pos: 1, type: 'list', mand: true } }, run(a, c) {
    needAdminPS(c);
    a.Member.forEach((m) => dir.addLocalMember(c.shell.host, a.Group, str(m)));
    return [];
  } });
  def('Remove-LocalGroupMember', { syn: 'Removes members from a local group.', params: { Group: { pos: 0, type: 'str', mand: true }, Member: { pos: 1, type: 'list', mand: true } }, run(a, c) {
    needAdminPS(c);
    a.Member.forEach((m) => dir.removeLocalMember(c.shell.host, a.Group, str(m)));
    return [];
  } });

  /* ================= rendering ================= */
  function fmtVal(v) {
    if (v == null) return '';
    if (v instanceof Date) return Lab.fmtDate(v);
    if (typeof v === 'boolean') return v ? 'True' : 'False';
    if (Array.isArray(v)) return v.length ? '{' + v.map(fmtVal).join(', ') + '}' : '{}';
    if (typeof v === 'object' && v.__ts !== undefined) return tsStr(v.__ts);
    if (typeof v === 'object') return v.Name != null ? String(v.Name) : v.SamAccountName != null ? String(v.SamAccountName) : '';
    return String(v);
  }
  function fmtList(it, props) {
    const keys = props ? props.flatMap((p) => (p === '*' ? Object.keys(it) : Object.keys(it).filter((k) => lc(k) === lc(p)).concat(Object.keys(it).length && !Object.keys(it).some((k) => lc(k) === lc(p)) ? [p] : []))) : Object.keys(it);
    const w = Math.max(0, ...keys.map((k) => k.length));
    const lines = [];
    keys.forEach((k) => {
      const kk = Object.keys(it).find((x) => lc(x) === lc(k));
      const val = fmtVal(kk !== undefined ? it[kk] : null);
      lines.push((kk || k).padEnd(w) + ' : ' + val);
    });
    lines.push('');
    return lines;
  }
  function tsStr(ms) {
    const neg = ms < 0; ms = Math.abs(ms);
    const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
    const p2 = (n) => String(n).padStart(2, '0');
    return (neg ? '-' : '') + (d ? d + '.' : '') + p2(h) + ':' + p2(m) + ':' + p2(sec);
  }
  function mkTs(ms) {
    const o = { Days: Math.floor(ms / 86400000), Hours: Math.floor(ms / 3600000) % 24, Minutes: Math.floor(ms / 60000) % 60, Seconds: Math.floor(ms / 1000) % 60, TotalDays: ms / 86400000, TotalHours: ms / 3600000, TotalMinutes: ms / 60000, TotalSeconds: ms / 1000 };
    Object.defineProperty(o, '__ts', { value: ms });
    return o;
  }
  function tsMs(v, label) {
    if (v && typeof v === 'object' && v.__ts !== undefined) return v.__ts;
    const t = String(v == null ? '' : v).trim();
    let m = /^(\d+)$/.exec(t);
    if (m) return Number(m[1]) * 86400000;
    m = /^(?:(\d+)\.)?(\d+):(\d+)(?::(\d+))?$/.exec(t);
    if (m) return ((Number(m[1] || 0) * 24 + Number(m[2])) * 60 + Number(m[3])) * 60000 + Number(m[4] || 0) * 1000;
    throw new PSError('Cannot convert value "' + t + '" to type "System.TimeSpan". Use a form such as 30.00:00:00 or New-TimeSpan -Days 30.', 'InvalidData', 'ParameterArgumentTransformationError', 'ParameterBindingArgumentTransformationException');
  }
  function fmtTable(items, props) {
    let keys = props && props.length ? props.flatMap((p) => (p === '*' ? Object.keys(items[0] || {}) : [p])) : Object.keys(items[0] || {});
    keys = keys.map((k) => { const f = Object.keys(items[0] || {}).find((x) => lc(x) === lc(k)); return f || k; });
    const rows = items.map((it) => keys.map((k) => { const kk = Object.keys(it).find((x) => lc(x) === lc(k)); return fmtVal(kk !== undefined ? it[kk] : null).split(/\r?\n/)[0]; }));
    const num = keys.map((k, ci) => items.every((it) => { const kk = Object.keys(it).find((x) => lc(x) === lc(k)); return kk !== undefined && typeof it[kk] === 'number'; }));
    const w = keys.map((k, ci) => Math.max(k.length, ...rows.map((r) => r[ci].length)));
    const LIMIT = 118;
    let total = w.reduce((s2, x) => s2 + x, 0) + w.length - 1;
    if (total > LIMIT) {
      let wi = 0;
      w.forEach((x, i) => { if (x > w[wi]) wi = i; });
      const nw = Math.max(20, w[wi] - (total - LIMIT));
      w[wi] = nw;
      rows.forEach((r) => { if (r[wi].length > nw) r[wi] = r[wi].slice(0, nw - 3) + '...'; });
    }
    const line = (cells) => cells.map((cv, ci) => (num[ci] ? cv.padStart(w[ci]) : cv.padEnd(w[ci]))).join(' ').replace(/\s+$/, '');
    const out = [''];
    out.push(line(keys));
    out.push(line(keys.map((k, ci) => '-'.repeat(k.length))));
    rows.forEach((r) => out.push(line(r)));
    out.push('');
    return out;
  }
  const AD_TYPES = ['ADUser', 'ADGroup', 'ADComputer', 'ADOrganizationalUnit', 'ADDomain', 'ADDomainController', 'ADPrincipal', 'ADObject', 'ADOptionalFeature', 'ADDefaultDomainPasswordPolicy'];
  function renderItems(items, ctx) {
    const lines = [];
    let i = 0;
    while (i < items.length) {
      const it = items[i];
      if (it == null) { i++; continue; }
      if (typeof it !== 'object') { lines.push(fmtVal(it)); i++; continue; }
      if (it.__raw) { it.__raw.forEach((l) => lines.push(l)); i++; continue; }
      if (it.__secure !== undefined) { lines.push('System.Security.SecureString'); i++; continue; }
      if (it.__fmt) {
        const arr = it.items.filter((x) => x && typeof x === 'object');
        if (it.__fmt === 'table') { if (arr.length) lines.push(...fmtTable(arr, it.props)); }
        else arr.forEach((x) => lines.push(...fmtList(x, it.props)));
        i++;
        continue;
      }
      const sig = it.__type || '';
      const keySig = Object.keys(it).join('|');
      let j = i;
      while (j < items.length && items[j] && typeof items[j] === 'object' && !items[j].__raw && !items[j].__fmt && (items[j].__type || '') === sig && Object.keys(items[j]).join('|') === keySig) j++;
      const run = items.slice(i, j);
      const keys = Object.keys(it);
      const view = it.__view || (it.__cols ? 'table' : AD_TYPES.includes(sig) ? 'list' : keys.length <= 4 ? 'table' : 'list');
      if (view === 'table') lines.push(...fmtTable(run, it.__cols));
      else run.forEach((x) => lines.push(...fmtList(x)));
      i = j;
    }
    return lines;
  }

  /* ================= CMD native commands ================= */
  const nativeNames = ['help', 'cls', 'echo', 'ver', 'hostname', 'whoami', 'ipconfig', 'ping', 'nslookup', 'net', 'dsquery', 'dsadd', 'dsrm', 'dsmod', 'systeminfo', 'gpupdate', 'cd', 'dir', 'mkdir', 'type', 'date', 'time', 'set', 'exit', 'powershell', 'cmd', 'chdir', 'md', 'del', 'erase', 'rmdir', 'rd', 'copy', 'netdom', 'nltest', 'shutdown', 'query', 'quser', 'qwinsta', 'tsdiscon', 'logoff', 'mstsc', 'reg', 'netsh'];
  Lab.cmdNative = {};
  nativeNames.forEach((n) => (Lab.cmdNative[n] = true));

  function splitArgs(raw) {
    const out = [];
    const re = /"([^"]*)"|(\S+)/g;
    let m;
    while ((m = re.exec(raw))) out.push(m[1] !== undefined ? m[1] : m[2]);
    return out;
  }
  function cols(list, width, per) {
    const out = [];
    for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per).map((x) => x.padEnd(width)).join('').replace(/\s+$/, ''));
    return out;
  }
  const RULE = '-------------------------------------------------------------------------------';
  const OK = 'The command completed successfully.';
  const helpMsg = (n) => 'More help is available by typing NET HELPMSG ' + n + '.';
  const flagVal = (a, name) => {
    const f = a.find((x) => lc(x).startsWith('/' + name + ':'));
    return f ? f.slice(name.length + 2).replace(/^"|"$/g, '') : null;
  };

  /* ================= Shell ================= */
  const FS_DATE = '12/05/2026  09:00 AM';

  class Shell {
    constructor(host, modes, asUser) {
      this.host = host;
      this.stack = (modes && modes.length ? modes : ['cmd']).slice();
      this.user = asUser || (host.isDC ? 'Administrator' : host.loggedOn || D.localAdmin);
      this.vars = {};
      this.history = [];
      this.signal = {};
      const home = Lab.vfs.ensureUser(host, this.user);
      this.cwd = ['Users', home];
    }
    get mode() { return this.stack[this.stack.length - 1]; }
    get isLocalAccount() { return !this.host.isDC && lc(this.user) === lc(D.localAdmin); }
    get fullUser() { return this.isLocalAccount || !this.host.joined ? this.host.name + '\\' + this.user : D.netbios + '\\' + this.user; }
    get isAdmin() {
      if (this.isLocalAccount) return false;
      const u = dir.resolve(this.user, ['user']);
      return !!u && dir.isAdmin(u);
    }
    get isLocalAdmin() { return this.host.isDC || dir.isLocalAdminOn(this.host, this.user); }
    restart() {
      dir.restartMachine(this.host);
      this.signal.exit = true;
    }
    cwdStr() { return 'C:\\' + this.cwd.join('\\'); }
    get prompt() { return this.mode === 'ps' ? 'PS ' + this.cwdStr() + '> ' : this.cwdStr() + '>'; }
    banner() {
      const win = this.host.isDC ? '10.0.20348.2113' : lc(this.host.os).includes('11') ? '10.0.22631.4460' : '10.0.19045.5247';
      if (this.mode === 'ps') return ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', '', 'Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows', ''];
      return ['Microsoft Windows [Version ' + win + ']', '(c) Microsoft Corporation. All rights reserved.', ''];
    }

    /* ----- file system (shared with the Import-Csv and Export-Csv cmdlets) ----- */
    resolvePath(p) {
      p = String(p || '').replace(/\//g, '\\');
      let parts = /^[A-Za-z]:/.test(p) ? [] : this.cwd.slice();
      p = p.replace(/^[A-Za-z]:/, '');
      if (p.startsWith('\\')) parts = [];
      p.split('\\').filter(Boolean).forEach((seg) => { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); });
      return Lab.vfs.canonical(this.host, parts);
    }
    cd(p) {
      if (!p) return null;
      const parts = this.resolvePath(p);
      const n = Lab.vfs.get(this.host, parts);
      if (!n || n.t !== 'd') return 'The system cannot find the path specified.';
      this.cwd = parts;
      return null;
    }
    cmdDir(arg) {
      const parts = arg ? this.resolvePath(arg) : this.cwd;
      const l = Lab.vfs.list(this.host, parts);
      if (!l) return ['File Not Found'];
      const out = [' Volume in drive C has no label.', ' Volume Serial Number is 4A1C-9B2E', '', ' Directory of C:\\' + parts.join('\\'), ''];
      if (parts.length) { out.push(FS_DATE.replace('09:00', '09:41') + '    <DIR>          .'); out.push(FS_DATE.replace('09:00', '09:41') + '    <DIR>          ..'); }
      let files = 0, bytes = 0, dirs = parts.length ? 2 : 0;
      l.forEach((e) => {
        if (e.dir) { dirs++; out.push(FS_DATE + '    <DIR>          ' + e.name); }
        else { files++; bytes += e.size; out.push(FS_DATE + '    ' + String(e.size.toLocaleString('en-US')).padStart(14) + ' ' + e.name); }
      });
      out.push(String(files).padStart(16) + ' File(s) ' + String(bytes.toLocaleString('en-US')).padStart(14) + ' bytes');
      out.push(String(dirs).padStart(16) + ' Dir(s)  ' + '42,113,327,104 bytes free');
      return out;
    }
    psDir(arg) {
      const parts = arg ? this.resolvePath(arg) : this.cwd;
      const l = Lab.vfs.list(this.host, parts);
      if (!l) throw new PSError("Cannot find path 'C:\\" + parts.join('\\') + "' because it does not exist.", 'ObjectNotFound', 'PathNotFound', 'ItemNotFoundException');
      const out = ['', '    Directory: C:\\' + parts.join('\\'), '', '', 'Mode                 LastWriteTime         Length Name', '----                 -------------         ------ ----'];
      l.forEach((e) => out.push((e.dir ? 'd-----' : '-a----') + '         12/5/2026   9:00 AM ' + (e.dir ? '' : String(e.size)).padStart(10) + ' ' + e.name));
      out.push('');
      return out;
    }
    typeFile(p) {
      const t = Lab.vfs.read(this.host, this.resolvePath(p));
      return t === null ? null : t.replace(/\r?\n$/, '').split(/\r?\n/);
    }

    /* ----- host and network ----- */
    resolveHost(nameOrIp) {
      const s = lc(nameOrIp).trim();
      if (s === 'localhost' || s === '127.0.0.1') return { name: this.host.name, ip: '127.0.0.1', reachable: true, self: true };
      if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
        const m = dir.data.machines.find((x) => x.ip === s);
        return m ? { name: m.name, ip: m.ip, reachable: !!m.online, self: m.id === this.host.id } : { name: s, ip: s, reachable: false, self: false };
      }
      const bare = s.replace(/\.corp\.local$/, '');
      const m = bare === lc(this.host.name) ? this.host : this.host.joined || this.host.isDC ? dir.dnsLookup(s) : null;
      return m ? { name: m.name, ip: m.ip, reachable: !!m.online, self: m.id === this.host.id } : null;
    }

    /* ----- entry point ----- */
    exec(line) {
      this.signal = {};
      this.slow = false;
      const raw = String(line);
      if (raw.trim()) this.history.push(raw);
      let lines = [];
      const savedActor = dir.actor;
      dir.actor = this.user;
      try {
        lines = this.mode === 'ps' ? this.execPS(raw) : this.execCmd(raw);
      } catch (e) {
        if (e instanceof PSError) lines = this.fmtError(e, raw);
        else { console.error(e); lines = [{ text: 'Internal simulator error: ' + e.message, cls: 'err' }]; }
      } finally {
        dir.actor = savedActor;
      }
      return { lines, clear: !!this.signal.clear, exit: !!this.signal.exit, slow: !!this.slow, app: this.signal.app || null };
    }
    fmtError(e, raw) {
      const first = tokenize(raw.trim())[0] || '';
      const cmd = e.cmdName || (findCmdlet(first) || {}).name || first;
      const text = e.seg || raw.trim();
      return [
        { text: cmd + ' : ' + e.message, cls: 'err' },
        { text: 'At line:1 char:1', cls: 'err' },
        { text: '+ ' + text, cls: 'err' },
        { text: '+ ' + '~'.repeat(Math.max(1, text.length)), cls: 'err' },
        { text: '    + CategoryInfo          : ' + e.category + ': (:) [' + cmd + '], ' + e.exc, cls: 'err' },
        { text: '    + FullyQualifiedErrorId : ' + e.fqid, cls: 'err' },
        '',
      ];
    }

    /* ----- PowerShell ----- */
    execPS(raw) {
      const t = raw.trim();
      if (!t) return [];
      const lw = lc(t);
      if (lw === 'exit') return this.doExit();
      if (lw === 'cmd' || lw === 'cmd.exe') { this.stack.push('cmd'); return this.banner(); }
      const ctx = { shell: this, vars: this.vars, display: [] };
      let items = [];
      splitTop(t, ';').forEach((st) => { items = items.concat(runPipeline(st, ctx)); });
      return ctx.display.concat(renderItems(items, ctx));
    }
    doExit() {
      if (this.stack.length > 1) { this.stack.pop(); return []; }
      this.signal.exit = true;
      return [];
    }

    /* ----- CMD ----- */
    execCmd(raw) {
      const t = raw.trim();
      if (!t) return [];
      const rd = /^(.*?)\s*(>>?)\s*("[^"]+"|[^\s>"]+)\s*$/.exec(t);
      if (rd && rd[1] && !/^(echo\s+)?"[^"]*$/.test(rd[1])) {
        const out = this.execCmd(rd[1]).map((l) => (typeof l === 'string' ? l : l.text));
        const e = Lab.vfs.write(this.host, this.resolvePath(rd[3].replace(/"/g, '')), out.join('\r\n') + (out.length ? '\r\n' : ''), rd[2] === '>>');
        return e ? [e] : [];
      }
      const m = /^(\S+)\s*([\s\S]*)$/.exec(t);
      let name = lc(m[1]);
      let rest = m[2];
      if (name === 'cd..') { name = 'cd'; rest = '..'; }
      const mm = /^(cd|dir|type|echo|set)([\\./].*)$/.exec(name);
      if (mm) { name = mm[1]; rest = mm[2] + (rest ? ' ' + rest : ''); }
      if (name === 'powershell' || name === 'powershell.exe' || name === 'pwsh') { this.stack.push('ps'); return this.banner(); }
      if (name === 'exit') return this.doExit();
      if (/^[a-z]:$/.test(name)) return [];
      if (!Lab.cmdNative[name] || (name.startsWith('ds') && !this.host.isDC))
        return ["'" + m[1] + "' is not recognized as an internal or external command,", 'operable program or batch file.'];
      return this.runNative(name, rest);
    }
    runNative(name, rest) {
      name = lc(name);
      const a = splitArgs(rest);
      const fn = CMD[name];
      if (!fn) return ["'" + name + "' is not recognized as an internal or external command,", 'operable program or batch file.'];
      return fn.call(this, a, rest);
    }

    /* ----- Tab completion ----- */
    complete(line) {
      const m = /^(\s*)(\S*)$/.exec(line);
      let pool, prefix, head;
      if (m) {
        prefix = m[2]; head = m[1];
        pool = this.mode === 'ps'
          ? Object.keys(cmdlets).map((k) => cmdlets[k].name).filter((n) => this.host.isDC || !ADONLY(n)).concat(Object.keys(aliases).filter((k) => aliases[k]))
          : nativeNames.filter((n) => this.host.isDC || !n.startsWith('ds'));
      } else if (this.mode === 'ps') {
        const toks = line.split(/\s+/);
        const last = toks[toks.length - 1];
        const cmd = findCmdlet(toks[0]);
        if (!cmd || !last.startsWith('-')) return { line, hints: [] };
        prefix = last;
        head = line.slice(0, line.length - last.length);
        pool = Object.keys(cmd.params).map((k) => '-' + k);
      } else return { line, hints: [] };
      const hits = Array.from(new Set(pool)).filter((n) => lc(n).startsWith(lc(prefix))).sort();
      if (!hits.length) return { line, hints: [] };
      if (hits.length === 1) return { line: head + hits[0] + ' ', hints: [] };
      let common = hits[0];
      hits.forEach((h) => { while (!lc(h).startsWith(lc(common))) common = common.slice(0, -1); });
      return { line: head + (common.length > prefix.length ? common : prefix), hints: hits };
    }
  }

  /* ================= CMD command table ================= */
  const needAdmin = (sh) => (sh.isAdmin ? null : ['System error 5 has occurred.', '', 'Access is denied.']);
  const dsErr = (e) => ['dsadd failed:' + e.message];
  const winVer = (h) => (h.isDC ? '10.0.20348.2113' : lc(h.os).includes('11') ? '10.0.22631.4460' : '10.0.19045.5247');
  const CMD = {
    help() {
      return [
        'This lab simulates these commands:', '',
        'CLS        Clears the screen.',
        'CD / DIR / MKDIR / TYPE / DEL / RMDIR / COPY   Work with the virtual C: drive. Use > and >> to write to a file.',
        'ECHO / VER / DATE / TIME / SET / HOSTNAME / WHOAMI',
        'IPCONFIG   Shows IP configuration (/all, /release, /renew, /flushdns).',
        'PING / NSLOOKUP   Test the lab network and DNS.',
        'NET USER / GROUP / LOCALGROUP / ACCOUNTS / TIME   Manage accounts and the password policy.',
        'NETDOM JOIN / REMOVE   Join or leave the domain.   NLTEST   Check the secure channel.',
        'DSQUERY / DSADD / DSRM / DSMOD   Directory commands (domain controller only).',
        'SYSTEMINFO / GPUPDATE / SHUTDOWN /R',
        'POWERSHELL Starts Windows PowerShell (AD cmdlets on the domain controller).',
        'EXIT       Leaves the current shell.', '',
      ];
    },
    cls() { this.signal.clear = true; return []; },
    echo(a, raw) { return [raw.trim() === '' ? 'ECHO is on.' : raw.trim()]; },
    ver() { return ['', 'Microsoft Windows [Version ' + winVer(this.host) + ']']; },
    hostname() { return [this.host.name]; },
    date() { return ['The current date is: ' + new Date().toDateString()]; },
    time() { return ['The current time is: ' + new Date().toLocaleTimeString()]; },
    set() { return ['COMPUTERNAME=' + this.host.name, 'USERDOMAIN=' + (this.host.joined ? D.netbios : this.host.name), 'USERNAME=' + this.user, 'LOGONSERVER=\\\\' + (this.host.joined ? D.dcName : this.host.name), 'SystemRoot=C:\\Windows']; },
    whoami(a) {
      if (a[0] && lc(a[0]) === '/upn') return this.isLocalAccount || !this.host.joined ? ['ERROR: Unable to get User Principal Name (UPN) as the current logged-on user is not a domain user.'] : [this.user + '@' + D.name];
      if (a[0] && lc(a[0]) === '/groups') {
        const u = dir.resolve(this.user, ['user']);
        const g = u ? dir.groupsOf(u, { implicit: true, recursive: true }) : [];
        return ['', 'GROUP INFORMATION', '-----------------', ''].concat(g.map((x) => D.netbios + '\\' + x.name));
      }
      return [lc(this.fullUser)];
    },
    cd(a) { if (!a.length) return [this.cwdStr()]; const r = this.cd(a.join(' ')); return r ? [r] : []; },
    dir(a) { return this.cmdDir(a[0]); },
    mkdir(a) {
      if (!a[0]) return ['The syntax of the command is incorrect.'];
      return [Lab.vfs.mkdir(this.host, this.resolvePath(a[0]))].filter(Boolean);
    },
    type(a) { const r = this.typeFile(a.join(' ')); return r === null ? ['The system cannot find the file specified.'] : r; },
    del(a) {
      const p = a.find((x) => !x.startsWith('/'));
      if (!p) return ['The syntax of the command is incorrect.'];
      const parts = this.resolvePath(p);
      const n = Lab.vfs.get(this.host, parts);
      if (!n) return ['Could Not Find C:\\' + parts.join('\\')];
      if (n.t === 'd') return ['C:\\' + parts.join('\\') + '\\*, Are you sure (Y/N)? Use RMDIR to remove folders.'];
      return [Lab.vfs.remove(this.host, parts, false)].filter(Boolean);
    },
    rmdir(a) {
      const p = a.find((x) => !x.startsWith('/'));
      if (!p) return ['The syntax of the command is incorrect.'];
      const parts = this.resolvePath(p);
      const n = Lab.vfs.get(this.host, parts);
      if (!n || n.t !== 'd') return ['The system cannot find the file specified.'];
      return [Lab.vfs.remove(this.host, parts, a.some((x) => lc(x) === '/s'))].filter(Boolean).map((e) => (e === 'The directory is not empty.' ? e : e));
    },
    copy(a) {
      const args = a.filter((x) => !x.startsWith('/'));
      if (args.length < 2) return ['The syntax of the command is incorrect.'];
      const e = Lab.vfs.copy(this.host, this.resolvePath(args[0]), this.resolvePath(args[1]));
      return e ? ['The system cannot find the file specified.'] : ['        1 file(s) copied.'];
    },
    ipconfig(a) {
      const h = this.host;
      const all = a.some((x) => lc(x) === '/all');
      if (a.some((x) => lc(x) === '/flushdns')) return ['', 'Windows IP Configuration', '', 'Successfully flushed the DNS Resolver Cache.'];
      if (a.some((x) => lc(x) === '/release')) return ['', 'Windows IP Configuration', '', 'No operation can be performed on Ethernet0 while it has its media disconnected.'];
      if (a.some((x) => lc(x) === '/renew')) return ['', 'Windows IP Configuration', '', 'The IP address was renewed on Ethernet0.'];
      const suffix = h.joined ? D.name : '';
      const out = ['', 'Windows IP Configuration', ''];
      if (all) out.push('   Host Name . . . . . . . . . . . . : ' + h.name, '   Primary Dns Suffix  . . . . . . . : ' + suffix, '   Node Type . . . . . . . . . . . . : Hybrid', '   IP Routing Enabled. . . . . . . . : No', '   WINS Proxy Enabled. . . . . . . . : No', '   DNS Suffix Search List. . . . . . : ' + suffix, '');
      out.push('', 'Ethernet adapter Ethernet0:', '');
      out.push('   Connection-specific DNS Suffix  . : ' + suffix);
      if (all) out.push('   Description . . . . . . . . . . . : Intel(R) 82574L Gigabit Network Connection', '   Physical Address. . . . . . . . . : ' + h.mac, '   DHCP Enabled. . . . . . . . . . . : ' + (h.isDC ? 'No' : 'Yes'), '   Autoconfiguration Enabled . . . . : Yes');
      out.push('   IPv4 Address. . . . . . . . . . . : ' + h.ip + (all ? '(Preferred)' : ''), '   Subnet Mask . . . . . . . . . . . : ' + D.mask, '   Default Gateway . . . . . . . . . : ' + D.gateway);
      if (all) out.push('   DNS Servers . . . . . . . . . . . : ' + D.dcIp);
      return out;
    },
    ping(a) {
      const target = a.filter((x) => !x.startsWith('-') && !x.startsWith('/'))[0];
      if (!target) return ['Usage: ping [-t] [-a] [-n count] [-l size] target_name'];
      const t = this.resolveHost(target);
      this.slow = true;
      if (!t) return ['Ping request could not find host ' + target + '. Please check the name and try again.'];
      const named = !/^\d/.test(target);
      const out = ['', (named ? 'Pinging ' + lc(t.name) + '.' + D.name + ' [' + t.ip + ']' : 'Pinging ' + t.ip) + ' with 32 bytes of data:'];
      let rec = 0;
      const times = [];
      for (let k = 0; k < 4; k++) {
        if (t.reachable) { const ms = t.self ? 0 : 1 + ((k * 7) % 3); times.push(ms); rec++; out.push('Reply from ' + t.ip + ': bytes=32 time' + (ms ? '=' + ms + 'ms' : '<1ms') + ' TTL=128'); }
        else out.push('Request timed out.');
      }
      out.push('', 'Ping statistics for ' + t.ip + ':', '    Packets: Sent = 4, Received = ' + rec + ', Lost = ' + (4 - rec) + ' (' + (100 - rec * 25) + '% loss),');
      if (rec) out.push('Approximate round trip times in milli-seconds:', '    Minimum = ' + Math.min(...times) + 'ms, Maximum = ' + Math.max(...times) + 'ms, Average = ' + Math.round(times.reduce((s, x) => s + x, 0) / times.length) + 'ms');
      return out;
    },
    nslookup(a) {
      const out = ['Server:  ' + D.dcName.toLowerCase() + '.' + D.name, 'Address:  ' + D.dcIp, ''];
      const q = a[0];
      if (!q) return out.slice(0, 2);
      if (lc(q) === D.name) return out.concat(['Name:    ' + D.name, 'Address:  ' + D.dcIp]);
      const byIp = dir.data.machines.find((x) => x.ip === q);
      const c = byIp || dir.dnsLookup(q);
      if (!c) return out.concat(['*** ' + D.dcName.toLowerCase() + '.' + D.name + " can't find " + q + ': Non-existent domain']);
      return out.concat(['Name:    ' + lc(c.name) + '.' + D.name, 'Address:  ' + c.ip]);
    },
    systeminfo() {
      const h = this.host;
      return ['Host Name:                 ' + h.name, 'OS Name:                   Microsoft ' + h.os, 'OS Version:                ' + winVer(h).replace(/^10\.0\.(\d+)\.\d+$/, '10.0.$1 N/A Build $1'), 'System Type:               x64-based PC', (h.joined ? 'Domain:                    ' + D.name : 'Domain:                    WORKGROUP'), 'Logon Server:              \\\\' + (h.joined ? D.dcName : h.name.toUpperCase()), 'Network Card(s):           1 NIC(s) Installed.', '                           [01]: Intel(R) 82574L Gigabit Network Connection', '                                 Connection Name: Ethernet0', '                                 IP address(es)', '                                 [01]: ' + h.ip];
    },
    gpupdate() { return ['Updating policy...', '', 'Computer Policy update has completed successfully.', 'User Policy update has completed successfully.']; },
    shutdown(a) {
      if (!a.some((x) => /^\/[rs]$/i.test(x))) return ['Usage: shutdown [/r | /s] [/t xx]'];
      if (this.host.isDC) return ['Restarting the domain controller is not supported in this lab.'];
      this.restart();
      return [];
    },
    net(a) {
      const sub = lc(a[0] || '');
      if (!sub || sub === 'help') return ['The syntax of this command is:', '', 'NET', '    [ ACCOUNTS | COMPUTER | CONFIG | CONTINUE | FILE | GROUP | HELP |', '      HELPMSG | LOCALGROUP | PAUSE | SESSION | SHARE | START |', '      STATISTICS | STOP | TIME | USE | USER | VIEW ]'];
      if (sub === 'time') return ['Current time at \\\\' + D.dcName.toLowerCase() + '.' + D.name + ' is ' + new Date().toLocaleString(), '', OK];
      if (sub === 'user') return netUser.call(this, a.slice(1));
      if (sub === 'group') return netGroup.call(this, a.slice(1));
      if (sub === 'localgroup') return netLocalGroup.call(this, a.slice(1));
      if (sub === 'accounts') return netAccounts.call(this, a.slice(1));
      if (sub === 'share' || sub === 'view' || sub === 'use') return ['This command is not available yet. File sharing arrives in the next phase of the lab.'];
      return ['The syntax of this command is incorrect.'];
    },
    netdom(a) {
      const sub = lc(a[0] || '');
      if (sub !== 'join' && sub !== 'remove') return ['The syntax of this command is:', '', 'NETDOM JOIN machine /domain:domain /userd:user /passwordd:password [/ou:ou]', 'NETDOM REMOVE machine /domain:domain /userd:user /passwordd:password'];
      const h = this.host;
      if (h.isDC) return ['This operation is not supported on a domain controller.'];
      if (!this.isLocalAdmin) return ['System error 5 has occurred.', '', 'Access is denied.'];
      const name = a[1] && !a[1].startsWith('/') ? a[1] : '';
      if (lc(name) !== lc(h.name)) return ['The specified computer name must be the name of this computer (' + h.name + ').', '', 'The command failed to complete successfully.'];
      try {
        if (sub === 'join') dir.joinDomain(h, { domain: flagVal(a, 'domain') || '', user: flagVal(a, 'userd') || '', password: flagVal(a, 'passwordd') || '', ou: flagVal(a, 'ou') || undefined });
        else dir.leaveDomain(h, { user: flagVal(a, 'userd') || '', password: flagVal(a, 'passwordd') || '' });
      } catch (e) {
        if (e instanceof dir.DirError) return [e.message, '', 'The command failed to complete successfully.'];
        throw e;
      }
      if (a.some((x) => lc(x) === '/reboot' || lc(x).startsWith('/reboot:'))) this.restart();
      return [sub === 'join' ? 'The computer needs to be restarted in order to complete the operation.' : 'The computer needs to be restarted in order to complete the operation.', '', 'The command completed successfully.'];
    },
    nltest(a) {
      const h = this.host;
      const f = a.find((x) => x.startsWith('/')) || '';
      const sw = lc(f.split(':')[0]);
      if (!h.joined && !h.isDC) return ['Getting domain trust information failed: Status = 1355 0x54b ERROR_NO_SUCH_DOMAIN', 'The command failed to complete successfully.'];
      if (sw === '/dsgetdc') return ['           DC: \\\\' + D.dcName.toLowerCase() + '.' + D.name, '      Address: \\\\' + D.dcIp, '     Dom Guid: 4f1e2a7c-93b5-4a8d-b6c1-2d5e7f9a0c13', '     Dom Name: ' + D.name, '  Forest Name: ' + D.name, ' Dc Site Name: Default-First-Site-Name', 'Our Site Name: Default-First-Site-Name', '        Flags: PDC GC DS LDAP KDC TIMESERV WRITABLE DNS_DC DNS_DOMAIN DNS_FOREST CLOSE_SITE FULL_SECRET WS DS_8 DS_9 DS_10', 'The command completed successfully'];
      if (sw === '/sc_query' || sw === '/sc_verify') {
        if (h.isDC) return ['This is a domain controller: no secure channel to check.', 'The command completed successfully'];
        const bad = dir.trustBroken(h);
        const lines = ['Flags: ' + (bad ? '0' : '30 HAS_IP  HAS_TIMESERV'), 'Trusted DC Name \\\\' + D.dcName.toLowerCase() + '.' + D.name, 'Trusted DC Connection Status Status = ' + (bad ? '1786 0x6fa ERROR_NO_TRUST_LSA_SECRET' : '0 0x0 NERR_Success')];
        if (sw === '/sc_verify') lines.push('Trust Verification Status = ' + (bad ? '1786 0x6fa ERROR_NO_TRUST_LSA_SECRET' : '0 0x0 NERR_Success'));
        return lines.concat([bad ? 'The command failed to complete successfully' : 'The command completed successfully']);
      }
      return ['Usage: nltest /dsgetdc:domain | /sc_query:domain | /sc_verify:domain'];
    },
    dsquery(a) {
      const kind = lc(a[0] || '');
      const map = { user: 'user', computer: 'computer', group: 'group', ou: 'ou' };
      if (!map[kind]) return ["dsquery failed:Value for 'Object type' has incorrect format."];
      let name = null, limit = 100, base = null, o = 'dn';
      for (let i = 1; i < a.length; i++) {
        if (lc(a[i]) === '-name') name = a[++i];
        else if (lc(a[i]) === '-limit') limit = Number(a[++i]);
        else if (lc(a[i]) === '-o') o = lc(a[++i]);
        else if (!a[i].startsWith('-')) base = a[i];
      }
      let list;
      try { list = dir.search(map[kind], { base }); } catch (e) { return ['dsquery failed:' + e.message]; }
      if (name) { const re = wildcard(name); list = list.filter((x) => re.test(x.name)); }
      if (limit > 0) list = list.slice(0, limit);
      return list.map((x) => (o === 'samid' ? x.sam || x.name : o === 'rdn' ? '"' + (x.kind === 'ou' ? 'OU=' : 'CN=') + x.name + '"' : '"' + dir.dnOf(x) + '"'));
    },
    dsadd(a) {
      const kind = lc(a[0] || '');
      const dn = a[1];
      if (!dn) return ["dsadd failed:Value for 'Object DN' has incorrect format."];
      const parts = dn.split(',');
      const first = parts[0];
      const name = first.slice(first.indexOf('=') + 1);
      const parent = parts.slice(1).join(',');
      const opt = {};
      for (let i = 2; i < a.length; i++) if (a[i].startsWith('-')) opt[lc(a[i].slice(1))] = a[i + 1] && !a[i + 1].startsWith('-') ? a[++i] : 'yes';
      try {
        if (kind === 'user') dir.createUser({ name, sam: opt.samid, given: opt.fn, surname: opt.ln, display: opt.display, upn: opt.upn, container: parent, password: opt.pwd, enabled: lc(opt.disabled || 'no') !== 'yes' && !!opt.pwd, department: opt.dept, title: opt.title, changePwd: lc(opt.mustchpwd || 'no') === 'yes', description: opt.desc });
        else if (kind === 'group') dir.createGroup({ name, sam: opt.samid, container: parent, scope: { l: 'DomainLocal', g: 'Global', u: 'Universal' }[lc(opt.scope || 'g')] || 'Global', category: lc(opt.secgrp || 'yes') === 'no' ? 'Distribution' : 'Security', description: opt.desc });
        else if (kind === 'ou') dir.createOU({ name, parent, description: opt.desc, protected: false });
        else if (kind === 'computer') dir.createComputer({ name, container: parent, description: opt.desc });
        else return ["dsadd failed:Value for 'Object type' has incorrect format."];
      } catch (e) { return dsErr(e); }
      return ['dsadd succeeded:' + dn];
    },
    dsrm(a) {
      const dn = a.find((x) => !x.startsWith('-'));
      const o = dn && dir.resolve(dn);
      if (!o) return ['dsrm failed:' + (dn || '') + ':Directory object not found.'];
      try { dir.remove(o, { recursive: a.some((x) => lc(x) === '-subtree') }); } catch (e) { return ['dsrm failed:' + dn + ':' + e.message + '.']; }
      return ['dsrm succeeded:' + dn];
    },
    dsmod(a) {
      const kind = lc(a[0] || '');
      const o = a[1] && dir.resolve(a[1]);
      if (!o) return ['dsmod failed:' + (a[1] || '') + ':Directory object not found.'];
      const opt = {};
      for (let i = 2; i < a.length; i++) if (a[i].startsWith('-')) opt[lc(a[i].slice(1))] = a[++i];
      try {
        if (kind === 'user') {
          if (opt.pwd) dir.setPassword(o, opt.pwd, { mustChange: lc(opt.mustchpwd || 'no') === 'yes' });
          const ch = {};
          if (opt.disabled) ch.enabled = lc(opt.disabled) !== 'yes';
          if (opt.dept) ch.department = opt.dept;
          if (opt.title) ch.title = opt.title;
          if (opt.desc) ch.description = opt.desc;
          if (Object.keys(ch).length) dir.update(o, ch);
        } else if (kind === 'group') {
          if (opt.addmbr) { const m = dir.resolve(opt.addmbr); if (!m) throw new dir.DirError('Directory object not found', 'NotFound'); dir.addMember(o, m); }
          if (opt.rmmbr) { const m = dir.resolve(opt.rmmbr); if (!m) throw new dir.DirError('Directory object not found', 'NotFound'); dir.removeMember(o, m); }
        } else return ["dsmod failed:Value for 'Object type' has incorrect format."];
      } catch (e) { return ['dsmod failed:' + a[1] + ':' + e.message + '.']; }
      return ['dsmod succeeded:' + a[1]];
    },
  };
  /* ---- v3 CMD: sessions, netsh, reg, mstsc ---- */
  const hostOf = (sh, a) => {
    const f = flagVal(a, 'server');
    if (!f) return sh.host;
    const m = dir.machineByName(f.replace(/^\\\\/, '').replace(/\.corp\.local$/i, ''));
    return m;
  };
  const sessionRows = (sh, m, mode) => {
    const rows = dir.sessionsOf(m);
    const fmtT = (iso) => Lab.fmtDate(iso).replace(/:\d\d (AM|PM)/, ' $1');
    if (mode === 'user') {
      const out = [' USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME'];
      rows.forEach((r) => out.push((lc(r.user) === lc(sh.user) && r.console === (m.id === sh.host.id) ? '>' : ' ') + r.user.padEnd(21) + (r.state === 'Disc' ? '' : r.name).padEnd(19) + String(r.id).padStart(2) + '  ' + r.state.padEnd(6) + '  ' + (r.state === 'Disc' ? '1:05' : 'none').padStart(9) + '  ' + fmtT(r.start)));
      return out;
    }
    const out = [' SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE'];
    out.push(' services                                    0  Disc');
    rows.forEach((r) => out.push((' ' + r.name).padEnd(19) + r.user.padEnd(24) + String(r.id).padStart(2) + '  ' + r.state.padEnd(6)));
    return out;
  };
  const kvArgs = (raw) => {
    const o = {};
    const re = /(\w+)=("[^"]*"|\S+)/g;
    let m;
    while ((m = re.exec(raw))) o[lc(m[1])] = m[2].replace(/^"|"$/g, '');
    return o;
  };
  const ruleBlock = (r) => ['Rule Name:                            ' + r.name, '----------------------------------------------------------------------', 'Enabled:                              ' + (r.enabled ? 'Yes' : 'No'), 'Direction:                            In', 'Profiles:                             ' + (r.profile === 'Any' ? 'Domain,Private,Public' : r.profile), 'Grouping:                             ' + r.group, 'Action:                               ' + r.action, 'LocalPort:                            ' + r.port, 'Protocol:                             ' + r.proto, ''];
  Object.assign(CMD, {
    query(a) {
      const sub = lc(a[0] || '');
      if (sub !== 'user' && sub !== 'session') return ['The syntax of this command is: QUERY { PROCESS | SESSION | TERMSERVER | USER }'];
      const m = hostOf(this, a);
      if (!m || !m.online) return ['Error [53]:The network path was not found'];
      if (m.id !== this.host.id && !this.isLocalAdmin) return ['Error [5]:Access is denied'];
      const rows = sessionRows(this, m, sub === 'user' ? 'user' : 'session');
      return rows.length > 1 || sub === 'session' ? rows : ['No User exists for *'];
    },
    quser(a) { return CMD.query.call(this, ['user'].concat(a)); },
    qwinsta(a) { return CMD.query.call(this, ['session'].concat(a)); },
    tsdiscon(a) {
      const id = Number(a.find((x) => /^\d+$/.test(x)));
      const m = hostOf(this, a);
      if (!m || !m.online) return ['Error [53]:The network path was not found'];
      if (!this.isLocalAdmin) return ['Error [5]:Access is denied'];
      try { dir.disconnectSession(m, isNaN(id) ? 1 : id); } catch (e) { return ['Error [87]:' + e.message]; }
      return [];
    },
    logoff(a) {
      const idArg = a.find((x) => /^\d+$/.test(x));
      const m = hostOf(this, a);
      if (!m || !m.online) return ['Error [53]:The network path was not found'];
      if (idArg === undefined && m.id === this.host.id) { this.restart(); return []; }
      if (!this.isLocalAdmin) return ['Error [5]:Access is denied'];
      try { dir.logoffSession(m, Number(idArg)); } catch (e) { return ['Error [87]:' + e.message]; }
      return [];
    },
    mstsc(a) {
      const v = flagVal(a, 'v');
      this.signal.app = { name: 'rdp', arg: v || (a.find((x) => !x.startsWith('/')) || '') };
      return [];
    },
    reg(a) {
      const sub = lc(a[0] || '');
      const path = a[1];
      const vi = a.findIndex((x) => lc(x) === '/v');
      const name = vi >= 0 ? a[vi + 1] : null;
      if (!path || !name || (sub !== 'query' && sub !== 'add')) return ['The syntax of this command is:', '', 'REG QUERY keyname /v valuename', 'REG ADD keyname /v valuename /t REG_DWORD /d data /f'];
      let found;
      try { found = regProp(path.replace(/^HKLM/i, 'HKLM:'), name); } catch (e) { return ['ERROR: The system was unable to find the specified registry key or value.']; }
      if (sub === 'query') return ['', 'HKEY_LOCAL_MACHINE\\' + path.replace(/^(HKLM|HKEY_LOCAL_MACHINE)\\?/i, ''), '    ' + found.k + '    REG_DWORD    0x' + Number(found.key[found.k].get(this.host)).toString(16), ''];
      if (!this.isLocalAdmin) return ['ERROR: Access is denied.'];
      const di = a.findIndex((x) => lc(x) === '/d');
      found.key[found.k].set(this.host, di >= 0 ? a[di + 1] : 0);
      return ['The operation completed successfully.'];
    },
    netsh(a, raw) {
      const t = lc(raw.trim());
      if (!/^advfirewall/.test(t)) return ['The following command was not found: ' + raw.trim() + '.'];
      const f = dir.cfg(this.host).fw;
      const kv = kvArgs(raw);
      const names = { domainprofile: 'Domain', privateprofile: 'Private', publicprofile: 'Public' };
      if (/^advfirewall\s+show\s+(allprofiles|\w+profile)/.test(t)) {
        const which = /allprofiles/.test(t) ? Object.keys(f.profiles) : [names[t.match(/(\w+profile)/)[1]]];
        const out = [];
        which.forEach((p) => out.push(p + ' Profile Settings: ', '----------------------------------------------------------------------', 'State                                 ' + (f.profiles[p] ? 'ON' : 'OFF'), ''));
        return out.concat(['Ok.', '']);
      }
      if (/^advfirewall\s+set\s+(allprofiles|\w+profile)\s+state\s+(on|off)/.test(t)) {
        if (!this.isLocalAdmin) return ['The requested operation requires elevation (Run as administrator).'];
        const m = t.match(/set\s+(allprofiles|\w+profile)\s+state\s+(on|off)/);
        (m[1] === 'allprofiles' ? Object.keys(f.profiles) : [names[m[1]]]).forEach((p) => dir.fwSetProfile(this.host, p, m[2] === 'on'));
        return ['Ok.', ''];
      }
      if (/^advfirewall\s+firewall\s+show\s+rule/.test(t)) {
        const nm = kv.name || 'all';
        const re = wildcard(nm === 'all' ? '*' : nm);
        const rules = f.rules.filter((r) => re.test(r.name));
        return rules.length ? rules.reduce((o, r) => o.concat(ruleBlock(r)), []).concat(['Ok.', '']) : ['No rules match the specified criteria.'];
      }
      if (/^advfirewall\s+firewall\s+add\s+rule/.test(t)) {
        if (!this.isLocalAdmin) return ['The requested operation requires elevation (Run as administrator).'];
        try { dir.fwAddRule(this.host, { name: kv.name, proto: kv.protocol ? kv.protocol.toUpperCase().replace('ICMPV4', 'ICMPv4') : 'Any', port: kv.localport || 'Any', action: lc(kv.action) === 'block' ? 'Block' : 'Allow', profile: kv.profile ? kv.profile.replace(/\s/g, '') : 'Any', enabled: lc(kv.enable || 'yes') !== 'no' }); } catch (e) { return [e.message]; }
        return ['Ok.', ''];
      }
      if (/^advfirewall\s+firewall\s+set\s+rule/.test(t)) {
        if (!this.isLocalAdmin) return ['The requested operation requires elevation (Run as administrator).'];
        const en = lc(kv.enable || '') === 'yes';
        const hit = f.rules.filter((r) => (kv.group ? lc(r.group) === lc(kv.group) : kv.name ? lc(r.name) === lc(kv.name) : false));
        if (!hit.length) return ['No rules match the specified criteria.'];
        hit.forEach((r) => dir.fwSetRule(this.host, r.name, en));
        return ['Updated ' + hit.length + ' rule(s).', 'Ok.', ''];
      }
      if (/^advfirewall\s+firewall\s+delete\s+rule/.test(t)) {
        if (!this.isLocalAdmin) return ['The requested operation requires elevation (Run as administrator).'];
        const hit = f.rules.filter((r) => lc(r.name) === lc(kv.name || ''));
        if (!hit.length) return ['No rules match the specified criteria.'];
        hit.forEach((r) => dir.fwRemoveRule(this.host, r.name));
        return ['Deleted ' + hit.length + ' rule(s).', 'Ok.', ''];
      }
      return ['The syntax supplied for this command is not valid. Check help for the correct syntax.'];
    },
  });
  CMD.erase = CMD.del;
  CMD.rd = CMD.rmdir;
  CMD.md = CMD.mkdir;
  CMD.chdir = CMD.cd;

  function netAccounts(a) {
    const P = dir.policy;
    const flags = a.filter((x) => x.startsWith('/')).map(lc);
    const set = flags.filter((f) => /^\/(minpwlen|maxpwage|minpwage|uniquepw|lockoutthreshold|lockoutduration|lockoutwindow):/.test(f));
    if (set.length) {
      const denied = needAdmin(this);
      if (denied) return denied;
      const ch = {};
      set.forEach((f) => {
        const [k, v] = f.slice(1).split(':');
        const n = /^unlimited$/i.test(v) ? 0 : Number(v);
        if (k === 'minpwlen') ch.minLength = n;
        else if (k === 'maxpwage') ch.maxAgeDays = n;
        else if (k === 'minpwage') ch.minAgeDays = n;
        else if (k === 'uniquepw') ch.historyCount = n;
        else if (k === 'lockoutthreshold') ch.lockoutThreshold = n;
        else if (k === 'lockoutduration') ch.lockoutDurationMin = n;
        else if (k === 'lockoutwindow') ch.lockoutWindowMin = n;
      });
      try { dir.setPolicy(ch); } catch (e) { return [e.message, '', 'The command failed to complete successfully.']; }
      return [OK];
    }
    const pad = (k, v) => (k + ':').padEnd(54) + v;
    return [pad('Force user logoff how long after time expires?', 'Never'), pad('Minimum password age (days)', String(P.minAgeDays)), pad('Maximum password age (days)', P.maxAgeDays ? String(P.maxAgeDays) : 'Unlimited'), pad('Minimum password length', String(P.minLength)), pad('Length of password history maintained', P.historyCount ? String(P.historyCount) : 'None'), pad('Lockout threshold', P.lockoutThreshold ? String(P.lockoutThreshold) : 'Never'), pad('Lockout duration (minutes)', String(P.lockoutDurationMin)), pad('Lockout observation window (minutes)', String(P.lockoutWindowMin)), pad('Computer role', 'PRIMARY'), OK];
  }
  function netUser(a) {
    const flags = a.filter((x) => x.startsWith('/')).map(lc);
    const args = a.filter((x) => !x.startsWith('/'));
    const del = flags.includes('/delete');
    const add = flags.includes('/add');
    const dom = flags.includes('/domain') || this.host.isDC;
    const act = flags.find((f) => f.startsWith('/active'));
    if (dom && !this.host.isDC && !this.host.joined) return ['System error 1355 has occurred.', '', 'The specified domain either does not exist or could not be contacted.'];
    if (!args.length) {
      if (!dom) return ['', 'User accounts for \\\\' + this.host.name, '', RULE, 'Administrator            DefaultAccount           Guest', D.localAdmin + '                 WDAGUtilityAccount', OK];
      const names = dir.data.users.map((u) => u.sam).sort((x, y) => lc(x).localeCompare(lc(y)));
      return ['', 'User accounts for \\\\' + D.dcName, '', RULE].concat(cols(names, 25, 3), [OK]);
    }
    const sam = args[0];
    if (!dom) {
      if (lc(sam) === lc(D.localAdmin)) return ['User name                    ' + D.localAdmin, 'Full Name', 'Comment                      Local administrator of this lab PC', 'Account active               Yes', 'Account expires              Never', '', 'Local Group Memberships      *Administrators', 'Global Group memberships     *None', OK];
      return ['The user name could not be found.', '', helpMsg(2221)];
    }
    if (add || del || act) {
      const denied = needAdmin(this);
      if (denied) return denied;
    }
    try {
      if (add) {
        if (!args[1]) return ['The syntax of this command is incorrect.'];
        dir.createUser({ name: sam, sam, container: dir.DN_USERS, password: args[1] === '*' ? null : args[1], enabled: args[1] !== '*' });
        return [OK];
      }
      if (del) {
        const u = dir.resolve(sam, ['user']);
        if (!u) return ['The user name could not be found.', '', helpMsg(2221)];
        dir.remove(u);
        return [OK];
      }
      const u = dir.resolve(sam, ['user']);
      if (!u) return ['The user name could not be found.', '', helpMsg(2221)];
      if (act) { dir.update(u, { enabled: lc(act.split(':')[1] || 'yes') !== 'no' }); return [OK]; }
      if (args[1]) { const denied = needAdmin(this); if (denied) return denied; dir.setPassword(u, args[1], {}); return [OK]; }
      dir.refreshLock(u);
      const groups = dir.groupsOf(u, { implicit: true });
      const gl = groups.map((g) => '*' + g.name);
      const rows = [];
      for (let i = 0; i < gl.length; i += 2) rows.push(gl.slice(i, i + 2).map((x) => x.padEnd(24)).join('').replace(/\s+$/, ''));
      const pe = dir.pwdExpiresAt(u);
      return [
        'User name                    ' + u.sam, 'Full Name                    ' + u.display, 'Comment                      ' + (u.description || ''), "User's comment", 'Country/region code          000 (System Default)',
        'Account active               ' + (u.locked ? 'Locked' : u.enabled ? 'Yes' : 'No'), 'Account expires              ' + (u.accountExpires ? Lab.fmtDate(u.accountExpires, false) : 'Never'), '',
        'Password last set            ' + (u.pwdLastSet ? Lab.fmtDate(u.pwdLastSet) : 'Never'), 'Password expires             ' + (pe ? Lab.fmtDate(pe) : 'Never'),
        'Password changeable          ' + (u.pwdLastSet ? Lab.fmtDate(u.pwdLastSet) : 'Never'), 'Password required            Yes', 'User may change password     Yes', '',
        'Workstations allowed         All', 'Logon script', 'User profile', 'Home directory', 'Last logon                   ' + (u.lastLogon ? Lab.fmtDate(u.lastLogon) : 'Never'), '', 'Logon hours allowed          All', '',
        'Local Group Memberships', 'Global Group memberships     ' + (rows[0] || ''),
      ].concat(rows.slice(1).map((r) => '                             ' + r), [OK]);
    } catch (e) {
      if (e.code === 'Password') return ['The password does not meet the password policy requirements. Check the minimum password length, password complexity and password history requirements.', '', helpMsg(2245)];
      if (e.code === 'AlreadyExists') return ['The account already exists.', '', helpMsg(2224)];
      if (e instanceof dir.DirError) return [e.message, '', helpMsg(3534)];
      throw e;
    }
  }
  function netGroup(a) {
    const flags = a.filter((x) => x.startsWith('/')).map(lc);
    const args = a.filter((x) => !x.startsWith('/'));
    const add = flags.includes('/add');
    const del = flags.includes('/delete');
    if (!this.host.isDC && !this.host.joined) return ['System error 1355 has occurred.', '', 'The specified domain either does not exist or could not be contacted.'];
    if (!args.length) {
      const names = dir.data.groups.filter((g) => g.scope !== 'DomainLocal').map((g) => '*' + g.name).sort((x, y) => lc(x).localeCompare(lc(y)));
      return ['', 'Group Accounts for \\\\' + D.dcName, '', RULE].concat(cols(names, 25, 3), [OK]);
    }
    const gname = args[0];
    try {
      if ((add || del) && args.length === 1) {
        const denied = needAdmin(this); if (denied) return denied;
        if (add) { dir.createGroup({ name: gname, scope: 'Global' }); return [OK]; }
        const g = dir.resolve(gname, ['group']); if (!g) return ['The specified group does not exist.', '', helpMsg(2220)];
        dir.remove(g); return [OK];
      }
      const g = dir.resolve(gname, ['group']);
      if (!g) return ['The specified group does not exist.', '', helpMsg(2220)];
      if (args.length > 1 && (add || del)) {
        const denied = needAdmin(this); if (denied) return denied;
        args.slice(1).join(',').split(',').filter(Boolean).forEach((m) => {
          const o = dir.resolve(m, ['user', 'computer', 'group']);
          if (!o) throw new dir.DirError('The user name could not be found.', 'NotFound');
          if (add) dir.addMember(g, o); else dir.removeMember(g, o);
        });
        return [OK];
      }
      const mem = dir.membersOf(g, false).map((m) => m.sam);
      return ['Group name     ' + g.name, 'Comment        ' + (g.description || ''), '', 'Members', '', RULE].concat(cols(mem, 25, 3), [OK]);
    } catch (e) {
      if (e instanceof dir.DirError) return [e.message, '', helpMsg(e.code === 'NotFound' ? 2221 : 2236)];
      throw e;
    }
  }
  function netLocalGroup(a) {
    const flags = a.filter((x) => x.startsWith('/')).map(lc);
    const args = a.filter((x) => !x.startsWith('/'));
    if (!args.length) return ['', 'Aliases for \\\\' + this.host.name, '', RULE, '*Administrators', '*Remote Desktop Users', '*Users', OK];
    const gname = args[0];
    let info;
    try { info = dir.localGroupList(this.host, gname); } catch (e) { return ['The specified local group does not exist.', '', helpMsg(2220)]; }
    const add = flags.includes('/add'), del = flags.includes('/delete');
    if ((add || del) && args.length > 1) {
      if (!this.isLocalAdmin) return ['System error 5 has occurred.', '', 'Access is denied.'];
      try {
        args.slice(1).forEach((m) => (add ? dir.addLocalMember(this.host, gname, m) : dir.removeLocalMember(this.host, gname, m)));
      } catch (e) { return [e.message, '', helpMsg(add ? 1378 : 1377)]; }
      return [OK];
    }
    const comment = info.key === 'Administrators' ? 'Administrators have complete and unrestricted access to the computer/domain' : 'Members in this group are granted the right to logon remotely';
    return ['Alias name     ' + info.key, 'Comment        ' + comment, '', 'Members', '', RULE].concat(info.members.map((m) => m.name.replace(this.host.name + '\\', '')), [OK]);
  }

  Lab.Shell = Shell;
  Lab.ps = { runPipeline, evalExpr, cmdlets, renderItems };
})(typeof globalThis !== 'undefined' ? globalThis : window);
