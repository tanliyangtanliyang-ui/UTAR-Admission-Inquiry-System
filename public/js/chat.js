// Applicant chatbot widget: status tracking, faculty contacts, live escalation.
(() => {
  const { el, api, fmtDate, fmtTime, badge } = window.M5;
  const $ = (s) => document.querySelector(s);

  const ui = {
    launcher: $('#chatLauncher'),
    panel: $('#chatPanel'),
    close: $('#chatClose'),
    log: $('#chatLog'),
    form: $('#chatForm'),
    input: $('#chatInput'),
    quick: $('#quickActions'),
    banner: $('#liveBanner'),
  };

  const LIVE_KEY = 'm5.liveSession';
  const state = {
    greeted: false,
    verified: null, // { ref, email, faculty_id, faculty_code, name } after a successful status check
    transcript: [], // chatbot conversation, transferred to the officer on escalation
    lastUnanswered: '',
    live: null, // { session_id, token }
    socket: null,
    seen: new Set(),
    faculties: null,
  };

  // ---------------- rendering ----------------
  function scrollDown() {
    ui.log.scrollTop = ui.log.scrollHeight;
  }

  function record(sender, text) {
    state.transcript.push({ sender, text });
    if (state.transcript.length > 60) state.transcript.shift();
  }

  // kind: user | bot | officer | system | card
  function addMsg(kind, content, { meta, log = true } = {}) {
    const bubble = el('div', { class: 'bubble' });
    if (typeof content === 'string') bubble.textContent = content;
    else bubble.append(content);
    const node = el('div', { class: `msg msg-${kind}` }, meta ? el('div', { class: 'msg-meta', text: meta }) : null, bubble);
    ui.log.append(node);
    scrollDown();
    if (log && typeof content === 'string') {
      if (kind === 'user') record('Applicant', content);
      if (kind === 'bot') record('Chatbot', content);
    }
    return node;
  }

  const bot = (text) => addMsg('bot', text);
  const card = (content) => addMsg('card', content);
  const system = (text) => addMsg('system', text, { log: false });

  function actionButtons(buttons) {
    return el('div', { class: 'card-actions' },
      buttons.map(([label, fn, style = 'btn-outline-primary']) =>
        el('button', { type: 'button', class: `btn btn-sm ${style}`, text: label, onclick: fn })));
  }

  // ---------------- open / close ----------------
  function openChat(action) {
    ui.panel.hidden = false;
    ui.launcher.setAttribute('aria-expanded', 'true');
    if (!state.greeted) {
      state.greeted = true;
      if (!state.live) {
        bot("Hi! I'm the admission assistant. I can check your application status, find your faculty's admissions contact, or connect you with an admissions officer.");
      }
      if (location.protocol === 'file:') system(window.M5.SERVER_HINT);
    }
    if (action) runAction(action);
    setTimeout(() => ui.input.focus(), 50);
  }

  function closeChat() {
    ui.panel.hidden = true;
    ui.launcher.setAttribute('aria-expanded', 'false');
  }

  ui.launcher.addEventListener('click', () => (ui.panel.hidden ? openChat() : closeChat()));
  ui.close.addEventListener('click', closeChat);
  document.querySelectorAll('[data-open-chat]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.preventDefault();
      openChat(b.dataset.openChat);
    }));
  ui.quick.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (b) runAction(b.dataset.action);
  });

  function runAction(action) {
    if (state.live && action !== 'help') {
      system('You are in a live chat with an admissions officer. Type your message below.');
      return;
    }
    if (action === 'status') {
      addMsg('user', 'I want to check my application status.');
      showStatusForm();
    } else if (action === 'contact') {
      addMsg('user', 'I need a faculty admissions contact.');
      showFacultyPicker();
    } else if (action === 'live') {
      addMsg('user', 'I want to talk to an admissions officer.');
      showEscalationForm();
    } else if (action === 'help') {
      bot('You can type things like:\n- "Check my status" or just your reference number (ADM-YYYYMM-XXXX)\n- "Phone number for Faculty of Science"\n- "What does Additional Documents Required mean?"\n- "Talk to an officer"');
    }
  }

  // ---------------- free-text messages ----------------
  ui.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ui.input.value.trim();
    if (!text) return;
    ui.input.value = '';

    if (state.live) return sendLive(text);

    addMsg('user', text);
    try {
      const r = await api('/api/chat', { method: 'POST', body: { message: text } });
      handleIntent(r, text);
    } catch (err) {
      bot(`Sorry, I couldn't process that (${err.message}).`);
    }
  });

  function handleIntent(r, text) {
    switch (r.intent) {
      case 'greeting':
        return bot('Hello! How can I help with your application today?');
      case 'thanks':
        return bot("You're welcome! Anything else I can help with?");
      case 'status':
        bot('Sure, let me look up your application. Please confirm your details:');
        return showStatusForm(r.reference_number);
      case 'contact':
        if (r.matched && r.contacts && r.contacts.length) {
          bot(r.contacts.length > 1 ? 'Here are the admissions contacts that match:' : 'Here is the admissions contact you need:');
          return card(renderContacts(r.contacts));
        }
        bot('Which faculty or programme are you interested in?');
        return showFacultyPicker();
      case 'live':
        bot("I'll connect you with an admissions officer. I just need to verify your application first.");
        return showEscalationForm();
      case 'faq':
        bot(r.answer);
        if (r.offerEscalation) {
          state.lastUnanswered = text;
          card(actionButtons([['Talk to an admissions officer', () => showEscalationForm(text)]]));
        }
        return;
      default:
        state.lastUnanswered = text;
        bot("Sorry, I don't have an answer for that. I can check your application status, find faculty contacts, " +
          'or connect you with an admissions officer who can help.');
        return card(actionButtons([
          ['Talk to an admissions officer', () => showEscalationForm(text), 'btn-primary'],
          ['Check status', () => showStatusForm()],
          ['Faculty contact', () => showFacultyPicker()],
        ]));
    }
  }

  // ---------------- Innovation 1: status tracking ----------------
  function credentialFields(prefRef) {
    const ref = el('input', {
      class: 'form-control form-control-sm', name: 'ref', placeholder: 'ADM-202606-7348', required: true,
      value: prefRef || (state.verified && state.verified.ref) || '', 'aria-label': 'Application reference number',
    });
    const email = el('input', {
      class: 'form-control form-control-sm', name: 'email', type: 'email', placeholder: 'name@example.com', required: true,
      value: (state.verified && state.verified.email) || '', 'aria-label': 'Registered email address',
    });
    return {
      ref, email,
      nodes: [el('label', { text: 'Reference number' }), ref, el('label', { text: 'Registered email' }), email],
    };
  }

  function lockForm(form, locked) {
    form.querySelectorAll('input, select, textarea, button').forEach((n) => { n.disabled = locked; });
  }

  function showStatusForm(prefRef) {
    const f = credentialFields(prefRef);
    const err = el('div', { class: 'form-error', role: 'alert' });
    const btn = el('button', { class: 'btn btn-primary btn-sm mt-2 w-100', type: 'submit', text: 'Check status' });
    const form = el('form', { class: 'card-form', novalidate: true },
      el('div', { class: 'card-title-sm', text: 'Application status check' }), ...f.nodes, btn, err);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      lockForm(form, true);
      btn.textContent = 'Checking…';
      try {
        const data = await api('/api/status/check', {
          method: 'POST', body: { reference_number: f.ref.value, email: f.email.value },
        });
        const a = data.application;
        state.verified = {
          ref: a.reference_number, email: f.email.value.trim(),
          faculty_id: a.faculty.faculty_id, faculty_code: a.faculty.faculty_code, name: a.applicant_name,
        };
        btn.textContent = 'Verified';
        record('Applicant', `Checked status for ${a.reference_number}`);
        record('Chatbot', `Status: ${a.application_status}${a.remarks ? ` (${a.remarks})` : ''}`);
        card(renderStatus(data));
      } catch (ex) {
        err.textContent = ex.message;
        btn.textContent = 'Check status';
        lockForm(form, false);
      }
    });
    card(form);
    f.ref.focus();
  }

  function stepperFor(status) {
    const steps = [
      { label: 'Submitted', cls: 'done' },
      { label: 'Under review', cls: '' },
      { label: 'Decision', cls: '' },
    ];
    if (status === 'Submitted') steps[0].cls = 'done current';
    if (status === 'Under Review') { steps[1].cls = 'done current'; }
    if (status === 'Additional Documents Required') { steps[1].cls = 'warn current'; steps[1].label = 'Documents needed'; }
    if (status === 'Approved' || status === 'Rejected') {
      steps[1].cls = 'done';
      steps[2].cls = `${status === 'Approved' ? 'ok' : 'bad'} done current`;
      steps[2].label = status;
    }
    return el('div', { class: 'stepper', 'aria-hidden': 'true' },
      steps.map((s) => el('div', { class: `step ${s.cls}` }, el('span', { class: 'dot' }), s.label)));
  }

  function renderStatus({ application: a, history }) {
    const first = String(a.applicant_name || '').split(' ')[0];
    const box = el('div', {},
      el('div', { class: 'd-flex justify-content-between align-items-start gap-2' },
        el('div', {},
          el('div', { class: 'card-title-sm', text: `Hi ${first}, here is your application` }),
          el('div', { class: 'small text-muted', text: a.reference_number })),
        badge('s', a.application_status)),
      stepperFor(a.application_status),
      el('dl', { class: 'kv' },
        el('dt', { text: 'Programme' }), el('dd', { text: a.programme_name }),
        el('dt', { text: 'Faculty' }), el('dd', { text: `${a.faculty.faculty_code} (${a.faculty.campus})` }),
        el('dt', { text: 'Intake' }), el('dd', { text: a.intake_session }),
        el('dt', { text: 'Last update' }), el('dd', { text: fmtDate(a.last_updated) })),
      a.remarks ? el('div', { class: 'remarks' }, el('strong', { text: 'Remarks: ' }), a.remarks) : null);

    if (history && history.length) {
      const details = el('details', { class: 'mt-1' },
        el('summary', { class: 'small', text: `Progress history (${history.length})` }),
        el('ul', { class: 'timeline' }, history.map((h) =>
          el('li', {},
            el('div', {}, el('strong', { text: h.new_status }), h.old_status ? ` (from ${h.old_status})` : ''),
            h.remarks ? el('div', { text: h.remarks }) : null,
            el('div', { class: 'when', text: fmtDate(h.updated_at) })))));
      box.append(details);
    }

    box.append(actionButtons([
      [`Contact ${a.faculty.faculty_code} office`, () => lookupContacts({ faculty_id: a.faculty.faculty_id })],
      ['Talk to an officer', () => showEscalationForm()],
    ]));
    return box;
  }

  // ---------------- Innovation 4: faculty contacts ----------------
  async function loadFaculties() {
    if (!state.faculties) state.faculties = (await api('/api/faculties')).faculties;
    return state.faculties;
  }

  async function showFacultyPicker() {
    const select = el('select', { class: 'form-select form-select-sm', 'aria-label': 'Faculty' },
      el('option', { value: '', text: 'Choose a faculty…' }));
    const text = el('input', { class: 'form-control form-control-sm', placeholder: 'e.g. Psychology, MBBS, Accounting', 'aria-label': 'Programme or faculty name' });
    const err = el('div', { class: 'form-error', role: 'alert' });
    const btn = el('button', { class: 'btn btn-primary btn-sm mt-2 w-100', type: 'submit', text: 'Show contact details' });
    const form = el('form', { class: 'card-form' },
      el('div', { class: 'card-title-sm', text: 'Find an admissions contact' }),
      el('label', { text: 'Faculty' }), select,
      el('label', { text: 'or type a programme / faculty' }), text, btn, err);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (!select.value && !text.value.trim()) {
        err.textContent = 'Choose a faculty or type a programme name.';
        return;
      }
      const label = select.value ? select.selectedOptions[0].textContent : text.value.trim();
      record('Applicant', `Contact request: ${label}`);
      await lookupContacts(select.value ? { faculty_id: select.value } : { q: text.value.trim() }, err);
    });
    card(form);

    let filled = false;
    async function fill() {
      if (filled) return;
      try {
        const list = await loadFaculties();
        if (filled) return;
        filled = true;
        err.textContent = '';
        list.filter((f) => !f.is_general_fallback).forEach((f) =>
          select.append(el('option', { value: f.faculty_id, text: `${f.faculty_name} (${f.faculty_code})` })));
        list.filter((f) => f.is_general_fallback).forEach((f) =>
          select.append(el('option', { value: f.faculty_id, text: `General admissions office: ${f.campus}` })));
      } catch (ex) {
        err.textContent = `${ex.message} (Click the list to retry.)`;
      }
    }
    // If the list failed to load (server briefly down), opening the dropdown tries again.
    select.addEventListener('focus', fill);
    select.addEventListener('pointerdown', fill);
    fill();
  }

  async function lookupContacts(params, errNode) {
    try {
      const qs = new URLSearchParams(params).toString();
      const r = await api(`/api/faculties/contact?${qs}`);
      if (r.matched) {
        bot(r.contacts.length > 1 ? 'These offices match your search:' : 'Here are the contact details:');
      } else {
        bot("I couldn't find a faculty matching that, so here is the general Division of Admissions and Credit Evaluation (DACE):");
      }
      record('Chatbot', r.contacts.map((c) => `${c.faculty_name}: ${c.contact_email}, ${c.phone_number}`).join('; '));
      card(renderContacts(r.contacts));
    } catch (ex) {
      if (errNode) errNode.textContent = ex.message;
      else bot(`Sorry, I couldn't load the contacts (${ex.message}).`);
    }
  }

  function renderContacts(contacts) {
    return el('div', {}, contacts.map((c) =>
      el('div', { class: 'contact-card' },
        el('div', { class: 'name', text: c.faculty_name }),
        el('div', { class: 'text-muted small mb-1', text: `${c.faculty_code} · ${c.campus}` }),
        el('div', {}, 'Email: ', el('a', { href: `mailto:${c.contact_email}`, text: c.contact_email })),
        el('div', {}, 'Phone: ', el('a', { href: `tel:${c.phone_number.replace(/[^0-9+]/g, '')}`, text: c.phone_number })),
        el('div', { text: `Office hours: ${c.office_hours}` }))));
  }

  // ---------------- Innovation 2: escalation + live chat ----------------
  function showEscalationForm(prefill) {
    const f = credentialFields();
    const enquiry = el('textarea', {
      class: 'form-control form-control-sm', rows: 3, maxlength: 255, required: true,
      placeholder: 'Briefly describe what you need help with', 'aria-label': 'Your enquiry',
    });
    enquiry.value = prefill || state.lastUnanswered || '';
    const err = el('div', { class: 'form-error', role: 'alert' });
    const btn = el('button', { class: 'btn btn-primary btn-sm mt-2 w-100', type: 'submit', text: 'Connect me to an officer' });
    const form = el('form', { class: 'card-form', novalidate: true },
      el('div', { class: 'card-title-sm', text: 'Talk to an admissions officer' }),
      el('div', { class: 'small text-muted', text: 'We verify your application so the officer can see your record. Your chat so far is shared with them.' }),
      ...f.nodes, el('label', { text: 'Your enquiry' }), enquiry, btn, err);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      lockForm(form, true);
      btn.textContent = 'Connecting…';
      try {
        const r = await api('/api/support/escalate', {
          method: 'POST',
          body: {
            reference_number: f.ref.value, email: f.email.value, enquiry: enquiry.value,
            history: state.transcript,
          },
        });
        btn.textContent = 'Connected';
        state.lastUnanswered = '';
        state.verified = Object.assign(state.verified || {}, { ref: f.ref.value.trim().toUpperCase(), email: f.email.value.trim() });
        if (r.reused) system(`You already have an open request (${r.session_id}). Your new enquiry was added to it.`);
        startLive({ session_id: r.session_id, token: r.token }, { fresh: !r.reused });
      } catch (ex) {
        err.textContent = ex.message;
        btn.textContent = 'Connect me to an officer';
        lockForm(form, false);
      }
    });
    card(form);
    (f.ref.value ? enquiry : f.ref).focus();
  }

  function startLive(session, { fresh = false } = {}) {
    state.live = session;
    state.freshSync = fresh;
    sessionStorage.setItem(LIVE_KEY, JSON.stringify(session));
    ui.input.placeholder = 'Message the admissions officer…';
    system(`Live chat ${session.session_id}`);
    setBanner('pending', 'Connecting to live support…');
    connectSocket();
  }

  function connectSocket() {
    if (typeof io !== 'function') {
      setBanner('offline', 'Live chat is unavailable (Socket.io not loaded).');
      return;
    }
    if (!state.socket) {
      state.socket = io({ transports: ['websocket', 'polling'] });
      state.socket.on('connect', joinLive);
      state.socket.on('disconnect', () => state.live && setBanner('offline', 'Connection lost. Reconnecting… your messages are saved.'));
      state.socket.on('chat:message', renderLiveMessage);
      state.socket.on('session:state', updateBanner);
    } else if (state.socket.connected) {
      joinLive();
    }
  }

  function joinLive() {
    if (!state.live) return;
    state.socket.emit('applicant:join', state.live, async (res) => {
      if (res && res.error) {
        system(res.error);
        endLive();
        return;
      }
      await syncLive();
    });
  }

  // Pulls the saved conversation from MySQL (fills any gap after a reconnect).
  async function syncLive() {
    if (!state.live) return;
    try {
      const { session_id: sid, token } = state.live;
      const data = await api(`/api/support/${encodeURIComponent(sid)}?token=${encodeURIComponent(token)}`);
      const fresh = state.freshSync;
      state.freshSync = false;
      for (const m of data.messages) {
        // Right after escalating, the transferred history is already on screen: only show new system lines.
        if (fresh && m.sender_type !== 'System') {
          state.seen.add(m.message_id);
          continue;
        }
        renderLiveMessage(m);
      }
      updateBanner(data.request);
    } catch (ex) {
      if (ex.status === 403 || ex.status === 404) {
        system('This live chat is no longer available.');
        endLive();
      } else {
        setBanner('offline', 'Could not load the conversation. Retrying when the connection is back…');
      }
    }
  }

  function renderLiveMessage(m) {
    if (!m || !state.live || state.seen.has(m.message_id)) return;
    state.seen.add(m.message_id);
    const map = { Applicant: 'user', Chatbot: 'bot', Officer: 'officer', System: 'system' };
    const kind = map[m.sender_type] || 'bot';
    const meta = kind === 'system' ? null : `${m.sender_type === 'Applicant' ? 'You' : m.sender_name} · ${fmtTime(m.sent_at)}`;
    addMsg(kind, m.message_text, { meta, log: false });
  }

  function sendLive(text) {
    if (!state.socket || !state.socket.connected) {
      system('Not connected right now. Please wait a moment and send again.');
      ui.input.value = text;
      return;
    }
    state.socket.emit('chat:message', { session_id: state.live.session_id, text }, (res) => {
      if (res && res.error) {
        system(res.error);
        ui.input.value = text;
      }
    });
  }

  function setBanner(kind, text, withLeave = true) {
    ui.banner.hidden = false;
    ui.banner.className = `live-banner ${kind}`;
    ui.banner.replaceChildren(el('span', { class: 'dot' }), el('span', { text }),
      withLeave ? el('button', {
        class: 'btn btn-sm btn-link p-0', type: 'button', text: 'Leave chat',
        onclick: () => {
          system('You left the live chat. Your request stays open, so an officer can still follow up.');
          endLive();
        },
      }) : null);
  }

  function updateBanner(req) {
    if (!req || !state.live || req.session_id !== state.live.session_id) return;
    if (req.request_status === 'Pending') {
      setBanner('pending', `Waiting for an admissions officer… (${req.session_id})`);
    } else if (req.request_status === 'Assigned') {
      setBanner('pending', `${req.officer_name} has been assigned and will join shortly.`);
    } else if (req.request_status === 'In Progress') {
      setBanner('active', `Connected with ${req.officer_name}`);
    } else if (req.request_status === 'Resolved') {
      system('This conversation has been marked as resolved. Thank you!');
      endLive();
    }
  }

  function endLive() {
    state.live = null;
    sessionStorage.removeItem(LIVE_KEY);
    ui.banner.hidden = true;
    ui.input.placeholder = 'Type your question…';
    bot('Is there anything else I can help you with?');
  }

  // Resume a live chat after a page refresh.
  let resumed = false;
  try {
    const saved = JSON.parse(sessionStorage.getItem(LIVE_KEY) || 'null');
    if (saved && saved.session_id && saved.token) {
      startLive(saved);
      openChat();
      resumed = true;
    }
  } catch (_) {
    sessionStorage.removeItem(LIVE_KEY);
  }

  // Deep links: /#chat, /#check-status, /#faculty-contact, /#live-support
  const DEEP = { '#chat': null, '#check-status': 'status', '#faculty-contact': 'contact', '#live-support': 'live' };
  if (!resumed && location.hash in DEEP) openChat(DEEP[location.hash]);
})();
