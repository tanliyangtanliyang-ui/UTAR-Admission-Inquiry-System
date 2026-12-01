import { initChatbot } from './chat-ui.js';
import { initAdmissionNavigation } from './shell.js';
import { initFinancialTools } from './financial.js';
import { createFinancialApi } from './api.js';
import { createRequestSlot } from './financial-core.js';
import { message, renderOfficial } from './renderers.js';

for (const root of document.querySelectorAll('.m3-site')) {
  initAdmissionNavigation(root);
  initFinancialTools(root);
  for (const host of root.querySelectorAll('[data-m3-chat-host]')) initChatbot(host);
  const api = createFinancialApi();
  const form = root.querySelector('[data-m3-fee-form]');
  function availability(button, target, resource, parameters = {}) {
    const slot = createRequestSlot(() => { button.disabled = false; target.removeAttribute('aria-busy'); });
    async function run() {
      const ticket = slot.start();
      button.disabled = true;
      target.setAttribute('aria-busy', 'true');
      message(target, 'Checking published information…', 'Please wait while your request is checked.', 'loading');
      try {
        const result = await api.readOfficial(resource, parameters(), ticket.signal);
        if (ticket.current()) renderOfficial(target, result, resource);
      } catch (error) {
        if (ticket.current()) message(target, 'We could not check availability', error.message + ' Please retry.', 'error');
      } finally {
        if (ticket.current()) { button.disabled = false; target.removeAttribute('aria-busy'); }
      }
    }
    return { run, invalidate() { slot.cancel(); target.replaceChildren(); target.hidden = true; } };
  }
  if (form) {
    const task = availability(form.querySelector('button'), root.querySelector('[data-m3-fee-result]'),
      'programme-information', () => ({ studentCategory: new FormData(form).get('studentCategory') }));
    form.addEventListener('input', task.invalidate);
    form.addEventListener('change', task.invalidate);
    form.addEventListener('submit', event => { event.preventDefault(); if (form.reportValidity()) task.run(); });
  }
  for (const button of root.querySelectorAll('[data-m3-check]')) {
    const task = availability(button, root.querySelector('[data-m3-result="' + button.dataset.m3Check + '"]'), button.dataset.m3Check, () => ({}));
    button.addEventListener('click', task.run);
  }
}
