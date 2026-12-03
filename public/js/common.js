// Small helpers shared by the applicant widget and the officer dashboard.
window.M5 = (() => {
  // Build DOM safely (text is always set via textContent, never innerHTML).
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k in node && typeof v !== 'string') node[k] = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  const SERVER_HINT = location.protocol === 'file:'
    ? 'This page was opened as a file. Start the server (npm start) and open http://localhost:3000 instead.'
    : 'Cannot reach the server. Check that it is running (npm start), then try again.';

  async function api(path, { method = 'GET', body, headers = {} } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (_) {
      const err = new Error(SERVER_HINT); // network failure ("Failed to fetch")
      err.status = 0;
      throw err;
    }
    let data = {};
    try { data = await res.json(); } catch (_) { /* empty body */ }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // 'YYYY-MM-DD HH:MM:SS' (Malaysia time) -> "27 Nov 2026, 2:05 pm"
  function fmtDate(s, withTime = true) {
    if (!s) return '-';
    const d = new Date(String(s).replace(' ', 'T') + '+08:00');
    if (isNaN(d)) return s;
    const opts = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' };
    if (withTime) Object.assign(opts, { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleString('en-MY', opts);
  }

  function fmtTime(s) {
    const d = new Date(String(s).replace(' ', 'T') + '+08:00');
    if (isNaN(d)) return '';
    return d.toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' });
  }

  const cssKey = (s) => String(s || '').replace(/\s+/g, '-');
  const badge = (prefix, value) => el('span', { class: `status-badge ${prefix}-${cssKey(value)}`, text: value });

  return { el, api, fmtDate, fmtTime, cssKey, badge, SERVER_HINT };
})();
