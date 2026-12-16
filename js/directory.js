/* Directory engine: the simulated Active Directory database.
   Pure logic, no DOM. Used by both the GUI and the terminal.

   Two kinds of "computer" exist, exactly as in real life:
   - machines: the physical/virtual PCs (name, IP, power, who is signed in, joined or not)
   - AD computer accounts: objects in the directory that a joined machine uses to trust the domain */
(function (G) {
  'use strict';
  const Lab = (G.Lab = G.Lab || {});

  const D = {
    name: 'corp.local',
    netbios: 'CORP',
    dn: 'DC=corp,DC=local',
    sid: 'S-1-5-21-3623811015-3361044348-30300820',
    dcName: 'DC01',
    dcIp: '192.168.10.10',
    mask: '255.255.255.0',
    gateway: '192.168.10.1',
    localAdmin: 'labadmin',
    localAdminPwd: 'Local#Admin1',
  };
  const DN_USERS = 'CN=Users,' + D.dn;
  const DN_COMP = 'CN=Computers,' + D.dn;
  const DN_DC = 'OU=Domain Controllers,' + D.dn;
  const STORE_KEY = 'adlab.directory.v2';
  const SCHEMA = 2;
  const DAY = 86400000;
  const MIN = 60000;

  class DirError extends Error {
    constructor(msg, code) {
      super(msg);
      this.name = 'DirError';
      this.code = code || 'Generic';
    }
  }

  const lc = (s) => String(s == null ? '' : s).toLowerCase();
  const nowIso = () => new Date().toISOString();
  function guid() {
    const h = '0123456789abcdef';
    let s = '';
    for (let i = 0; i < 36; i++) {
      if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
      else if (i === 14) s += '4';
      else if (i === 19) s += h[((Math.random() * 4) | 0) + 8];
      else s += h[(Math.random() * 16) | 0];
    }
    return s;
  }
  const hex2 = (n) => (n & 255).toString(16).toUpperCase().padStart(2, '0');

  const listeners = [];
  const TYPES = { user: 'ADUser', group: 'ADGroup', computer: 'ADComputer', ou: 'ADOrganizationalUnit' };
  const CLASSES = { user: 'user', group: 'group', computer: 'computer', ou: 'organizationalUnit' };
  const DEFAULTS = {
    user: ['DistinguishedName', 'Enabled', 'GivenName', 'Name', 'ObjectClass', 'ObjectGUID', 'SamAccountName', 'SID', 'Surname', 'UserPrincipalName'],
    group: ['DistinguishedName', 'GroupCategory', 'GroupScope', 'Name', 'ObjectClass', 'ObjectGUID', 'SamAccountName', 'SID'],
    computer: ['DistinguishedName', 'DNSHostName', 'Enabled', 'Name', 'ObjectClass', 'ObjectGUID', 'SamAccountName', 'SID', 'UserPrincipalName'],
    ou: ['DistinguishedName', 'Name', 'ObjectClass', 'ObjectGUID'],
  };
  const DEFAULT_POLICY = { minLength: 7, complexity: true, maxAgeDays: 42, minAgeDays: 0, historyCount: 24, lockoutThreshold: 5, lockoutDurationMin: 30, lockoutWindowMin: 30 };

  /* ---------- event catalogue: id -> [description, task category] ---------- */
  const EV = {
    4720: ['A user account was created.', 'User Account Management'],
    4722: ['A user account was enabled.', 'User Account Management'],
    4723: ["An attempt was made to change an account's password.", 'User Account Management'],
    4724: ["An attempt was made to reset an account's password.", 'User Account Management'],
    4725: ['A user account was disabled.', 'User Account Management'],
    4726: ['A user account was deleted.', 'User Account Management'],
    4738: ['A user account was changed.', 'User Account Management'],
    4740: ['A user account was locked out.', 'User Account Management'],
    4767: ['A user account was unlocked.', 'User Account Management'],
    4727: ['A security-enabled global group was created.', 'Security Group Management'],
    4731: ['A security-enabled local group was created.', 'Security Group Management'],
    4754: ['A security-enabled universal group was created.', 'Security Group Management'],
    4728: ['A member was added to a security-enabled global group.', 'Security Group Management'],
    4729: ['A member was removed from a security-enabled global group.', 'Security Group Management'],
    4732: ['A member was added to a security-enabled local group.', 'Security Group Management'],
    4733: ['A member was removed from a security-enabled local group.', 'Security Group Management'],
    4756: ['A member was added to a security-enabled universal group.', 'Security Group Management'],
    4757: ['A member was removed from a security-enabled universal group.', 'Security Group Management'],
    4730: ['A security-enabled group was deleted.', 'Security Group Management'],
    4741: ['A computer account was created.', 'Computer Account Management'],
    4742: ['A computer account was changed.', 'Computer Account Management'],
    4743: ['A computer account was deleted.', 'Computer Account Management'],
    4624: ['An account was successfully logged on.', 'Logon'],
    4625: ['An account failed to log on.', 'Logon'],
    4768: ['A Kerberos authentication ticket (TGT) was requested.', 'Kerberos Authentication Service'],
    4776: ['The computer attempted to validate the credentials for an account.', 'Credential Validation'],
    5137: ['A directory service object was created.', 'Directory Service Changes'],
    5139: ['A directory service object was moved.', 'Directory Service Changes'],
    5141: ['A directory service object was deleted.', 'Directory Service Changes'],
    5138: ['A directory service object was undeleted.', 'Directory Service Changes'],
    4739: ['Domain Policy was changed.', 'Authentication Policy Change'],
    1102: ['The audit log was cleared.', 'Log clear'],
    4634: ['An account was logged off.', 'Logoff'],
    4778: ['A session was reconnected to a Window Station.', 'Other Logon/Logoff Events'],
    4779: ['A session was disconnected from a Window Station.', 'Other Logon/Logoff Events'],
  };

  /* ---------- default Windows Defender Firewall rules ---------- */
  const R = (name, group, proto, port, on) => ({ name, group, enabled: !!on, dir: 'Inbound', action: 'Allow', proto, port, profile: 'Any' });
  function defaultFw(isDC) {
    const rules = [
      R('Remote Desktop - User Mode (TCP-In)', 'Remote Desktop', 'TCP', '3389', false),
      R('Remote Desktop - User Mode (UDP-In)', 'Remote Desktop', 'UDP', '3389', false),
      R('File and Printer Sharing (SMB-In)', 'File and Printer Sharing', 'TCP', '445', isDC),
      R('File and Printer Sharing (Echo Request - ICMPv4-In)', 'File and Printer Sharing', 'ICMPv4', 'Any', true),
      R('Windows Remote Management (HTTP-In)', 'Windows Remote Management', 'TCP', '5985', isDC),
      R('Core Networking - Dynamic Host Configuration Protocol (DHCP-In)', 'Core Networking', 'UDP', '68', true),
    ];
    if (isDC) {
      rules.push(R('DNS (TCP, Incoming)', 'DNS Service', 'TCP', '53', true), R('DNS (UDP, Incoming)', 'DNS Service', 'UDP', '53', true),
        R('Kerberos Key Distribution Center (TCP-In)', 'Active Directory Domain Services', 'TCP', '88', true), R('Active Directory Domain Controller - LDAP (TCP-In)', 'Active Directory Domain Services', 'TCP', '389', true));
    }
    return { profiles: { Domain: true, Private: true, Public: true }, rules };
  }
  const portMatch = (spec, p) => String(spec) === 'Any' || String(spec).split(',').some((x) => {
    x = x.trim();
    if (x.includes('-')) { const [a, b] = x.split('-').map(Number); return p >= a && p <= b; }
    return Number(x) === p;
  });

  const dir = {
    domain: D,
    DN_USERS,
    DN_COMPUTERS: DN_COMP,
    DN_DC,
    DirError,
    TYPES,
    EV,
    data: null,
    actor: 'Administrator',
    _quiet: false,

    /* ---------- events & persistence ---------- */
    on(fn) {
      listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    changed() {
      this.save();
      listeners.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      });
    },
    save() {
      try {
        if (G.localStorage) G.localStorage.setItem(STORE_KEY, JSON.stringify(this.data));
      } catch (e) {
        /* storage full or blocked: the lab still works in memory */
      }
    },
    load() {
      try {
        const raw = G.localStorage && G.localStorage.getItem(STORE_KEY);
        if (raw) {
          const d = JSON.parse(raw);
          if (d && d.schema === SCHEMA) {
            this.data = d;
            return true;
          }
        }
      } catch (e) {
        /* ignore and reseed */
      }
      return false;
    },
    reset() {
      this.data = null;
      this.seed();
      this.changed();
    },
    init() {
      if (!this.load()) {
        this.seed();
        this.save();
      }
    },

    /* ---------- lookup ---------- */
    all() {
      const d = this.data;
      return [].concat(d.ous, d.users, d.groups, d.computers);
    },
    pool(kind) {
      const d = this.data;
      if (kind === 'user') return d.users;
      if (kind === 'group') return d.groups;
      if (kind === 'computer') return d.computers;
      if (kind === 'ou') return d.ous;
      return this.all();
    },
    byId(id) {
      return this.all().find((o) => o.id === id) || null;
    },
    dnOf(o) {
      return o.kind === 'ou' ? o.dn : 'CN=' + o.name + ',' + o.container;
    },
    parentDn(o) {
      if (o.kind === 'ou') return o.dn.slice(o.dn.indexOf(',') + 1);
      return o.container;
    },
    sidOf(o) {
      return D.sid + '-' + o.rid;
    },
    containers() {
      const base = [
        { kind: 'domain', dn: D.dn, name: D.name },
        { kind: 'container', dn: DN_COMP, name: 'Computers' },
        { kind: 'container', dn: DN_USERS, name: 'Users' },
      ];
      return base.concat(this.data.ous);
    },
    getContainer(dn) {
      const l = lc(dn);
      return this.containers().find((c) => lc(c.dn) === l) || null;
    },
    childContainers(dn) {
      const l = lc(dn);
      const kids = this.data.ous.filter((o) => lc(this.parentDn(o)) === l);
      kids.sort((a, b) => lc(a.name).localeCompare(lc(b.name)));
      return kids;
    },
    objectsIn(dn) {
      const l = lc(dn);
      const d = this.data;
      return [].concat(d.users, d.groups, d.computers).filter((o) => lc(o.container) === l);
    },
    canonical(o) {
      const dn = this.dnOf(o);
      const out = [];
      dn.split(',').forEach((p) => {
        if (!/^DC=/i.test(p)) out.unshift(p.replace(/^(CN|OU)=/i, ''));
      });
      return D.name + (out.length ? '/' + out.join('/') : '');
    },

    resolve(ident, kinds) {
      if (ident == null) return null;
      if (Array.isArray(ident)) ident = ident[0];
      if (typeof ident === 'object') {
        if (ident.__obj) return ident.__obj;
        ident = ident.DistinguishedName || ident.SamAccountName || ident.Name || null;
        if (ident == null) return null;
      }
      const s = String(ident).trim();
      const l = lc(s);
      const pool = this.all().filter((o) => !kinds || kinds.includes(o.kind));
      let r = pool.find((o) => lc(this.dnOf(o)) === l);
      if (r) return r;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
        r = pool.find((o) => lc(o.guid) === l);
        if (r) return r;
      }
      if (/^S-1-5-21-/i.test(s)) {
        r = pool.find((o) => o.kind !== 'ou' && lc(this.sidOf(o)) === l);
        if (r) return r;
      }
      r = pool.find((o) => o.kind !== 'ou' && lc(o.sam) === l);
      if (r) return r;
      r = pool.find((o) => o.kind === 'computer' && lc(o.name) === l);
      return r || null;
    },

    /* ---------- machines (the PCs themselves) ---------- */
    dcMachine() {
      return this.data.machines.find((m) => m.isDC);
    },
    machineByName(name) {
      const l = lc(name);
      return this.data.machines.find((m) => lc(m.name) === l) || null;
    },
    machineOf(ad) {
      return this.data.machines.find((m) => m.adId === ad.id) || null;
    },
    adOf(m) {
      return m.adId ? this.data.computers.find((c) => c.id === m.adId) || null : null;
    },
    trustBroken(m) {
      if (!m.joined || m.isDC) return false;
      const ad = this.adOf(m);
      return !ad || !ad.enabled;
    },
    /* DNS: only the DC and machines that joined the domain have a record */
    dnsLookup(name) {
      const s = lc(name).replace(/\.corp\.local$/, '');
      return this.data.machines.find((m) => lc(m.name) === s && (m.joined || m.isDC)) || null;
    },
    nextFreeIp() {
      const used = new Set(this.data.machines.map((m) => m.ip));
      for (let i = 101; i < 250; i++) if (!used.has('192.168.10.' + i)) return '192.168.10.' + i;
      throw new DirError('No free IP address is left in 192.168.10.0/24.', 'Invalid');
    },
    addMachine(p) {
      const name = String(p.name || '').trim().toUpperCase();
      if (!name || name.length > 15 || /[^A-Z0-9-]/.test(name))
        throw new DirError('The computer name must be 1 to 15 characters: letters, digits and hyphens only.', 'Invalid');
      if (this.machineByName(name)) throw new DirError('A computer named ' + name + ' already exists in the lab.', 'AlreadyExists');
      const ip = p.ip || this.nextFreeIp();
      if (!/^192\.168\.10\.\d{1,3}$/.test(ip) || this.data.machines.some((m) => m.ip === ip))
        throw new DirError('The IP address must be unused and inside 192.168.10.0/24.', 'Invalid');
      const n = this.data.machines.length + 1;
      const m = {
        id: 'm' + this.data.serial++, name, os: p.os || 'Windows 11 Pro', ip,
        mac: '00-15-5D-0A-02-' + hex2(n), online: p.online !== false, isDC: false,
        loggedOn: null, joined: false, adId: null, created: nowIso(),
      };
      this.data.machines.push(m);
      this.changed();
      return m;
    },
    removeMachine(m) {
      if (m.isDC) throw new DirError('The domain controller cannot be removed from this lab.', 'Access');
      this.data.machines.splice(this.data.machines.indexOf(m), 1);
      delete this.data.fs[m.id];
      this.changed();
    },
    setPower(m, on) {
      if (m.isDC && !on) throw new DirError('The domain controller must stay on in this lab.', 'Access');
      m.online = !!on;
      if (!on && !m.isDC) { m.loggedOn = null; if (m.cfg) { m.cfg.sessions = []; m.cfg.consoleDisc = false; } }
      this.changed();
    },

    /* ---------- domain join / leave ---------- */
    joinDomain(m, o) {
      o = o || {};
      if (m.isDC) throw new DirError('The domain controller is already part of the domain.', 'Invalid');
      if (m.joined) throw new DirError("Computer '" + m.name + "' is already in domain '" + D.name + "'.", 'Invalid');
      const dom = lc(o.domain || D.name);
      if (dom !== lc(D.name) && dom !== lc(D.netbios))
        throw new DirError('The specified domain either does not exist or could not be contacted.', 'NoDomain');
      const att = this._attempt(o.user, o.password, m, { domainAuth: true });
      if (!att.ok) throw new DirError(att.code === 'badcreds' ? 'Logon failure: unknown user name or bad password.' : att.message, 'Auth');
      const u = att.user;
      const admin = this.isAdmin(u);
      let ad = this.data.computers.find((c) => lc(c.name) === lc(m.name));
      let created = false;
      if (ad) {
        if (!admin) throw new DirError('An account with the same name exists in Active Directory. Re-using the account was blocked by security policy.', 'Access');
        const other = this.machineOf(ad);
        if (other && other !== m) other.adId = null;
      } else {
        if (!admin) {
          const used = this.data.computers.filter((c) => c.createdBy === u.sam).length;
          if (used >= 10) {
            this.data.flags = this.data.flags || {};
            this.data.flags.quotaHit = true;
            this.save();
          }
          if (used >= 10)
            throw new DirError('The directory service has exceeded the machine account quota (10). Your account is not allowed to add more workstations to the domain.', 'Quota');
          if (o.ou && lc(o.ou) !== lc(DN_COMP)) throw new DirError('Access is denied', 'Access');
        }
        const saved = this.actor;
        this.actor = u.sam;
        try {
          ad = this.createComputer({ name: m.name, container: admin && o.ou ? o.ou : DN_COMP });
        } finally {
          this.actor = saved;
        }
        ad.createdBy = u.sam;
        created = true;
      }
      ad.enabled = true;
      m.adId = ad.id;
      m.joined = true;
      m.loggedOn = null;
      this.changed();
      return { account: ad, created };
    },
    leaveDomain(m, o) {
      o = o || {};
      if (m.isDC) throw new DirError('The domain controller cannot leave the domain.', 'Access');
      if (!m.joined) throw new DirError("Computer '" + m.name + "' is not in a domain.", 'Invalid');
      const ad = this.adOf(m);
      if (o.user) {
        const att = this._attempt(o.user, o.password, m, { domainAuth: true });
        if (!att.ok) throw new DirError(att.code === 'badcreds' ? 'Logon failure: unknown user name or bad password.' : att.message, 'Auth');
        if (ad && ad.enabled && this.isAdmin(att.user)) {
          const saved = this.actor;
          this.actor = att.user.sam;
          try {
            this.update(ad, { enabled: false });
          } finally {
            this.actor = saved;
          }
        }
      }
      m.joined = false;
      m.adId = null;
      m.loggedOn = null;
      this.changed();
    },

    /* ---------- membership ---------- */
    explicitGroupsOf(o) {
      return this.data.groups.filter((g) => g.members.includes(o.id));
    },
    groupsOf(o, opts) {
      const out = [];
      const seen = new Set();
      const walk = (x) => {
        this.explicitGroupsOf(x).forEach((g) => {
          if (!seen.has(g.id)) {
            seen.add(g.id);
            out.push(g);
            if (opts && opts.recursive) walk(g);
          }
        });
      };
      walk(o);
      if (opts && opts.implicit) {
        const imp = this.data.groups.find((g) => g.builtinKey === (o.kind === 'computer' ? 'domcomputers' : 'domusers'));
        if (imp && o.kind !== 'group' && !seen.has(imp.id)) out.push(imp);
      }
      return out;
    },
    membersOf(g, recursive) {
      const out = [];
      const seen = new Set();
      const walk = (grp) => {
        let ids = grp.members.slice();
        if (grp.builtinKey === 'domusers') ids = ids.concat(this.data.users.map((u) => u.id));
        if (grp.builtinKey === 'domcomputers') ids = ids.concat(this.data.computers.map((c) => c.id));
        ids.forEach((id) => {
          if (seen.has(id)) return;
          seen.add(id);
          const m = this.byId(id);
          if (!m) return;
          if (m.kind === 'group' && recursive) walk(m);
          else out.push(m);
        });
      };
      walk(g);
      return out;
    },
    isAdmin(user) {
      const da = this.data.groups.find((g) => g.builtinKey === 'domadmins');
      return !!da && this.membersOf(da, true).some((m) => m.id === user.id);
    },
    addMember(group, member) {
      if (group.kind !== 'group') throw new DirError('The specified object is not a group.', 'Invalid');
      if (group.builtinKey === 'domusers' || group.builtinKey === 'domcomputers') throw new DirError('Access is denied', 'Access');
      if (member.kind === 'ou') throw new DirError('The specified object cannot be a group member.', 'Invalid');
      if (group.members.includes(member.id)) throw new DirError('The specified account name is already a member of the group', 'AlreadyMember');
      if (member.kind === 'group') {
        if (member.id === group.id || this.membersOf(member, true).some((m) => m.id === group.id))
          throw new DirError('A group cannot be a member of itself.', 'Invalid');
      }
      group.members.push(member.id);
      this.log({ id: group.scope === 'Global' ? 4728 : group.scope === 'DomainLocal' ? 4732 : 4756, target: member.sam || member.name, group: group.name });
      this.changed();
    },
    removeMember(group, member) {
      if (group.builtinKey === 'domusers' || group.builtinKey === 'domcomputers') throw new DirError('Access is denied', 'Access');
      const i = group.members.indexOf(member.id);
      if (i < 0) throw new DirError('The specified account name is not a member of the group', 'NotMember');
      group.members.splice(i, 1);
      this.log({ id: group.scope === 'Global' ? 4729 : group.scope === 'DomainLocal' ? 4733 : 4757, target: member.sam || member.name, group: group.name });
      this.changed();
    },

    /* ---------- policy and passwords ---------- */
    get policy() {
      return this.data.policy;
    },
    setPolicy(ch) {
      const p = Object.assign({}, this.data.policy);
      const num = (k, min, max) => {
        if (ch[k] === undefined) return;
        const v = Number(ch[k]);
        if (!Number.isFinite(v) || v < min || v > max) throw new DirError('The value for ' + k + ' must be between ' + min + ' and ' + max + '.', 'Invalid');
        p[k] = Math.round(v);
      };
      num('minLength', 0, 14);
      num('maxAgeDays', 0, 999);
      num('minAgeDays', 0, 998);
      num('historyCount', 0, 24);
      num('lockoutThreshold', 0, 999);
      num('lockoutDurationMin', 0, 99999);
      num('lockoutWindowMin', 1, 99999);
      if (ch.complexity !== undefined) p.complexity = !!ch.complexity;
      if (p.maxAgeDays > 0 && p.minAgeDays >= p.maxAgeDays) throw new DirError('The minimum password age must be less than the maximum password age.', 'Invalid');
      if (p.lockoutDurationMin > 0 && p.lockoutWindowMin > p.lockoutDurationMin) p.lockoutWindowMin = p.lockoutDurationMin;
      this.data.policy = p;
      this.log({ id: 4739 });
      this.changed();
    },
    checkPassword(pwd, sam, display) {
      const P = this.data.policy;
      const bad = () => new DirError('The password does not meet the length, complexity, or history requirement of the domain.', 'Password');
      if (!pwd || pwd.length < Math.max(P.minLength, 1)) throw bad();
      if (P.complexity) {
        let classes = 0;
        if (/[a-z]/.test(pwd)) classes++;
        if (/[A-Z]/.test(pwd)) classes++;
        if (/[0-9]/.test(pwd)) classes++;
        if (/[^A-Za-z0-9]/.test(pwd)) classes++;
        if (classes < 3) throw bad();
        const p = lc(pwd);
        if (sam && lc(sam).length >= 3 && p.includes(lc(sam))) throw bad();
        const toks = String(display || '').split(/[\s,.\-_]+/).filter((t) => t.length >= 3);
        if (toks.some((t) => p.includes(lc(t)))) throw bad();
      }
    },
    pwdExpiresAt(u) {
      const P = this.data.policy;
      if (u.neverExpires || !u.pwdLastSet || !P.maxAgeDays) return null;
      return new Date(new Date(u.pwdLastSet).getTime() + P.maxAgeDays * DAY);
    },
    passwordExpired(u) {
      if (u.mustChange) return true;
      const e = this.pwdExpiresAt(u);
      return !!e && Date.now() > e.getTime();
    },
    accountExpired(u) {
      return !!u.accountExpires && Date.now() > new Date(u.accountExpires).getTime();
    },
    refreshLock(u) {
      const P = this.data.policy;
      if (u.locked && P.lockoutDurationMin > 0 && u.lockoutTime && Date.now() - new Date(u.lockoutTime).getTime() > P.lockoutDurationMin * MIN) {
        u.locked = false;
        u.badPwdCount = 0;
      }
      return u.locked;
    },
    setPassword(u, pwd, opts) {
      this.checkPassword(pwd, u.sam, u.display || u.name);
      u.password = pwd;
      u.pwdHistory = (u.pwdHistory || []).concat(pwd).slice(-Math.max(this.data.policy.historyCount, 1));
      u.mustChange = !!(opts && opts.mustChange);
      u.pwdLastSet = u.mustChange ? null : nowIso();
      if (opts && opts.unlock && u.locked) {
        u.locked = false;
        u.badPwdCount = 0;
        u.lockoutTime = null;
        this.log({ id: 4767, target: u.sam });
      }
      u.modified = nowIso();
      this.log({ id: 4724, target: u.sam });
      this.changed();
    },
    changePassword(u, oldPwd, newPwd) {
      if (u.password !== oldPwd) throw new DirError('The specified network password is not correct.', 'Auth');
      const P = this.data.policy;
      if (P.minAgeDays > 0 && u.pwdLastSet && Date.now() - new Date(u.pwdLastSet).getTime() < P.minAgeDays * DAY && !u.mustChange)
        throw new DirError('The password cannot be changed yet: the minimum password age has not been reached.', 'Password');
      this.checkPassword(newPwd, u.sam, u.display || u.name);
      if (P.historyCount > 0 && (u.pwdHistory || []).slice(-P.historyCount).includes(newPwd))
        throw new DirError('The password does not meet the length, complexity, or history requirement of the domain.', 'Password');
      u.password = newPwd;
      u.pwdHistory = (u.pwdHistory || []).concat(newPwd).slice(-Math.max(P.historyCount, 1));
      u.mustChange = false;
      u.pwdLastSet = nowIso();
      u.modified = nowIso();
      const saved = this.actor;
      this.actor = u.sam;
      try {
        this.log({ id: 4723, target: u.sam });
      } finally {
        this.actor = saved;
      }
      this.changed();
    },

    /* ---------- sign-in ---------- */
    parseAccount(raw) {
      let s = String(raw || '').trim();
      let local = false;
      if (/^\.\\/.test(s)) {
        local = true;
        s = s.slice(2);
      } else if (/^[^\\@]+\\/.test(s)) {
        const dom = s.split('\\')[0];
        if (lc(dom) !== lc(D.netbios) && lc(dom) !== lc(D.name)) local = true;
        s = s.slice(dom.length + 1);
      }
      s = s.replace(new RegExp('@' + D.name.replace('.', '\\.') + '$', 'i'), '');
      return { sam: s, local };
    },
    /* Core credential check shared by sign-in and domain join. Applies lockout rules and writes events. */
    _attempt(rawUser, pwd, m, opts) {
      opts = opts || {};
      const type = opts.type || (opts.domainAuth ? 3 : 2);
      const caller = opts.caller || m.name;
      const srcIp = opts.srcIp;
      const acct = this.parseAccount(rawUser);
      const dc = D.dcName;
      const fail = (code, message, sub, reason, u) => {
        this.logOn(m.name, { id: 4625, level: 'Audit Failure', target: acct.sam, caller, srcIp, type, status: { reason, code: sub.main || '0xC000006D', sub: sub.sub } });
        if (u) this.logOn(dc, { id: 4776, level: 'Audit Failure', target: u.sam, caller, status: { code: sub.sub } });
        return { ok: false, code, message };
      };
      if (!m.online) return { ok: false, code: 'offline', message: 'This computer is powered off.' };
      if (!opts.domainAuth && (acct.local || !m.joined)) {
        if (lc(acct.sam) === lc(D.localAdmin) && pwd === D.localAdminPwd) {
          this.logOn(m.name, { id: 4624, target: acct.sam, caller: m.name, type });
          return { ok: true, local: true, user: null, name: D.localAdmin };
        }
        return fail('badcreds', 'The user name or password is incorrect.', { sub: '0xC000006A' }, 'Unknown user name or bad password.');
      }
      if (!opts.domainAuth && this.trustBroken(m))
        return fail('trust', 'The trust relationship between this workstation and the primary domain failed.', { main: '0xC000018D', sub: '0xC0000000' }, 'The trust relationship between this workstation and the primary domain failed.');
      const u = this.data.users.find((x) => lc(x.sam) === lc(acct.sam));
      if (!u) return fail('badcreds', 'The user name or password is incorrect.', { sub: '0xC0000064' }, 'Unknown user name or bad password.');
      this.refreshLock(u);
      if (u.locked) return fail('locked', 'The referenced account is currently locked out and may not be logged on to.', { main: '0xC0000234', sub: '0xC0000234' }, 'Account locked out.', u);
      if (!u.enabled) return fail('disabled', 'Your account has been disabled. Please see your system administrator.', { main: '0xC000006E', sub: '0xC0000072' }, 'Account currently disabled.', u);
      if (this.accountExpired(u)) return fail('expired', 'Your account has expired. Please see your system administrator.', { main: '0xC000006E', sub: '0xC0000193' }, 'Account expired.', u);
      if (u.password !== pwd) {
        const P = this.data.policy;
        if (u.badPwdTime && Date.now() - new Date(u.badPwdTime).getTime() > P.lockoutWindowMin * MIN) u.badPwdCount = 0;
        u.badPwdCount = (u.badPwdCount || 0) + 1;
        u.badPwdTime = nowIso();
        const res = fail('badcreds', 'The user name or password is incorrect.', { sub: '0xC000006A' }, 'Unknown user name or bad password.', u);
        if (P.lockoutThreshold > 0 && u.badPwdCount >= P.lockoutThreshold) {
          u.locked = true;
          u.lockoutTime = nowIso();
          u.badPwdCount = 0;
          this.logOn(dc, { id: 4740, target: u.sam, caller });
        }
        this.changed();
        return res;
      }
      if (this.passwordExpired(u)) {
        const r = fail('pwdexpired', u.mustChange ? 'You must change your password before signing in for the first time.' : 'Your password has expired and must be changed.', { main: '0xC0000224', sub: '0xC0000224' }, 'The user must change the password at next logon.', null);
        r.user = u;
        return r;
      }
      u.badPwdCount = 0;
      if (!opts.domainAuth) {
        u.lastLogon = nowIso();
        this.logOn(m.name, { id: 4624, target: u.sam, caller: m.name, type });
      }
      this.logOn(dc, { id: 4768, target: u.sam, caller });
      this.changed();
      return { ok: true, user: u, name: u.sam };
    },
    signIn(m, rawUser, pwd) {
      const r = this._attempt(rawUser, pwd, m, {});
      if (r.ok) m.loggedOn = r.local ? D.localAdmin : r.user.sam;
      this.changed();
      return r;
    },
    signOut(m) {
      if (m.isDC) return;
      m.loggedOn = null;
      if (m.cfg) m.cfg.consoleDisc = false;
      this.changed();
    },


    /* ---------- per-machine settings: Remote Desktop, local groups, firewall ---------- */
    cfg(m) {
      if (!m.cfg) m.cfg = { rdp: { enabled: false, nla: true }, fw: defaultFw(!!m.isDC), groups: { 'Remote Desktop Users': [], Administrators: [] }, sessions: [], nextSession: 2, consoleDisc: false };
      return m.cfg;
    },
    expandIds(ids) {
      const out = new Set();
      ids.forEach((id) => {
        const o = this.byId(id);
        if (!o) return;
        out.add(o.id);
        if (o.kind === 'group') this.membersOf(o, true).forEach((x) => out.add(x.id));
      });
      return out;
    },
    isLocalAdminOn(m, sam) {
      if (!sam) return false;
      if (lc(sam) === lc(D.localAdmin) && !m.isDC) return true;
      if (m.isDC) return lc(sam) === 'administrator' || !!this.isAdminSam(sam);
      const u = this.data.users.find((x) => lc(x.sam) === lc(sam));
      if (!u || !m.joined) return false;
      return this.isAdmin(u) || this.expandIds(this.cfg(m).groups.Administrators).has(u.id);
    },
    isAdminSam(sam) {
      const u = this.data.users.find((x) => lc(x.sam) === lc(sam));
      return u && this.isAdmin(u);
    },
    localGroupList(m, group) {
      const key = ['Remote Desktop Users', 'Administrators'].find((g) => lc(g) === lc(group));
      if (!key) throw new DirError("The group '" + group + "' was not found on " + m.name + '.', 'NotFound');
      const out = [];
      if (key === 'Administrators') {
        out.push({ name: m.name + '\\Administrator', implicit: true });
        if (!m.isDC) out.push({ name: m.name + '\\' + D.localAdmin, implicit: true });
        if (m.joined || m.isDC) out.push({ name: D.netbios + '\\Domain Admins', implicit: true });
      }
      this.cfg(m).groups[key].forEach((id) => {
        const o = this.byId(id);
        if (o) out.push({ name: D.netbios + '\\' + (o.sam || o.name), id: o.id, kind: o.kind });
      });
      return { key, members: out };
    },
    addLocalMember(m, group, ident) {
      const { key } = this.localGroupList(m, group);
      if (!m.joined && !m.isDC) throw new DirError('The specified account name is not valid on a computer that is not joined to the domain.', 'Invalid');
      const acct = this.parseAccount(ident);
      const o = this.resolve(acct.sam, ['user', 'group']);
      if (!o) throw new DirError("Principal '" + ident + "' was not found.", 'NotFound');
      const ids = this.cfg(m).groups[key];
      if (ids.includes(o.id)) throw new DirError('The specified account name is already a member of the group.', 'AlreadyMember');
      ids.push(o.id);
      this.log({ id: 4732, target: o.sam || o.name, group: key });
      this.changed();
    },
    removeLocalMember(m, group, ident) {
      const { key } = this.localGroupList(m, group);
      const acct = this.parseAccount(ident);
      const o = this.resolve(acct.sam, ['user', 'group']);
      const ids = this.cfg(m).groups[key];
      const i = o ? ids.indexOf(o.id) : -1;
      if (i < 0) throw new DirError('The specified account name is not a member of the group.', 'NotMember');
      ids.splice(i, 1);
      this.log({ id: 4733, target: o.sam || o.name, group: key });
      this.changed();
    },
    /* firewall */
    fwProfile(m) {
      return (m.joined || m.isDC) && this.dcMachine().online ? 'Domain' : 'Public';
    },
    fwAllows(m, proto, port) {
      const f = this.cfg(m).fw;
      const prof = this.fwProfile(m);
      if (!f.profiles[prof]) return true;
      const hits = f.rules.filter((r) => r.enabled && r.dir === 'Inbound' && (r.proto === 'Any' || r.proto === proto) && portMatch(r.port, port) && (r.profile === 'Any' || r.profile.split(',').includes(prof)));
      if (hits.some((r) => r.action === 'Block')) return false;
      return hits.some((r) => r.action === 'Allow');
    },
    fwSetRule(m, name, enabled) {
      const r = this.cfg(m).fw.rules.find((x) => lc(x.name) === lc(name));
      if (!r) throw new DirError("No MSFT_NetFirewallRule objects found with property 'DisplayName' equal to '" + name + "'.", 'NotFound');
      r.enabled = !!enabled;
      this.changed();
    },
    fwAddRule(m, r) {
      const f = this.cfg(m).fw;
      if (!r.name || !String(r.name).trim()) throw new DirError('The rule needs a name.', 'Invalid');
      if (f.rules.some((x) => lc(x.name) === lc(r.name))) throw new DirError('Cannot create a file when that file already exists.', 'AlreadyExists');
      if (r.port !== 'Any' && !/^\d{1,5}([-,]\d{1,5})*$/.test(String(r.port))) throw new DirError('The port must be a number, a list (80,443), a range (5000-5100) or Any.', 'Invalid');
      if (r.action === 'Block') { this.data.flags = this.data.flags || {}; (this.data.flags.blockRuleSeen = this.data.flags.blockRuleSeen || {})[m.name] = true; }
      f.rules.push({ name: r.name, group: r.group || '', enabled: r.enabled !== false, dir: 'Inbound', action: r.action || 'Allow', proto: r.proto || 'TCP', port: String(r.port || 'Any'), profile: r.profile || 'Any' });
      this.changed();
    },
    fwRemoveRule(m, name) {
      const f = this.cfg(m).fw;
      const i = f.rules.findIndex((x) => lc(x.name) === lc(name));
      if (i < 0) throw new DirError("No rule named '" + name + "' was found.", 'NotFound');
      f.rules.splice(i, 1);
      this.changed();
    },
    fwSetProfile(m, profile, on) {
      const f = this.cfg(m).fw;
      if (!(profile in f.profiles)) throw new DirError("The profile '" + profile + "' is not valid. Use Domain, Private or Public.", 'Invalid');
      f.profiles[profile] = !!on;
      this.changed();
    },
    /* Remote Desktop */
    listening(m, port) {
      if (port === 3389) return this.cfg(m).rdp.enabled;
      if (port === 445 || port === 135 || port === 5985) return true;
      if (port === 53 || port === 88 || port === 389) return !!m.isDC;
      return false;
    },
    setRdp(m, enabled, nla, withFirewall) {
      const c = this.cfg(m);
      c.rdp.enabled = !!enabled;
      if (nla !== undefined) c.rdp.nla = !!nla;
      if (withFirewall) c.fw.rules.filter((r) => r.group === 'Remote Desktop').forEach((r) => (r.enabled = !!enabled));
      this.changed();
    },
    rdpAuthorized(m, acct) {
      if (acct.local) return lc(acct.sam) === lc(D.localAdmin);
      const u = this.data.users.find((x) => lc(x.sam) === lc(acct.sam));
      if (!u) return false;
      if (this.isLocalAdminOn(m, u.sam)) return true;
      return this.expandIds(this.cfg(m).groups['Remote Desktop Users']).has(u.id);
    },
    sessionsOf(m) {
      const c = this.cfg(m);
      const out = [];
      if (m.loggedOn) out.push({ id: 1, name: 'console', user: m.loggedOn, state: c.consoleDisc ? 'Disc' : 'Active', from: '', start: m.created, console: true });
      return out.concat(c.sessions.map((s) => Object.assign({}, s)));
    },
    resolveTarget(from, name) {
      const s = lc(String(name || '').trim());
      if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return this.data.machines.find((x) => x.ip === s) || null;
      if (!(from.joined || from.isDC) && lc(from.name) !== s) return null;
      return lc(from.name) === s.replace(/\.corp\.local$/, '') ? from : this.dnsLookup(s);
    },
    rdpWhy(t) {
      if (!t.online) return 'offline';
      if (!this.fwAllows(t, 'TCP', 3389)) return 'firewall';
      if (!this.cfg(t).rdp.enabled) return 'rdp-off';
      return null;
    },
    noteRdp(t, why) {
      if (why !== 'firewall' && why !== 'rdp-off') return;
      this.data.flags = this.data.flags || {};
      const k = why === 'firewall' ? 'rdpBlocked' : 'rdpRefused';
      (this.data.flags[k] = this.data.flags[k] || {})[t.name] = true;
      this.save();
    },
    rdpConnect(from, targetName, rawUser, pwd, opts) {
      opts = opts || {};
      const cant = 'Remote Desktop can\'t connect to the remote computer for one of these reasons:\n1) Remote access to the server is not enabled\n2) The remote computer is turned off\n3) The remote computer is not available on the network\nMake sure the remote computer is turned on and connected to the network, and that remote access is enabled.';
      const t = this.resolveTarget(from, targetName);
      this.data.flags = this.data.flags || {};
      if (t && t.id === from.id) return { ok: false, code: 'self', message: "Remote Desktop can't connect to the same computer that you are currently using. Specify the name of a different computer." };
      if (!t) { this.data.flags.rdpNoName = this.data.flags.rdpNoName || {}; this.data.flags.rdpNoName[String(targetName).trim()] = true; this.save(); }
      if (!t) return { ok: false, code: 'noname', message: 'Remote Desktop can\'t find the computer "' + targetName + '". This might mean that "' + targetName + '" does not belong to the specified network. Verify the computer name and domain that you are trying to connect to.' };
      const why = this.rdpWhy(t);
      if (why) { this.noteRdp(t, why); return { ok: false, code: 'cantconnect', why, message: cant }; }
      const c = this.cfg(t);
      const acct = this.parseAccount(rawUser);
      const callerInfo = { caller: from.name, srcIp: from.ip, type: c.rdp.nla ? 3 : 10 };
      let user = null;
      if (acct.local || !t.joined) {
        if (!(lc(acct.sam) === lc(D.localAdmin) && pwd === D.localAdminPwd)) {
          this.logOn(t.name, Object.assign({ id: 4625, level: 'Audit Failure', target: acct.sam, status: { reason: 'Unknown user name or bad password.', code: '0xC000006D', sub: '0xC000006A' } }, callerInfo));
          this.changed();
          return { ok: false, code: 'badcreds', message: 'The user name or password is incorrect.' };
        }
      } else {
        if (this.trustBroken(t)) {
          this.logOn(t.name, Object.assign({ id: 4625, level: 'Audit Failure', target: acct.sam, status: { reason: 'The trust relationship between this workstation and the primary domain failed.', code: '0xC000018D', sub: '0xC0000000' } }, callerInfo));
          this.changed();
          return { ok: false, code: 'trust', message: 'The trust relationship between this workstation and the primary domain failed.' };
        }
        const att = this._attempt(rawUser, pwd, t, Object.assign({ domainAuth: true }, callerInfo));
        if (!att.ok) { this.changed(); return att; }
        user = att.user;
      }
      const sam = user ? user.sam : D.localAdmin;
      if (!this.rdpAuthorized(t, { sam, local: !user })) {
        this.logOn(t.name, Object.assign({ id: 4625, level: 'Audit Failure', target: sam, status: { reason: 'The user has not been granted the requested logon type at this machine.', code: '0xC000015B', sub: '0xC000015B' } }, callerInfo, { type: 10 }));
        (this.data.flags.rdpDenied = this.data.flags.rdpDenied || {})[t.name] = true;
        this.changed();
        return { ok: false, code: 'denied', message: 'The connection was denied because the user account is not authorized for remote login.' };
      }
      let s = c.sessions.find((x) => lc(x.user) === lc(sam));
      const others = this.sessionsOf(t).filter((x) => x.state === 'Active' && lc(x.user) !== lc(sam));
      if (t.isDC) {
        if (!s && c.sessions.filter((x) => x.state === 'Active').length >= 2) return { ok: false, code: 'limit', message: 'The terminal server has exceeded the maximum number of allowed connections.' };
      } else if (others.length) {
        if (!opts.force) return { ok: false, code: 'confirm', who: others[0].user, message: others[0].user + ' is signed in to ' + t.name + '. If you continue, their session will be disconnected.' };
        others.forEach((o) => this.disconnectSession(t, o.id, true));
      }
      if (s) {
        s.state = 'Active';
        s.from = from.name;
        this.logOn(t.name, { id: 4778, target: sam, caller: from.name, srcIp: from.ip, sessionName: 'RDP-Tcp#' + s.id });
      } else {
        s = { id: c.nextSession++, name: 'rdp-tcp#' + (c.nextSession - 1), user: sam, state: 'Active', from: from.name, start: nowIso() };
        c.sessions.push(s);
        this.logOn(t.name, Object.assign({ id: 4624, target: sam }, callerInfo, { type: 10 }));
      }
      this.changed();
      return { ok: true, session: s, target: t };
    },
    reconnectConsole(m) {
      const c = this.cfg(m);
      if (!m.loggedOn || !c.consoleDisc) return;
      if (c.sessions.some((s) => s.state === 'Active')) throw new DirError('This PC is being used remotely. Ask the remote user to disconnect first.', 'Invalid');
      c.consoleDisc = false;
      this.logOn(m.name, { id: 4778, target: m.loggedOn, caller: 'Console', sessionName: 'Console' });
      this.changed();
    },
    disconnectSession(m, id, quiet) {
      const c = this.cfg(m);
      if (id === 1 && m.loggedOn) {
        if (c.consoleDisc) throw new DirError('The session is already disconnected.', 'Invalid');
        c.consoleDisc = true;
        this.logOn(m.name, { id: 4779, target: m.loggedOn, caller: 'Console', sessionName: 'Console', subject: this.actor });
      } else {
        const s = c.sessions.find((x) => x.id === id);
        if (!s) throw new DirError('No session with ID ' + id + ' exists on ' + m.name + '.', 'NotFound');
        if (s.state === 'Disc') throw new DirError('The session is already disconnected.', 'Invalid');
        s.state = 'Disc';
        this.logOn(m.name, { id: 4779, target: s.user, caller: s.from, sessionName: 'RDP-Tcp#' + s.id, subject: this.actor });
      }
      if (!quiet) this.changed();
    },
    logoffSession(m, id) {
      const c = this.cfg(m);
      if (id === 1 && m.loggedOn) {
        if (m.isDC) throw new DirError('The Administrator console session of the domain controller cannot be signed off in this lab.', 'Access');
        this.logOn(m.name, { id: 4634, target: m.loggedOn, type: 2 });
        c.consoleDisc = false;
        m.loggedOn = null;
      } else {
        const i = c.sessions.findIndex((x) => x.id === id);
        if (i < 0) throw new DirError('No session with ID ' + id + ' exists on ' + m.name + '.', 'NotFound');
        this.logOn(m.name, { id: 4634, target: c.sessions[i].user, type: 10 });
        c.sessions.splice(i, 1);
      }
      this.changed();
    },
    restartMachine(m) {
      const c = this.cfg(m);
      c.sessions = [];
      c.consoleDisc = false;
      this.signOut(m);
    },

    /* ---------- event log ---------- */
    log(o) {
      /* an AD-side change recorded on the domain controller, performed by the current actor */
      this.logOn(D.dcName, Object.assign({ subject: this.actor }, o));
    },
    logOn(computer, o) {
      if (this._quiet || !this.data) return;
      const ev = Object.assign({ subject: this.actor, level: 'Audit Success' }, o, { computer, time: o.time || nowIso() });
      ev.n = this.data.eventSeq++;
      this.data.events.push(ev);
      if (this.data.events.length > 3000) this.data.events.splice(0, this.data.events.length - 3000);
    },
    clearLog(computer) {
      this.data.events = this.data.events.filter((e) => lc(e.computer) !== lc(computer));
      this.logOn(computer, { id: 1102 });
      this.changed();
    },
    eventsFor(computer) {
      return this.data.events.filter((e) => !computer || lc(e.computer) === lc(computer)).sort((a, b) => b.n - a.n);
    },
    eventMessage(e) {
      const head = EV[e.id] ? EV[e.id][0] : 'Event ' + e.id;
      const T = (k, v) => '\t' + k + ':\t\t' + v;
      const subj = 'Subject:\n' + [T('Account Name', e.subject), T('Account Domain', D.netbios)].join('\n');
      const lines = [head, ''];
      const tgt = e.target || '';
      if ([4720, 4722, 4723, 4724, 4725, 4726, 4738, 4767].includes(e.id)) {
        lines.push(subj, '', (e.id === 4720 ? 'New Account' : 'Target Account') + ':', T('Account Name', tgt), T('Account Domain', D.netbios));
      } else if (e.id === 4740) {
        lines.push('Subject:', T('Account Name', e.computer + '$'), T('Account Domain', D.netbios), '', 'Account That Was Locked Out:', T('Account Name', tgt), '', 'Additional Information:', T('Caller Computer Name', e.caller || ''));
      } else if ([4727, 4731, 4754, 4730].includes(e.id)) {
        lines.push(subj, '', (e.id === 4730 ? 'Group' : 'New Group') + ':', T('Group Name', tgt), T('Group Domain', D.netbios));
      } else if ([4728, 4729, 4732, 4733, 4756, 4757].includes(e.id)) {
        lines.push('Member:', T('Account Name', tgt), '', 'Group:', T('Group Name', e.group || ''), T('Group Domain', D.netbios), '', subj);
      } else if ([4741, 4742, 4743].includes(e.id)) {
        lines.push(subj, '', (e.id === 4741 ? 'New Computer Account' : 'Target Computer') + ':', T('Account Name', tgt), T('Account Domain', D.netbios));
      } else if (e.id === 4624) {
        lines.push('Logon Information:', T('Logon Type', e.type || 2), '', 'New Logon:', T('Account Name', tgt), T('Account Domain', D.netbios), '', 'Network Information:', T('Workstation Name', e.caller || e.computer), T('Source Network Address', e.srcIp || '-'));
      } else if (e.id === 4625) {
        const s = e.status || {};
        lines.push('Logon Information:', T('Logon Type', e.type || 2), '', 'Account For Which Logon Failed:', T('Account Name', tgt), T('Account Domain', D.netbios), '', 'Failure Information:', T('Failure Reason', s.reason || 'Unknown user name or bad password.'), T('Status', s.code || '0xC000006D'), T('Sub Status', s.sub || '0xC000006A'), '', 'Network Information:', T('Workstation Name', e.caller || e.computer), T('Source Network Address', e.srcIp || '-'));
      } else if (e.id === 4768) {
        const cm = this.machineByName(e.caller);
        lines.push('Account Information:', T('Account Name', tgt), T('Supplied Realm Name', D.netbios), '', 'Network Information:', T('Client Address', '::ffff:' + (cm ? cm.ip : '192.168.10.1')), '', 'Additional Information:', T('Result Code', '0x0'));
      } else if (e.id === 4776) {
        const s = e.status || {};
        lines.push('Authentication Package:\tMICROSOFT_AUTHENTICATION_PACKAGE_V1_0', 'Logon Account:\t' + tgt, 'Source Workstation:\t' + (e.caller || ''), 'Error Code:\t' + (s.code || '0x0'));
      } else if ([5137, 5139, 5141, 5138].includes(e.id)) {
        lines.push(subj, '', 'Object:', T('DN', tgt), T('Class', e.cls || 'organizationalUnit'));
      } else if (e.id === 4739) {
        lines.push(subj, '', 'Domain:', T('Domain Name', D.netbios), '', 'Changed Attributes:', T('Password Policy', 'Updated'), T('Lockout Policy', 'Updated'));
      } else if (e.id === 4778 || e.id === 4779) {
        lines.push(subj.replace(e.subject, tgt), '', 'Session:', T('Session Name', e.sessionName || 'RDP-Tcp#?'), '', 'Additional Information:', T('Client Name', e.caller || '-'), T('Client Address', e.srcIp || '-'));
      } else if (e.id === 4634) {
        lines.push('Subject:', T('Account Name', tgt), T('Account Domain', D.netbios), '', 'Logon Type:\t\t\t' + (e.type || 10));
      } else if (e.id === 1102) {
        lines.push(subj);
      } else lines.push(subj);
      return lines.join('\n');
    },

    /* ---------- validation ---------- */
    checkName(name, what) {
      if (!name || !String(name).trim()) throw new DirError('The ' + what + ' name cannot be empty.', 'Invalid');
      if (/[,=\\"<>;+#]/.test(name)) throw new DirError('The ' + what + ' name contains characters that are not allowed: , = \\ " < > ; + #', 'Invalid');
      if (String(name).length > 64) throw new DirError('The ' + what + ' name is too long (64 characters maximum).', 'Invalid');
    },
    checkSam(sam, isComputer) {
      const max = isComputer ? 16 : 20;
      if (!sam || sam.length > max || /["/\\[\]:;|=,+*?<>@]/.test(sam) || /^\s|\s$/.test(sam))
        throw new DirError('The name provided is not a properly formed account name.', 'Invalid');
      const l = lc(sam);
      if (this.data.users.concat(this.data.groups, this.data.computers).some((o) => lc(o.sam) === l))
        throw new DirError('The specified account already exists', 'AlreadyExists');
    },
    needContainer(dn, allowRoot) {
      const c = this.getContainer(dn);
      if (!c) throw new DirError('Directory object not found', 'NotFound');
      if (c.kind === 'domain' && allowRoot === false) throw new DirError('A naming violation has occurred.', 'Naming');
      return c;
    },
    checkCnFree(name, containerDn, ignore) {
      const l = lc(name);
      const cl = lc(containerDn);
      const clash = this.all().some((o) => o !== ignore && o.kind !== 'ou' && lc(o.container) === cl && lc(o.name) === l);
      if (clash) throw new DirError('The specified account already exists', 'AlreadyExists');
    },

    /* ---------- create ---------- */
    createUser(p) {
      const given = (p.given || '').trim();
      const surname = (p.surname || '').trim();
      const name = (p.name || [given, surname].filter(Boolean).join(' ') || p.sam || '').trim();
      this.checkName(name, 'user');
      const sam = (p.sam || name.slice(0, 20)).trim();
      const container = p.container || DN_USERS;
      this.needContainer(container);
      this.checkSam(sam, false);
      this.checkCnFree(name, container);
      const enabled = p.enabled === true;
      if (p.password) this.checkPassword(p.password, sam, p.display || name);
      else if (enabled) throw new DirError('The password does not meet the length, complexity, or history requirement of the domain.', 'Password');
      const u = {
        id: 'u' + this.data.serial++, kind: 'user', name, sam, given, surname, display: p.display || name, container,
        upn: p.upn || sam + '@' + D.name, enabled, locked: false, password: p.password || null,
        pwdLastSet: p.password && !p.changePwd ? nowIso() : null, mustChange: !!p.changePwd, neverExpires: !!p.neverExpires,
        department: p.department || '', title: p.title || '', description: p.description || '', email: p.email || '', office: p.office || '',
        accountExpires: p.accountExpires || null, badPwdCount: 0, badPwdTime: null, lockoutTime: null, pwdHistory: p.password ? [p.password] : [],
        created: nowIso(), modified: nowIso(), lastLogon: null, rid: this.data.rid++, guid: guid(),
      };
      this.data.users.push(u);
      this.log({ id: 4720, target: sam });
      if (enabled) this.log({ id: 4722, target: sam });
      this.changed();
      return u;
    },
    createGroup(p) {
      const name = (p.name || '').trim();
      this.checkName(name, 'group');
      const sam = (p.sam || name.slice(0, 63)).trim();
      const container = p.container || DN_USERS;
      this.needContainer(container);
      this.checkSam(sam, false);
      this.checkCnFree(name, container);
      const g = {
        id: 'g' + this.data.serial++, kind: 'group', name, sam, container, scope: p.scope || 'Global', category: p.category || 'Security',
        description: p.description || '', members: [], created: nowIso(), modified: nowIso(), rid: this.data.rid++, guid: guid(),
      };
      if (!['Global', 'DomainLocal', 'Universal'].includes(g.scope))
        throw new DirError("The value '" + g.scope + "' is not valid for GroupScope. Use DomainLocal, Global or Universal.", 'Invalid');
      if (!['Security', 'Distribution'].includes(g.category))
        throw new DirError("The value '" + g.category + "' is not valid for GroupCategory. Use Security or Distribution.", 'Invalid');
      this.data.groups.push(g);
      if (g.category === 'Security') this.log({ id: g.scope === 'Global' ? 4727 : g.scope === 'DomainLocal' ? 4731 : 4754, target: name });
      this.changed();
      return g;
    },
    createOU(p) {
      const name = (p.name || '').trim();
      this.checkName(name, 'organizational unit');
      const parent = p.parent || D.dn;
      const pc = this.needContainer(parent);
      if (pc.kind === 'container') throw new DirError('A naming violation has occurred.', 'Naming');
      const dn = 'OU=' + name + ',' + pc.dn;
      if (this.data.ous.some((o) => lc(o.dn) === lc(dn)))
        throw new DirError('An attempt was made to add an object to the directory with a name that is already in use', 'AlreadyExists');
      const ou = {
        id: 'o' + this.data.serial++, kind: 'ou', name, dn, description: p.description || '', protected: p.protected !== false,
        builtin: false, created: nowIso(), guid: guid(),
      };
      this.data.ous.push(ou);
      this.log({ id: 5137, target: dn, cls: 'organizationalUnit' });
      this.changed();
      return ou;
    },
    /* creates only the directory account (like pre-staging a computer); a machine links to it when it joins */
    createComputer(p) {
      const name = (p.name || '').trim().toUpperCase();
      this.checkName(name, 'computer');
      if (name.length > 15 || /[^A-Z0-9\-_]/.test(name))
        throw new DirError('The computer name must be 15 characters or fewer and use only letters, digits and hyphens.', 'Invalid');
      const container = p.container || DN_COMP;
      this.needContainer(container);
      this.checkSam(name + '$', true);
      this.checkCnFree(name, container);
      const c = {
        id: 'c' + this.data.serial++, kind: 'computer', name, sam: name + '$', container, description: p.description || '',
        enabled: p.enabled !== false, created: nowIso(), lastLogon: null, rid: this.data.rid++, guid: guid(),
      };
      this.data.computers.push(c);
      this.log({ id: 4741, target: name + '$' });
      this.changed();
      return c;
    },

    /* ---------- modify ---------- */
    update(o, ch) {
      if ((o.kind === 'user' || o.kind === 'group') && ch.sam && lc(ch.sam) !== lc(o.sam)) this.checkSam(ch.sam, false);
      if (ch.scope && !['Global', 'DomainLocal', 'Universal'].includes(ch.scope))
        throw new DirError("The value '" + ch.scope + "' is not valid for GroupScope.", 'Invalid');
      if (ch.category && !['Security', 'Distribution'].includes(ch.category))
        throw new DirError("The value '" + ch.category + "' is not valid for GroupCategory.", 'Invalid');
      if (o.kind === 'user' && ch.enabled === true && !o.enabled && !o.password)
        throw new DirError('The password does not meet the length, complexity, or history requirement of the domain.', 'Password');
      if (o.builtin && 'enabled' in ch && o.sam === 'Administrator' && ch.enabled === false) throw new DirError('Access is denied', 'Access');
      if (ch.accountExpires !== undefined && ch.accountExpires !== null && isNaN(new Date(ch.accountExpires).getTime()))
        throw new DirError('The account expiration date is not a valid date.', 'Invalid');
      const before = {};
      Object.keys(ch).forEach((k) => (before[k] = o[k]));
      Object.assign(o, ch);
      if (ch.locked === false && before.locked) {
        o.badPwdCount = 0;
        o.lockoutTime = null;
      }
      if (ch.locked === true && !before.locked) o.lockoutTime = nowIso();
      o.modified = nowIso();
      const name = o.sam || o.name;
      if (o.kind === 'user' || o.kind === 'computer') {
        if ('enabled' in ch && !!before.enabled !== !!ch.enabled) this.log({ id: ch.enabled ? 4722 : 4725, target: name });
        if (before.locked && ch.locked === false) this.log({ id: 4767, target: name });
        const other = Object.keys(ch).filter((k) => !['enabled', 'locked'].includes(k) && String(before[k]) !== String(ch[k]));
        if (other.length) this.log({ id: o.kind === 'user' ? 4738 : 4742, target: name });
      }
      this.changed();
      return o;
    },
    rename(o, newName) {
      if (o.kind === 'ou') throw new DirError('Renaming organizational units is not supported in this simulator.', 'Unsupported');
      this.checkName(newName, 'object');
      this.checkCnFree(newName, o.container, o);
      o.name = newName;
      o.modified = nowIso();
      this.changed();
    },
    move(o, targetDn) {
      const t = this.needContainer(targetDn);
      if (o.kind === 'ou') {
        if (o.builtin || o.protected) throw new DirError('Access is denied', 'Access');
        if (t.kind === 'container') throw new DirError('A naming violation has occurred.', 'Naming');
        if (lc(t.dn) === lc(o.dn) || lc(t.dn).endsWith(',' + lc(o.dn)))
          throw new DirError('The operation cannot move an object into itself or its own child.', 'Invalid');
        const newDn = 'OU=' + o.name + ',' + t.dn;
        if (this.data.ous.some((x) => lc(x.dn) === lc(newDn)))
          throw new DirError('An attempt was made to add an object to the directory with a name that is already in use', 'AlreadyExists');
        const oldDn = o.dn;
        const re = (dn) => (lc(dn) === lc(oldDn) ? newDn : lc(dn).endsWith(',' + lc(oldDn)) ? dn.slice(0, dn.length - oldDn.length) + newDn : dn);
        this.data.ous.forEach((x) => (x.dn = re(x.dn)));
        [].concat(this.data.users, this.data.groups, this.data.computers).forEach((x) => (x.container = re(x.container)));
        this.log({ id: 5139, target: newDn, cls: 'organizationalUnit' });
        this.changed();
        return;
      }
      if (o.builtin && o.isDC) throw new DirError('Access is denied', 'Access');
      if (lc(o.container) === lc(t.dn)) return;
      this.checkCnFree(o.name, t.dn, o);
      o.container = t.dn;
      o.modified = nowIso();
      this.log({ id: 5139, target: this.dnOf(o), cls: o.kind });
      this.changed();
    },
    remove(o, opts) {
      opts = opts || {};
      if (o.builtin) throw new DirError('Access is denied', 'Access');
      const bin = (x, parentDn) => {
        this.logDelete(x);
        if (this.data.features.recycleBin)
          this.data.deleted.push({
            id: 'd' + this.data.serial++, kind: x.kind, name: x.name, guid: x.guid, deletedAt: nowIso(), lastParent: parentDn,
            snapshot: JSON.parse(JSON.stringify(x)), memberOf: x.kind === 'ou' ? [] : this.explicitGroupsOf(x).map((g) => g.id),
          });
      };
      if (o.kind === 'ou') {
        const subtree = this.data.ous.filter((x) => lc(x.dn).endsWith(',' + lc(o.dn)));
        const kids = [].concat(this.data.users, this.data.groups, this.data.computers).filter((x) => lc(x.container) === lc(o.dn) || lc(x.container).endsWith(',' + lc(o.dn)));
        if (o.protected) throw new DirError('Access is denied', 'Access');
        if ((subtree.length || kids.length) && !opts.recursive) throw new DirError('The directory service can perform the requested operation only on a leaf object', 'NotLeaf');
        if (subtree.some((x) => x.protected)) throw new DirError('Access is denied', 'Access');
        kids.forEach((k) => bin(k, k.container));
        subtree.forEach((s) => bin(s, this.parentDn(s)));
        bin(o, this.parentDn(o));
        const ids = new Set(kids.map((k) => k.id));
        this.data.users = this.data.users.filter((x) => !ids.has(x.id));
        this.data.groups = this.data.groups.filter((x) => !ids.has(x.id));
        this.data.computers = this.data.computers.filter((x) => !ids.has(x.id));
        this.data.groups.forEach((g) => (g.members = g.members.filter((m) => !ids.has(m))));
        const oids = new Set(subtree.map((x) => x.id).concat(o.id));
        this.data.ous = this.data.ous.filter((x) => !oids.has(x.id));
        this.changed();
        return;
      }
      bin(o, o.container);
      const list = this.pool(o.kind);
      list.splice(list.indexOf(o), 1);
      this.data.groups.forEach((g) => (g.members = g.members.filter((m) => m !== o.id)));
      this.changed();
    },
    logDelete(x) {
      if (x.kind === 'user') this.log({ id: 4726, target: x.sam });
      else if (x.kind === 'group') this.log({ id: 4730, target: x.name });
      else if (x.kind === 'computer') this.log({ id: 4743, target: x.sam });
      else this.log({ id: 5141, target: x.dn, cls: 'organizationalUnit' });
    },

    /* ---------- recycle bin ---------- */
    enableRecycleBin() {
      this.data.features.recycleBin = true;
      this.changed();
    },
    deletedList() {
      return this.data.deleted.slice().sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
    },
    deletedDn(e) {
      return 'CN=' + e.name + '\\0ADEL:' + e.guid + ',CN=Deleted Objects,' + D.dn;
    },
    restore(entry, targetDn) {
      if (!this.data.deleted.includes(entry)) throw new DirError('Cannot find the deleted object.', 'NotFound');
      const parent = targetDn || entry.lastParent;
      const pc = this.getContainer(parent);
      if (!pc) throw new DirError("The operation could not be performed because the object's parent is either uninstantiated or deleted.", 'ParentDeleted');
      const s = JSON.parse(JSON.stringify(entry.snapshot));
      if (s.kind === 'ou') {
        if (pc.kind === 'container') throw new DirError('A naming violation has occurred.', 'Naming');
        const dn = 'OU=' + s.name + ',' + pc.dn;
        if (this.data.ous.some((o) => lc(o.dn) === lc(dn))) throw new DirError('An attempt was made to add an object to the directory with a name that is already in use', 'AlreadyExists');
        s.dn = dn;
        this.data.ous.push(s);
      } else {
        this.checkSam(s.sam, s.kind === 'computer');
        this.checkCnFree(s.name, pc.dn);
        s.container = pc.dn;
        if (s.kind === 'group') s.members = s.members.filter((id) => this.byId(id));
        this.pool(s.kind).push(s);
        entry.memberOf.forEach((gid) => {
          const g = this.data.groups.find((x) => x.id === gid);
          if (g && !g.members.includes(s.id)) g.members.push(s.id);
        });
      }
      this.data.deleted.splice(this.data.deleted.indexOf(entry), 1);
      this.log({ id: 5138, target: this.dnOf(s), cls: CLASSES[s.kind] });
      this.changed();
      return s;
    },

    /* ---------- views (what PowerShell shows) ---------- */
    props(o) {
      const nz = (v) => (v === '' || v === undefined ? null : v);
      const dt = (v) => (v ? new Date(v) : null);
      const memberOf = this.explicitGroupsOf(o).map((g) => this.dnOf(g)).sort();
      const common = {
        CanonicalName: this.canonical(o), Created: dt(o.created), DistinguishedName: this.dnOf(o), Name: o.name,
        ObjectClass: CLASSES[o.kind], ObjectGUID: o.guid,
      };
      if (o.kind === 'user') {
        this.refreshLock(o);
        return Object.assign(common, {
          AccountExpirationDate: dt(o.accountExpires), BadLogonCount: o.badPwdCount || 0, ChangePasswordAtLogon: !!o.mustChange,
          Department: nz(o.department), Description: nz(o.description), DisplayName: nz(o.display), EmailAddress: nz(o.email),
          Enabled: o.enabled, GivenName: nz(o.given), LastBadPasswordAttempt: dt(o.badPwdTime), LastLogonDate: dt(o.lastLogon),
          LockedOut: !!o.locked, MemberOf: memberOf, Modified: dt(o.modified), Office: nz(o.office), PasswordExpired: this.passwordExpired(o),
          PasswordLastSet: dt(o.pwdLastSet), PasswordNeverExpires: !!o.neverExpires, SamAccountName: o.sam, SID: this.sidOf(o),
          Surname: nz(o.surname), Title: nz(o.title), UserPrincipalName: o.upn,
        });
      }
      if (o.kind === 'group')
        return Object.assign(common, {
          Description: nz(o.description), GroupCategory: o.category, GroupScope: o.scope,
          Members: o.members.map((id) => this.byId(id)).filter(Boolean).map((m) => this.dnOf(m)).sort(),
          MemberOf: memberOf, Modified: dt(o.modified), SamAccountName: o.sam, SID: this.sidOf(o),
        });
      if (o.kind === 'computer') {
        const m = this.machineOf(o);
        return Object.assign(common, {
          Description: nz(o.description), DNSHostName: o.name.toLowerCase() + '.' + D.name, Enabled: o.enabled,
          IPv4Address: m ? m.ip : null, LastLogonDate: dt(o.lastLogon), MemberOf: memberOf, OperatingSystem: m ? m.os : null,
          SamAccountName: o.sam, SID: this.sidOf(o), UserPrincipalName: null,
        });
      }
      return Object.assign(common, { Description: nz(o.description), ProtectedFromAccidentalDeletion: !!o.protected });
    },
    view(o, extra, names) {
      const props = this.props(o);
      const keys = Object.keys(props);
      let show = (names || DEFAULTS[o.kind]).slice();
      const ex = extra == null ? [] : Array.isArray(extra) ? extra : [extra];
      if (ex.includes('*')) show = keys.slice();
      else
        ex.forEach((x) => {
          const k = keys.find((p) => lc(p) === lc(x));
          if (!k) throw new DirError('One or more properties are invalid.\nParameter name: Properties', 'InvalidProp');
          if (!show.includes(k)) show.push(k);
        });
      show.sort((a, b) => (lc(a) < lc(b) ? -1 : 1));
      const v = {};
      show.forEach((n) => (v[n] = props[n]));
      Object.defineProperty(v, '__obj', { value: o });
      Object.defineProperty(v, '__type', { value: TYPES[o.kind] });
      return v;
    },
    search(kind, opts) {
      opts = opts || {};
      let list = this.pool(kind).slice();
      if (opts.base) {
        const b = this.getContainer(opts.base);
        if (!b) throw new DirError('Directory object not found', 'NotFound');
        const bl = lc(b.dn);
        list = list.filter((o) => {
          const dn = lc(this.dnOf(o));
          if (opts.scope === 'Base') return dn === bl;
          if (opts.scope === 'OneLevel') return lc(this.parentDn(o)) === bl;
          return dn !== bl && dn.endsWith(',' + bl);
        });
      }
      if (opts.filter) list = list.filter((o) => opts.filter(this.props(o)));
      return list;
    },

    /* ---------- bulk helper used by Lab Builder ---------- */
    generateUsers(count, ouDn, password) {
      const first = ['Aimee', 'Bosco', 'Carine', 'Didier', 'Estelle', 'Felix', 'Gaelle', 'Herve', 'Ines', 'Jovin', 'Kevine', 'Landry', 'Mireille', 'Nestor', 'Odette', 'Prosper', 'Queen', 'Roger', 'Solange', 'Thierry'];
      const last = ['Barakamfitiye', 'Cishahayo', 'Dusabe', 'Habonimana', 'Irambona', 'Kanyange', 'Manirambona', 'Nduwimana', 'Niyibigira', 'Nsabimana', 'Rukundo', 'Sindayigaya', 'Uwase', 'Vyizigiro'];
      const pw = password || 'Welcome@2026';
      const made = [];
      let i = 0;
      while (made.length < count && i < first.length * last.length) {
        const g = first[i % first.length];
        const s = last[Math.floor(i / first.length) % last.length];
        i++;
        const sam = (g[0] + s).toLowerCase().slice(0, 20);
        if (this.data.users.some((u) => lc(u.sam) === sam)) continue;
        made.push(this.createUser({ given: g, surname: s, sam, container: ouDn, password: pw, enabled: true }));
      }
      return made;
    },

    /* ---------- seed ---------- */
    seed() {
      const now = Date.now();
      const ago = (days) => new Date(now - days * DAY).toISOString();
      this.data = {
        schema: SCHEMA, serial: 1, rid: 1105, users: [], groups: [], computers: [], ous: [], machines: [], deleted: [], events: [], eventSeq: 1,
        policy: Object.assign({}, DEFAULT_POLICY), features: { recycleBin: false }, fs: {},
      };
      this._quiet = true;
      const mkOU = (name, builtin) => {
        const ou = {
          id: 'o' + this.data.serial++, kind: 'ou', name, dn: 'OU=' + name + ',' + D.dn,
          description: builtin ? 'Default container for domain controllers' : '', protected: !!builtin, builtin: !!builtin,
          created: ago(330), guid: guid(),
        };
        this.data.ous.push(ou);
        return ou;
      };
      mkOU('Domain Controllers', true);
      ['Management', 'IT', 'Finance', 'HR', 'Sales', 'Workstations'].forEach((n) => (mkOU(n, false).protected = true));

      const pw = 'Welcome@2026';
      const mkUser = (given, surname, sam, container, extra) => {
        const name = (given + ' ' + surname).trim();
        const u = Object.assign({
          id: 'u' + this.data.serial++, kind: 'user', name, sam, given, surname, display: name, container, upn: sam + '@' + D.name,
          enabled: true, locked: false, password: pw, pwdLastSet: ago(12), mustChange: false, neverExpires: false, department: '',
          title: '', description: '', email: sam + '@' + D.name, office: '', accountExpires: null, badPwdCount: 0, badPwdTime: null,
          lockoutTime: null, pwdHistory: [pw], created: ago(300), modified: ago(300), lastLogon: null, rid: this.data.rid++, guid: guid(),
        }, extra || {});
        this.data.users.push(u);
        return u;
      };
      const admin = mkUser('', 'Administrator', 'Administrator', DN_USERS, {
        name: 'Administrator', display: 'Administrator', rid: 500, password: 'P@ssw0rd!2026', neverExpires: true,
        description: 'Built-in account for administering the computer/domain', builtin: true, email: '',
      });
      this.data.rid--;
      mkUser('', 'Guest', 'Guest', DN_USERS, { name: 'Guest', display: 'Guest', rid: 501, enabled: false, password: null, pwdLastSet: null, pwdHistory: [], builtin: true, description: 'Built-in account for guest access to the computer/domain', email: '' });
      this.data.rid--;
      mkUser('', 'krbtgt', 'krbtgt', DN_USERS, { name: 'krbtgt', display: 'krbtgt', rid: 502, enabled: false, password: null, pwdLastSet: null, pwdHistory: [], builtin: true, description: 'Key Distribution Center Service Account', email: '' });
      this.data.rid--;

      const staff = [
        ['Marie Rose', 'Ndayisaba', 'Management', 'Director General'], ['Leonce', 'Bukuru', 'Management', 'Deputy Director'],
        ['Patrick', 'Hakizimana', 'IT', 'Systems Administrator'], ['Aline', 'Niyonkuru', 'IT', 'Network Technician'],
        ['Divine', 'Irakoze', 'IT', 'Help Desk Agent'], ['Eric', 'Nkurunziza', 'IT', 'Software Developer'], ['Samuel', 'Niyongabo', 'IT', 'Help Desk Agent'],
        ['Claude', 'Ndikumana', 'Finance', 'Finance Manager'], ['Josiane', 'Uwimana', 'Finance', 'Accountant'], ['Grace', 'Niyonzima', 'Finance', 'Cashier'],
        ['Emmanuel', 'Bigirimana', 'Finance', 'Internal Auditor'], ['Sandrine', 'Nahimana', 'HR', 'HR Manager'], ['Olivier', 'Manirakiza', 'HR', 'HR Officer'],
        ['Chantal', 'Havyarimana', 'HR', 'Recruiter'], ['Jeanne', 'Ndihokubwayo', 'HR', 'Payroll Clerk'], ['Pascal', 'Ndayizeye', 'Sales', 'Sales Manager'],
        ['Berthe', 'Iradukunda', 'Sales', 'Sales Representative'], ['Fabrice', 'Nsengiyumva', 'Sales', 'Sales Representative'],
        ['Yvette', 'Kamikazi', 'Sales', 'Account Executive'], ['Denis', 'Muhimpundu', 'Sales', 'Sales Representative'],
      ];
      const byDept = {};
      staff.forEach(([g, s, dept, title], i) => {
        const sam = (g[0] + s).toLowerCase();
        const u = mkUser(g, s, sam, 'OU=' + dept + ',' + D.dn, { department: dept, title, pwdLastSet: ago(4 + ((i * 7) % 26)), lastLogon: ago(i % 3) });
        (byDept[dept] = byDept[dept] || []).push(u);
      });
      const U = (sam) => this.data.users.find((u) => u.sam === sam);
      U('ykamikazi').locked = true;
      U('ykamikazi').lockoutTime = null; /* stays locked until an administrator unlocks it */
      U('dmuhimpundu').enabled = false;
      U('gniyonzima').pwdLastSet = ago(61);
      U('jndihokubwayo').accountExpires = ago(2);

      const mkGroup = (name, scope, desc, key, extra) => {
        const g = Object.assign({
          id: 'g' + this.data.serial++, kind: 'group', name, sam: name, container: DN_USERS, scope, category: 'Security',
          description: desc || '', members: [], created: ago(330), modified: ago(330), rid: this.data.rid++, guid: guid(),
        }, extra || {});
        if (key) g.builtinKey = key;
        this.data.groups.push(g);
        return g;
      };
      const domAdmins = mkGroup('Domain Admins', 'Global', 'Designated administrators of the domain', 'domadmins', { rid: 512, builtin: true });
      this.data.rid--;
      mkGroup('Domain Users', 'Global', 'All domain users', 'domusers', { rid: 513, builtin: true });
      this.data.rid--;
      mkGroup('Domain Computers', 'Global', 'All workstations and servers joined to the domain', 'domcomputers', { rid: 515, builtin: true });
      this.data.rid--;
      domAdmins.members.push(admin.id, U('phakizimana').id);
      const gIT = mkGroup('IT-Staff', 'Global', 'Information technology team');
      const gFin = mkGroup('Finance-Team', 'Global', 'Finance department');
      const gHR = mkGroup('HR-Team', 'Global', 'Human resources department');
      const gSales = mkGroup('Sales-Team', 'Global', 'Sales department');
      const gMgmt = mkGroup('Management', 'Global', 'Directors and managers');
      const vpn = mkGroup('VPN-Users', 'Global', 'Users allowed to connect remotely');
      const fsFin = mkGroup('FS-Finance-RW', 'DomainLocal', 'Read/write access to the Finance share');
      const fsPub = mkGroup('FS-Public-RO', 'DomainLocal', 'Read-only access to the Public share');
      const map = { IT: gIT, Finance: gFin, HR: gHR, Sales: gSales, Management: gMgmt };
      Object.keys(byDept).forEach((d) => byDept[d].forEach((u) => map[d].members.push(u.id)));
      fsFin.members.push(gFin.id);
      fsPub.members.push(gIT.id, gHR.id, gSales.id, gFin.id);
      ['mndayisaba', 'pndayizeye', 'phakizimana'].forEach((s) => vpn.members.push(U(s).id));

      /* machines: one DC + 35 workstations, each with its AD account */
      const mkAd = (name, container, extra) => {
        const c = Object.assign({
          id: 'c' + this.data.serial++, kind: 'computer', name, sam: name + '$', container, description: '', enabled: true,
          created: ago(300), lastLogon: null, rid: this.data.rid++, guid: guid(),
        }, extra || {});
        this.data.computers.push(c);
        return c;
      };
      const dcAd = mkAd(D.dcName, DN_DC, { description: 'Primary domain controller', builtin: true, isDC: true, rid: 1000 });
      this.data.rid--;
      this.data.machines.push({
        id: 'm' + this.data.serial++, name: D.dcName, os: 'Windows Server 2022 Standard', ip: D.dcIp, mac: '00-15-5D-0A-00-0A',
        online: true, isDC: true, loggedOn: 'Administrator', joined: true, adId: dcAd.id, created: ago(330),
      });
      const offline = [12, 27, 33];
      const place = (n) => (n <= 5 ? 'Management office' : n <= 15 ? 'Finance office' : n <= 20 ? 'HR office' : n <= 30 ? 'Sales floor' : 'IT room');
      for (let n = 1; n <= 35; n++) {
        const name = 'PC-' + String(n).padStart(3, '0');
        const ad = mkAd(name, DN_COMP, { description: 'Desktop - ' + place(n) });
        const owner = staff[n - 1] ? (staff[n - 1][0][0] + staff[n - 1][1]).toLowerCase() : null;
        this.data.machines.push({
          id: 'm' + this.data.serial++, name, os: n <= 25 ? 'Windows 11 Pro' : 'Windows 10 Pro', ip: '192.168.10.' + (100 + n),
          mac: '00-15-5D-0A-01-' + hex2(n), online: !offline.includes(n), isDC: false,
          loggedOn: offline.includes(n) || owner === 'ykamikazi' ? null : owner, joined: true, adId: ad.id, created: ago(290),
        });
      }
      this._quiet = false;

      /* ---- history for the Event Viewer exercises ---- */
      const ev = (computer, daysAgo, o) => this.logOn(computer, Object.assign({ time: ago(daysAgo), subject: 'Administrator' }, o));
      const dc = D.dcName;
      staff.forEach(([g, s], i) => {
        const sam = (g[0] + s).toLowerCase();
        if (sam === 'ykamikazi') return;
        const pc = 'PC-' + String(i + 1).padStart(3, '0');
        const d = 0.05 + (i % 7) * 0.11;
        ev(pc, d, { id: 4624, target: sam, caller: pc, type: 2 });
        ev(dc, d, { id: 4768, target: sam, caller: pc });
      });
      ev(dc, 6, { id: 4720, target: 'dmuhimpundu' });
      ev(dc, 6, { id: 4722, target: 'dmuhimpundu' });
      ev(dc, 3, { id: 4725, target: 'dmuhimpundu' });
      ev(dc, 4, { id: 4724, target: 'cndikumana' });
      ev(dc, 5, { id: 4728, target: 'ebigirimana', group: 'Finance-Team' });
      ev(dc, 2, { id: 4738, target: 'jndihokubwayo' });
      ev(dc, 1.5, { id: 4723, target: 'gniyonzima', subject: 'gniyonzima' });
      for (let k = 0; k < 5; k++) {
        const t = 0.09 - k * 0.002;
        ev('PC-021', t, { id: 4625, level: 'Audit Failure', target: 'ykamikazi', caller: 'PC-021', type: 2, status: { reason: 'Unknown user name or bad password.', code: '0xC000006D', sub: '0xC000006A' } });
        ev(dc, t, { id: 4776, level: 'Audit Failure', target: 'ykamikazi', caller: 'PC-021', status: { code: '0xC000006A' } });
      }
      ev(dc, 0.0815, { id: 4740, target: 'ykamikazi', caller: 'PC-021' });
      this.data.events.sort((a, b) => (a.time < b.time ? -1 : 1));
      this.data.events.forEach((e, i) => (e.n = i + 1));
      this.data.eventSeq = this.data.events.length + 1;
    },
  };

  /* date formatting shared by GUI and terminal */
  Lab.fmtDate = function (d, withTime) {
    if (!d) return '';
    const dt = d instanceof Date ? d : new Date(d);
    let h = dt.getHours();
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const p2 = (n) => String(n).padStart(2, '0');
    const date = dt.getMonth() + 1 + '/' + dt.getDate() + '/' + dt.getFullYear();
    return withTime === false ? date : date + ' ' + h + ':' + p2(dt.getMinutes()) + ':' + p2(dt.getSeconds()) + ' ' + ap;
  };
  Lab.dir = dir;
})(typeof globalThis !== 'undefined' ? globalThis : window);
