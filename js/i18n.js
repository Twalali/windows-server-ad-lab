/* Minimal i18n layer. Add a new language by creating lang/xx.js that calls
   Lab.i18n.register('xx', {...}) and loading it in index.html. */
(function (G) {
  'use strict';
  const Lab = (G.Lab = G.Lab || {});
  Lab.i18n = {
    lang: 'en',
    dict: {},
    register(lang, entries) {
      this.dict[lang] = Object.assign(this.dict[lang] || {}, entries);
    },
    setLang(lang) {
      if (this.dict[lang]) this.lang = lang;
    },
    t(key, vars) {
      const cur = this.dict[this.lang] || {};
      const base = this.dict.en || {};
      let s = key in cur ? cur[key] : key in base ? base[key] : key;
      if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
      return s;
    },
  };
  Lab.t = (k, v) => Lab.i18n.t(k, v);
})(typeof globalThis !== 'undefined' ? globalThis : window);
