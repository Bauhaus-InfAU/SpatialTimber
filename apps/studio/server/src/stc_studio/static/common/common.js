/* Shared helpers of the Composer explorers (plain JS, no library). Exposes window.STC.
   STC.get(path, params) / STC.post(path, body): JSON API calls; reject with Error(message) on a non-2xx answer.
   STC.el(tag, attrs, ...children): tiny DOM builder (attrs: class, style, dataset, on<event>, any attribute).
   STC.header(node, {module, kicker, links:[{href,label,active}]}): the SpatialTimber lockup (kit.css header).
   STC.toast(msg, isError), STC.fmt(value, digits), STC.debounce(fn, ms), STC.qs / STC.setQs (URL state). */
(function () {
  'use strict';
  const MARK = '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    slab(49, '#FBFAF6', '#D9D4C8', '#ECE8DD') + slab(35, '#FBFAF6', '#D9D4C8', '#ECE8DD') +
    '<g class="st-topplate">' + slab(21, '#D97757', '#B85A3C', '#CC6A49') + '</g></svg>';
  function slab(y, top, left, right) {
    // the stacked-slab logomark of spatialtimber-assets.mjs (logo-accent.svg), one slab at height y
    const a = y, b = y + 12, c = y + 24, d = y + 30, e = y + 18;
    return `<polygon points="50,${a} 75,${b} 50,${c} 25,${b}" fill="${top}"/>` +
      `<polygon points="25,${b} 50,${c} 50,${d} 25,${e}" fill="${left}"/>` +
      `<polygon points="50,${c} 75,${b} 75,${e} 50,${d}" fill="${right}"/>` +
      `<path d="M 25 ${b} L 50 ${c} M 75 ${b} L 50 ${c} M 50 ${c} L 50 ${d}" fill="none" stroke="#141413" stroke-width="1" stroke-linecap="round"/>` +
      `<path d="M 50 ${a} L 75 ${b} L 75 ${e} L 50 ${d} L 25 ${e} L 25 ${b} Z" fill="none" stroke="#141413" stroke-width="3.8" stroke-linejoin="round"/>`;
  }
  // module glyph: flat 2-D plan, ink stroke 1.7, one clay element (README iconography rule)
  const GLYPH = '<svg viewBox="0 0 24 24" fill="none" stroke="#141413" stroke-width="1.7" stroke-linejoin="miter" stroke-linecap="square" aria-hidden="true">' +
    '<path d="M4 5H20V19H4Z"/><path d="M12 5V12H20"/><path d="M4 13H9"/><rect x="13.5" y="14" width="4" height="3" fill="#D97757" stroke="none"/></svg>';

  async function req(method, path, params, body) {
    let url = path;
    if (params) {
      const sp = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null || v === '') continue;
        if (Array.isArray(v)) v.forEach(x => sp.append(k, x)); else sp.append(k, v);
      }
      const s = sp.toString();
      if (s) url += (url.includes('?') ? '&' : '?') + s;
    }
    const opt = { method, headers: {} };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(url, opt);
    const ct = r.headers.get('Content-Type') || '';
    const data = ct.includes('json') ? await r.json() : await r.blob();
    if (!r.ok) { const e = new Error((data && data.error) || r.statusText); e.status = r.status; e.data = data; throw e; }
    return data;
  }

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c === undefined || c === null || c === false) continue;
      n.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return n;
  }

  function header(node, opt) {
    opt = opt || {};
    node.className = 'st-header';
    node.innerHTML = '';
    const lock = el('a', { class: 'st-lockup', href: '/' },
      el('span', { class: 'st-logo' }, el('span', { class: 'st-mark', html: MARK }),
        el('span', { class: 'st-wm' }, el('span', { class: 's-spatial' }, 'Spatial'), el('span', { class: 's-timber' }, 'Timber'))),
      el('span', { class: 'st-lockup-div' }),
      el('span', { class: 'st-mod' }, el('span', { class: 'st-glyph-tile', html: GLYPH }),
        el('span', { class: 'st-mod-text' }, el('span', { class: 'st-mod-kicker' }, opt.kicker || 'Building Composer'),
          el('span', { class: 'st-mod-name' }, opt.module || 'Explorer'))));
    const right = el('div', { class: 'st-header-right' });
    (opt.links || []).forEach(l => right.appendChild(el('a', { class: 'st-link-pill' + (l.active ? ' active' : ''), href: l.href }, l.label)));
    if (opt.right) right.appendChild(opt.right);
    node.append(lock, right);
    return node;
  }

  let toastNode, toastTimer;
  function toast(msg, isError) {
    if (!toastNode) { toastNode = el('div', { class: 'st-toast', role: 'status' }); document.body.appendChild(toastNode); }
    toastNode.textContent = msg;
    toastNode.classList.toggle('err', !!isError);
    toastNode.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNode.classList.remove('on'), isError ? 6000 : 2600);
  }

  function fmt(v, digits) {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'number') {
      if (!isFinite(v)) return String(v);
      const d = digits === undefined ? (Number.isInteger(v) ? 0 : 2) : digits;
      return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/-/g, '−');
    }
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    return String(v);
  }

  function debounce(fn, ms) { let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); }; }

  function qs() { return Object.fromEntries(new URLSearchParams(location.search)); }
  function setQs(obj) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') sp.set(k, v);
    const s = sp.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }

  window.STC = {
    get: (p, params) => req('GET', p, params), post: (p, body, params) => req('POST', p, params, body || {}),
    el, header, toast, fmt, debounce, qs, setQs, MARK, GLYPH,
  };
})();
