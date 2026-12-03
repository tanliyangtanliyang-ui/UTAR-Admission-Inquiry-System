// Admissions officer dashboard.
(() => {
  const { el, api, fmtDate, fmtTime, badge } = window.M5;
  const $ = (s) => document.querySelector(s);
  const AUTH_KEY = 'm5.officerAuth';

  const state = {
    auth: null, // { officer, token }
    socket: null,
    queue: [],
    current: null, // selected request row
    seen: new Set(),
    unread: new Set(),
    meta: { statuses: [], transitions: {} },
    modalApp: null,
  };
  const statusModal = new bootstrap.Modal('#statusModal');

  // ---------------- API with officer auth ----------------
  function oapi(path, opts = {}) {
    return api(path, {
      ...opts,
      headers: { 'x-officer-id': state.auth.officer.officer_id, 'x-officer-token': state.auth.token },
    }).catch((e) => {
      if (e.status === 401) logout();
      throw e;
    });
  }

  // ---------------- login ----------------
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#loginError').textContent = '';
    try {
      const r = await api('/api/officer/login', {
        method: 'POST', body: { email: $('#loginEmail').value, passcode: $('#loginPass').value },
      });
      state.auth = r;
      sessionStorage.setItem(AUTH_KEY, JSON.stringify(r));
      enterDashboard();
    } catch (ex) {
      $('#loginError').textContent = ex.message;
    }
  });

  function logout() {
    sessionStorage.removeItem(AUTH_KEY);
    if (state.socket) state.socket.disconnect();
    location.reload();
  }
  $('#logoutBtn').addEventListener('click', async () => {
    try { await oapi('/api/officer/availability', { method: 'POST', body: { status: 'Offline' } }); } catch (_) { /* ignore */ }
    logout();
  });

  async function enterDashboard() {
    const o = state.auth.officer;
    $('#loginView').hidden = true;
    $('#dashView').hidden = false;
    $('#officerBar').hidden = false;
    $('#officerName').textContent = `${o.full_name} · ${o.faculty_code || 'No faculty'}`;
    try {
      const me = await oapi('/api/officer/me');
      $('#availability').value = me.officer.availability_status;
    } catch (_) { return; }
    connectSocket();
    loadQueue();
  }

  $('#availability').addEventListener('change', async (e) => {
    try {
      await oapi('/api/officer/availability', { method: 'POST', body: { status: e.target.value } });
    } catch (ex) { alert(ex.message); }
  });

  // ---------------- socket ----------------
  function connectSocket() {
    state.socket = io({ transports: ['websocket', 'polling'] });
    state.socket.on('connect', () => {
      state.socket.emit('officer:join', { officer_id: state.auth.officer.officer_id, token: state.auth.token }, (res) => {
        if (res && res.error) return logout();
        if (state.current) watch(state.current, false);
        loadQueue();
      });
    });
    state.socket.on('disconnect', () => { $('#queueMeta').textContent = 'Disconnected. Reconnecting…'; });
    state.socket.on('queue:changed', debounce(loadQueue, 250));
    state.socket.on('request:assigned', ({ session_id: sid }) => flashTitle(`New request ${sid}`));
    state.socket.on('queue:activity', ({ session_id: sid, sender_type: who }) => {
      if (who === 'Applicant' && (!state.current || state.current.session_id !== sid)) {
        state.unread.add(sid);
        renderQueue();
      }
    });
    state.socket.on('chat:message', (m) => {
      if (state.current && m.request_id === state.current.request_id) renderMessage(m);
    });
    state.socket.on('session:state', (s) => {
      if (s && state.current && s.session_id === state.current.session_id) {
        Object.assign(state.current, { request_status: s.request_status, officer_id: s.officer_id, officer_name: s.officer_name });
        renderChatHeader();
      }
    });
    state.socket.on('presence', ({ online }) => {
      const tag = $('#applicantPresence');
      if (tag) tag.textContent = online ? 'Applicant online' : 'Applicant offline';
    });
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  function flashTitle(text) {
    const old = document.title;
    document.title = `● ${text}`;
    setTimeout(() => { document.title = old; }, 4000);
  }

  // ---------------- queue ----------------
  $('#showResolved').addEventListener('change', loadQueue);

  async function loadQueue() {
    if (!state.auth) return;
    try {
      const scope = $('#showResolved').checked ? 'all' : 'open';
      const r = await oapi(`/api/officer/queue?scope=${scope}`);
      state.queue = r.requests;
      const pending = r.requests.filter((q) => q.request_status === 'Pending').length;
      $('#pendingCount').hidden = !pending;
      $('#pendingCount').textContent = pending;
      $('#queueMeta').textContent = `${r.requests.length} request(s) · ${r.officers_online} officer(s) on the dashboard`;
      if (state.current) {
        const fresh = r.requests.find((q) => q.request_id === state.current.request_id);
        if (fresh) Object.assign(state.current, fresh);
        renderChatHeader();
      }
      renderQueue();
    } catch (ex) {
      $('#queueMeta').textContent = ex.message;
    }
  }

  function renderQueue() {
    const list = $('#queueList');
    if (!state.queue.length) {
      list.replaceChildren(el('div', { class: 'empty-state', text: 'No open support requests.' }));
      return;
    }
    const me = state.auth.officer.officer_id;
    list.replaceChildren(...state.queue.map((q) => {
      const mine = q.officer_id === me;
      return el('button', {
        type: 'button',
        class: `list-group-item list-group-item-action queue-item ${state.current && state.current.request_id === q.request_id ? 'active' : ''}`,
        onclick: () => watch(q, true),
      },
      el('div', { class: 'd-flex justify-content-between align-items-center gap-2' },
        el('strong', { text: q.applicant_name }),
        el('span', { class: 'd-flex align-items-center gap-2' },
          state.unread.has(q.session_id) ? el('span', { class: 'unread-dot', title: 'New message' }) : null,
          badge('rq', q.request_status))),
      el('div', { class: 'enq', text: q.enquiry_details }),
      el('div', { class: 'small text-muted mt-1',
        text: `${q.session_id} · ${q.reference_number} · ${q.faculty_code} · ${fmtDate(q.created_at)}` +
          (q.officer_name ? ` · ${mine ? 'You' : q.officer_name}` : '') }));
    }));
  }

  async function watch(q, resetLog) {
    state.current = { ...q };
    state.unread.delete(q.session_id);
    renderQueue();
    renderChatHeader();
    state.socket.emit('officer:watch', { session_id: q.session_id });
    if (resetLog) {
      state.seen.clear();
      $('#officerLog').replaceChildren();
    }
    try {
      const r = await oapi(`/api/officer/requests/${encodeURIComponent(q.request_id)}/messages`);
      r.messages.forEach(renderMessage);
    } catch (ex) {
      $('#officerLog').append(el('div', { class: 'text-danger small', text: ex.message }));
    }
  }

  function renderChatHeader() {
    const q = state.current;
    const header = $('#chatHeader');
    if (!q) return;
    const me = state.auth.officer.officer_id;
    const mine = q.officer_id === me;
    const canAccept = (q.request_status === 'Pending' || q.request_status === 'Assigned') && (!q.officer_id || mine);
    const canChat = mine && (q.request_status === 'Assigned' || q.request_status === 'In Progress');
    const canResolve = mine && q.request_status !== 'Resolved';

    header.replaceChildren(
      el('div', { class: 'd-flex flex-wrap justify-content-between align-items-start gap-2' },
        el('div', {},
          el('div', { class: 'fw-semibold' }, `${q.applicant_name} `, badge('rq', q.request_status)),
          el('div', { class: 'small text-muted', text: `${q.session_id} · ${q.reference_number} · ${q.programme_name}` }),
          el('div', { class: 'small' }, 'Application: ', badge('s', q.application_status),
            el('span', { class: 'text-muted ms-2', id: 'applicantPresence' }))),
        el('div', { class: 'd-flex gap-2' },
          canAccept ? el('button', { class: 'btn btn-sm btn-success', text: 'Accept', onclick: acceptCurrent }) : null,
          el('button', { class: 'btn btn-sm btn-outline-primary', text: 'Update application status',
            onclick: () => openStatusModal({ application_id: q.application_id, reference_number: q.reference_number,
              full_name: q.applicant_name, programme_name: q.programme_name, application_status: q.application_status }) }),
          canResolve ? el('button', { class: 'btn btn-sm btn-outline-secondary', text: 'Resolve', onclick: resolveCurrent }) : null)));

    $('#officerInput').disabled = !canChat;
    $('#officerSend').disabled = !canChat;
    $('#officerInput').placeholder = canChat ? 'Type a reply…'
      : q.request_status === 'Resolved' ? 'This request is resolved'
        : q.officer_id && !mine ? `Handled by ${q.officer_name}` : 'Accept the request to reply';
  }

  async function acceptCurrent() {
    try {
      await oapi(`/api/officer/requests/${encodeURIComponent(state.current.request_id)}/accept`, { method: 'POST' });
      state.current.officer_id = state.auth.officer.officer_id;
      state.current.officer_name = state.auth.officer.full_name;
      state.current.request_status = 'In Progress';
      renderChatHeader();
      $('#officerInput').focus();
    } catch (ex) { alert(ex.message); loadQueue(); }
  }

  async function resolveCurrent() {
    if (!confirm('Mark this request as resolved? The applicant\'s live chat will close.')) return;
    try {
      await oapi(`/api/officer/requests/${encodeURIComponent(state.current.request_id)}/resolve`, { method: 'POST' });
      state.current.request_status = 'Resolved';
      renderChatHeader();
    } catch (ex) { alert(ex.message); }
  }

  function renderMessage(m) {
    if (state.seen.has(m.message_id)) return;
    state.seen.add(m.message_id);
    const map = { Applicant: 'bot', Chatbot: 'bot', Officer: 'user', System: 'system' };
    const kind = map[m.sender_type];
    const bubble = el('div', { class: 'bubble', text: m.message_text });
    const node = el('div', { class: `msg msg-${kind}${m.sender_type === 'Chatbot' ? ' auto' : ''}` },
      kind === 'system' ? null : el('div', { class: 'msg-meta', text: `${m.sender_name} (${m.sender_type}) · ${fmtTime(m.sent_at)}` }),
      bubble);
    const log = $('#officerLog');
    log.append(node);
    log.scrollTop = log.scrollHeight;
  }

  $('#officerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#officerInput');
    const text = input.value.trim();
    if (!text || !state.current) return;
    input.value = '';
    state.socket.emit('chat:message', { session_id: state.current.session_id, text }, (res) => {
      if (res && res.error) {
        alert(res.error);
        input.value = text;
      }
    });
  });

  // ---------------- applications ----------------
  $('#appsTabBtn').addEventListener('shown.bs.tab', () => loadApplications());
  $('#appSearch').addEventListener('submit', (e) => { e.preventDefault(); loadApplications(); });

  async function loadApplications() {
    const qs = new URLSearchParams({ q: $('#appQuery').value.trim(), status: $('#appStatus').value });
    const rows = $('#appRows');
    try {
      const r = await oapi(`/api/officer/applications?${qs}`);
      state.meta = { statuses: r.statuses, transitions: r.transitions };
      const sel = $('#appStatus');
      if (sel.options.length === 1) r.statuses.forEach((s) => sel.append(el('option', { text: s })));
      if (!r.applications.length) {
        rows.replaceChildren(el('tr', {}, el('td', { colspan: 7, class: 'empty-state', text: 'No applications found.' })));
        return;
      }
      rows.replaceChildren(...r.applications.map((a) => el('tr', {},
        el('td', { class: 'text-nowrap mono-ref', text: a.reference_number }),
        el('td', {}, el('div', { text: a.full_name }), el('div', { class: 'small text-muted', text: a.email })),
        el('td', {}, el('div', { text: a.programme_name }), el('div', { class: 'small text-muted', text: a.intake_session })),
        el('td', { text: a.faculty_code }),
        el('td', {}, badge('s', a.application_status)),
        el('td', { class: 'text-nowrap', text: fmtDate(a.last_updated) }),
        el('td', {}, el('button', { class: 'btn btn-sm btn-outline-primary', text: 'Update', onclick: () => openStatusModal(a) })))));
    } catch (ex) {
      rows.replaceChildren(el('tr', {}, el('td', { colspan: 7, class: 'text-danger', text: ex.message })));
    }
  }

  async function openStatusModal(app) {
    state.modalApp = app;
    if (!state.meta.statuses.length) {
      try {
        const r = await oapi('/api/officer/applications?q=__none__');
        state.meta = { statuses: r.statuses, transitions: r.transitions };
      } catch (ex) { alert(ex.message); return; }
    }
    $('#statusSummary').replaceChildren(
      el('div', { class: 'fw-semibold', text: `${app.reference_number} · ${app.full_name}` }),
      el('div', { class: 'small text-muted', text: app.programme_name }),
      el('div', { class: 'mt-1' }, 'Current status: ', badge('s', app.application_status)));
    const allowed = state.meta.transitions[app.application_status] || [];
    const sel = $('#newStatus');
    sel.replaceChildren(...allowed.map((s) => el('option', { text: s })));
    $('#statusSubmit').disabled = !allowed.length;
    $('#newRemarks').value = '';
    $('#statusResult').replaceChildren();
    loadHistory(app.application_id);
    statusModal.show();
  }

  async function loadHistory(applicationId) {
    const ul = $('#statusHistory');
    ul.replaceChildren();
    try {
      const r = await oapi(`/api/officer/applications/${encodeURIComponent(applicationId)}/history`);
      ul.replaceChildren(...r.history.map((h) => el('li', {},
        el('div', {}, el('strong', { text: h.new_status }), h.old_status ? ` (from ${h.old_status})` : '',
          el('span', { class: 'text-muted', text: ` · ${h.officer_name || 'Applicant / system'}` })),
        h.remarks ? el('div', { text: h.remarks }) : null,
        el('div', { class: 'when', text: fmtDate(h.updated_at) }))));
    } catch (ex) {
      ul.append(el('li', { class: 'text-danger', text: ex.message }));
    }
  }

  $('#statusForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const app = state.modalApp;
    const btn = $('#statusSubmit');
    const out = $('#statusResult');
    btn.disabled = true;
    btn.textContent = 'Saving & sending email…';
    out.replaceChildren();
    try {
      const r = await oapi(`/api/officer/applications/${encodeURIComponent(app.application_id)}/status`, {
        method: 'POST', body: { new_status: $('#newStatus').value, remarks: $('#newRemarks').value },
      });
      const em = r.email || {};
      const ok = em.delivery_status === 'Sent';
      out.replaceChildren(el('div', { class: `alert ${ok ? 'alert-success' : 'alert-warning'} mb-0` },
        el('div', { class: 'fw-semibold', text: `Status changed: ${r.old_status} → ${r.new_status}` }),
        el('div', { class: 'small', text: `History ${r.history_id} saved · Email ${r.notification_id}: ${em.delivery_status || 'unknown'}` +
          (em.to ? ` to ${em.to}` : '') + (em.error_message ? ` (${em.error_message})` : '') }),
        em.preview_url ? el('a', { class: 'small', href: em.preview_url, target: '_blank', rel: 'noopener', text: 'Open email preview (Ethereal)' }) : null,
        !ok ? el('div', { class: 'small', text: 'The status change is saved. You can retry the email from the Email notifications tab.' }) : null));
      app.application_status = r.new_status;
      const allowed = state.meta.transitions[r.new_status] || [];
      $('#newStatus').replaceChildren(...allowed.map((s) => el('option', { text: s })));
      loadHistory(app.application_id);
      if (state.current && state.current.application_id === app.application_id) {
        state.current.application_status = r.new_status;
        renderChatHeader();
      }
      if (!$('#tabApps').classList.contains('show')) return;
      loadApplications();
    } catch (ex) {
      out.replaceChildren(el('div', { class: 'alert alert-danger mb-0', text: ex.message }));
    } finally {
      btn.textContent = 'Save & notify applicant';
      btn.disabled = !(state.meta.transitions[app.application_status] || []).length;
    }
  });

  // ---------------- email log ----------------
  $('#emailTabBtn').addEventListener('shown.bs.tab', loadEmails);
  $('#emailStatus').addEventListener('change', loadEmails);

  async function loadEmails() {
    const rows = $('#emailRows');
    try {
      const r = await oapi(`/api/officer/notifications?status=${encodeURIComponent($('#emailStatus').value)}`);
      if (!r.notifications.length) {
        rows.replaceChildren(el('tr', {}, el('td', { colspan: 8, class: 'empty-state', text: 'No notifications.' })));
        return;
      }
      rows.replaceChildren(...r.notifications.map((n) => el('tr', {},
        el('td', { text: n.notification_id }),
        el('td', { class: 'text-nowrap mono-ref', text: n.reference_number }),
        el('td', { text: n.recipient_email }),
        el('td', {}, el('div', { text: n.subject }), n.error_message ? el('div', { class: 'small text-danger', text: n.error_message }) : null),
        el('td', {}, badge('e', n.delivery_status)),
        el('td', { class: 'text-nowrap', text: fmtDate(n.created_at) }),
        el('td', { class: 'text-nowrap', text: fmtDate(n.sent_at) }),
        el('td', { class: 'text-nowrap' },
          n.preview_url ? el('a', { class: 'btn btn-sm btn-link', href: n.preview_url, target: '_blank', rel: 'noopener', text: 'Preview' }) : null,
          ['Queued', 'Failed'].includes(n.delivery_status)
            ? el('button', { class: 'btn btn-sm btn-outline-primary', text: 'Retry', onclick: (e) => retryEmail(n.notification_id, e.target) })
            : null))));
    } catch (ex) {
      rows.replaceChildren(el('tr', {}, el('td', { colspan: 8, class: 'text-danger', text: ex.message })));
    }
  }

  async function retryEmail(id, btn) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      const r = await oapi(`/api/officer/notifications/${encodeURIComponent(id)}/retry`, { method: 'POST' });
      if (r.delivery_status === 'Failed') alert(`Still failing: ${r.error_message}`);
    } catch (ex) { alert(ex.message); }
    loadEmails();
  }

  // ---------------- restore session ----------------
  try {
    const saved = JSON.parse(sessionStorage.getItem(AUTH_KEY) || 'null');
    if (saved && saved.token) {
      state.auth = saved;
      enterDashboard();
    }
  } catch (_) {
    sessionStorage.removeItem(AUTH_KEY);
  }
})();
