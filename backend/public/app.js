// =====================================================================
// UniChat – UTAR Admission Chatbot Frontend Logic
// Handles chat, program cards, side-by-side comparison, & admin update
// =====================================================================

const chatBox = document.getElementById('chat-box');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const comparisonPanel = document.getElementById('comparison-panel');

// ----- Helpers --------------------------------------------------------

/**
 * Returns current time formatted as HH:MM for message timestamps
 */
function getTimeStr() {
  const now = new Date();
  return now.toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Appends a styled chat message bubble to the chat box
 * @param {string} html - Message content (can include HTML)
 * @param {string} sender - 'user' or 'bot'
 */
function appendMessage(html, sender = 'bot') {
  // Remove welcome screen if it exists
  const welcome = chatBox.querySelector('.uc-welcome');
  if (welcome) welcome.remove();

  const row = document.createElement('div');
  row.className = `uc-msg-row ${sender}`;

  const avatarHtml = sender === 'bot'
    ? `<div class="uc-msg-avatar bot"><img src="unichat-logo.png" alt="Bot"/></div>`
    : `<div class="uc-msg-avatar user-av"><i class="fas fa-user" style="font-size:0.7rem;"></i></div>`;

  row.innerHTML = `
    ${avatarHtml}
    <div>
      <div class="uc-msg-bubble ${sender}">${html}</div>
      <div class="uc-msg-time">${getTimeStr()}</div>
    </div>`;

  chatBox.appendChild(row);
  chatBox.scrollTop = chatBox.scrollHeight;
}

/**
 * Shows a typing indicator while the bot is processing
 * @returns {HTMLElement} The typing indicator element (to remove later)
 */
function showTyping() {
  const row = document.createElement('div');
  row.className = 'uc-msg-row bot';
  row.id = 'typing-indicator';
  row.innerHTML = `
    <div class="uc-msg-avatar bot"><img src="unichat-logo.png" alt="Bot"/></div>
    <div class="uc-msg-bubble bot uc-typing">
      <div class="uc-typing-dot"></div>
      <div class="uc-typing-dot"></div>
      <div class="uc-typing-dot"></div>
    </div>`;
  chatBox.appendChild(row);
  chatBox.scrollTop = chatBox.scrollHeight;
  return row;
}

/**
 * Renders program results as styled cards (used in chat messages)
 * @param {Array} programs - Array of program objects from backend
 * @returns {string} HTML string of program cards
 */
function renderProgramCards(programs) {
  return programs
    .map(
      (p) => `
    <div class="uc-prog-card">
      <div class="prog-title">
        ${p.program_name}
        <span class="prog-code">${p.program_code}</span>
      </div>
      <div class="prog-meta">
        <div><i class="fas fa-university"></i> ${p.faculty}</div>
        <div><i class="fas fa-layer-group"></i> ${p.study_level} · ${p.study_mode || 'Full-time'}</div>
        <div><i class="fas fa-clock"></i> Duration: ${p.duration}</div>
        ${p.subjects && p.subjects[0] !== 'NULL'
          ? `<div><i class="fas fa-book"></i> ${p.subjects.join(', ')}</div>` : ''}
        ${p.career_prospects && p.career_prospects[0] !== 'NULL'
          ? `<div><i class="fas fa-briefcase"></i> ${p.career_prospects.join(', ')}</div>` : ''}
      </div>
      <div class="prog-source">
        <i class="fas fa-external-link-alt"></i>
        <a href="${p.official_source_url}" target="_blank">Official Page</a>
        · Last checked: ${p.last_checked_date}
      </div>
    </div>`
    )
    .join('');
}

/**
 * Renders side-by-side comparison table in the right panel
 * @param {Array} programs - Array of program objects to compare
 */
function renderComparisonTable(programs) {
  const cols = programs.map((p) => `<th>${p.program_name}<br><span style="font-weight:400;font-size:0.7rem;">${p.program_code}</span></th>`).join('');
  const row = (icon, label, fn) =>
    `<tr><th class="text-nowrap"><i class="${icon} me-1" style="color:var(--uc-blue);"></i>${label}</th>${programs.map((p) => `<td>${fn(p)}</td>`).join('')}</tr>`;

  comparisonPanel.innerHTML = `
    <div class="table-responsive">
      <table class="table uc-cmp-table align-middle mb-0">
        <thead><tr><th style="min-width:110px;">Field</th>${cols}</tr></thead>
        <tbody>
          ${row('fas fa-university', 'Faculty', (p) => p.faculty)}
          ${row('fas fa-layer-group', 'Level', (p) => p.study_level)}
          ${row('fas fa-clock', 'Duration', (p) => p.duration)}
          ${row('fas fa-book', 'Subjects', (p) =>
            p.subjects && p.subjects[0] !== 'NULL'
              ? p.subjects.map(s => `<div class="mb-1">• ${s}</div>`).join('')
              : '<span class="text-muted">Not available</span>'
          )}
          ${row('fas fa-briefcase', 'Careers', (p) =>
            p.career_prospects && p.career_prospects[0] !== 'NULL'
              ? p.career_prospects.map(c => `<div class="mb-1">• ${c}</div>`).join('')
              : '<span class="text-muted">Not available</span>'
          )}
          ${row('fas fa-link', 'Source', (p) => `<a href="${p.official_source_url}" target="_blank" style="color:var(--uc-blue);">View Page</a>`)}
          ${row('fas fa-calendar-check', 'Last Checked', (p) => p.last_checked_date)}
        </tbody>
      </table>
    </div>`;
}

// ----- Chat -----------------------------------------------------------

/**
 * Sends a message to the backend and displays the response
 * @param {string} text - User message text
 */
async function sendMessage(text) {
  appendMessage(text, 'user');
  const typing = showTyping();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text })
    });
    const data = await res.json();

    // Remove typing indicator
    typing.remove();

    let botHtml = `<div>${data.reply}</div>`;

    if (data.type === 'program_list' && data.programs) {
      // Show program count badge
      botHtml = `<div>${data.reply}</div>`;
      botHtml += renderProgramCards(data.programs);
    } else if (data.type === 'comparison' && data.programs) {
      renderComparisonTable(data.programs);
      botHtml += `<div class="mt-2" style="font-size:0.8rem; color:#22c55e;">
        <i class="fas fa-check-circle me-1"></i>Comparison loaded in the side panel →
      </div>`;
    } else if (data.type === 'module_handoff' && data.handoff) {
      botHtml += `
        <div class="mt-2">
          <a href="${data.handoff.url}" target="_blank" class="uc-handoff-btn">
            <i class="fas fa-external-link-alt"></i>
            Open ${data.handoff.moduleName}
          </a>
        </div>`;
    }

    appendMessage(botHtml, 'bot');
  } catch {
    typing.remove();
    appendMessage(
      '<i class="fas fa-exclamation-triangle me-1" style="color:var(--uc-red);"></i>Unable to connect to the chatbot server. Please try again later.',
      'bot'
    );
  }
}

// ----- Event Listeners ------------------------------------------------

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  sendMessage(text);
});

// Quick-reply buttons (mapped to actual chat messages)
const quickMessages = {
  'Bachelor in FICT': 'Show Bachelor programmes in FICT',
  'Compare CS vs SE': 'Compare Computer Science and Software Engineering',
  'Master programmes': 'Show Master programmes',
  'Scholarships': 'What scholarships are available?',
  'Admission requirements': 'What are the entry requirements?',
  'Campus facilities': 'What campus facilities are available?'
};

document.querySelectorAll('.quick-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const label = btn.textContent.trim().replace(/^\uF002\s*/, ''); // strip FA icon
    const msg = quickMessages[label] || btn.textContent.trim();
    sendMessage(msg);
  });
});

// Clear comparison pane
document.getElementById('clear-compare').addEventListener('click', () => {
  comparisonPanel.innerHTML = `
    <div class="uc-empty-compare">
      <i class="fas fa-balance-scale-left d-block"></i>
      <p>Comparison cleared. Ask UniChat to compare two programmes again.</p>
    </div>`;
});

// ----- Admin Update (TC10) --------------------------------------------

document.getElementById('admin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('admin-status');
  statusEl.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i>Saving...';
  statusEl.className = 'small mt-2 text-primary';

  const id = document.getElementById('admin-id').value.trim();
  try {
    const res = await fetch(`/api/admin/programs/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        duration: document.getElementById('admin-duration').value.trim(),
        official_source_url: document.getElementById('admin-url').value.trim(),
        checked_by: document.getElementById('admin-staff').value.trim(),
        approval_status: 'approved'
      })
    });
    const data = await res.json();
    if (res.ok) {
      statusEl.innerHTML = `<i class="fas fa-check-circle me-1"></i>Saved! Updated ${data.programId} (${data.last_checked_date}). Re-run your chat query to see the live update.`;
      statusEl.className = 'small mt-2 text-success fw-semibold';
    } else {
      statusEl.innerHTML = `<i class="fas fa-times-circle me-1"></i>Error: ${data.error}`;
      statusEl.className = 'small mt-2 text-danger';
    }
  } catch (err) {
    statusEl.innerHTML = `<i class="fas fa-times-circle me-1"></i>Connection error: ${err.message}`;
    statusEl.className = 'small mt-2 text-danger';
  }
});

// ----- Welcome Screen -------------------------------------------------

function showWelcome() {
  chatBox.innerHTML = `
    <div class="uc-welcome">
      <img src="unichat-logo.png" alt="UniChat Mascot" />
      <h3>Welcome to UniChat! 👋</h3>
      <p>Your UTAR Admission Assistant — Ask me anything about programmes, faculties, admissions, and more.</p>
      <div class="uc-welcome-cards">
        <div class="uc-wcard" onclick="sendMessage('Show Bachelor programmes in FICT')">
          <strong><i class="fas fa-search"></i> Search Programmes</strong>
          Find courses by faculty or level
        </div>
        <div class="uc-wcard" onclick="sendMessage('Compare Computer Science and Software Engineering')">
          <strong><i class="fas fa-balance-scale"></i> Compare Courses</strong>
          Side-by-side programme view
        </div>
        <div class="uc-wcard" onclick="sendMessage('What are the admission requirements?')">
          <strong><i class="fas fa-clipboard-list"></i> Admission Info</strong>
          Entry requirements & process
        </div>
        <div class="uc-wcard" onclick="sendMessage('What scholarships are available?')">
          <strong><i class="fas fa-award"></i> Scholarships</strong>
          Fees, aid & financial support
        </div>
      </div>
    </div>`;
}

// Show welcome screen on page load
showWelcome();
