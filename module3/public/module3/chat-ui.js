import { attachChatWindow } from './chat-window.js';
import { createSimulatedProvider } from './chat-provider.js';
import { element, detail, renderEstimate, renderMatches, renderMetadata, renderOfficial, renderRules, benefitText } from './renderers.js';

let instanceCount = 0;
export function initChatbot(host, { provider = createSimulatedProvider(), windowOptions = {} } = {}) {
  if (!host || host.dataset.m3ChatInitialized) return;
  host.dataset.m3ChatInitialized = 'true';
  host.hidden = false;
  host.classList.add('m3-chat');
  const id = 'm3-chat-' + (++instanceCount);
  const button = (label, className = '') => {
    const item = element('button',label,className); item.type = 'button'; return item;
  };
  const launcher = button('Chat with admission assistant','m3-chat-launcher');
  launcher.setAttribute('aria-expanded','false');
  launcher.setAttribute('aria-controls',id);
  const panel = element('section',null,'m3-chat-panel');
  panel.id = id; panel.hidden = true; panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','Module 3 admission assistant');
  // Nonmodal in both window sizes: the underlying admission page remains usable.
  panel.setAttribute('aria-modal','false');
  const header = element('header',null,'m3-chat-header');
  const title = element('div'); title.append(element('strong','Admission Assistant'),element('small','Module 3 · rule-based prototype'));
  const controls = element('div',null,'m3-chat-controls');
  const maximize = button('Maximize','m3-chat-window-button');
  const minimize = button('Minimize','m3-chat-window-button');
  controls.append(maximize,minimize); header.append(title,controls);
  const toolbar = element('div',null,'m3-chat-toolbar');
  const reset = button('Reset conversation');
  const withdraw = button('Withdraw simulation');
  const cancel = button('Cancel request');
  cancel.hidden = true;
  toolbar.append(reset,withdraw,cancel);
  const mode = element('p','Official first · simulation not selected','m3-chat-mode');
  mode.setAttribute('role','status');
  const history = element('div',null,'m3-chat-history');
  history.setAttribute('role','log'); history.setAttribute('aria-label','Conversation');
  history.setAttribute('aria-live','polite'); history.setAttribute('aria-relevant','additions');
  history.tabIndex = 0;
  const loading = element('p','Checking your inquiry…','m3-chat-loading'); loading.hidden = true;
  loading.setAttribute('role','status');
  const form = element('form',null,'m3-chat-compose');
  const label = element('label','Your financial question'); label.htmlFor = id + '-input';
  const input = element('textarea'); input.id = label.htmlFor; input.name = 'question'; input.rows = 2; input.maxLength = 600;
  input.placeholder = 'Ask about tuition fees or scholarships…'; input.required = true;
  const send = button('Send','m3-button'); send.type = 'submit';
  const retention = element('small','Memory only · page navigation resets this conversation.');
  form.append(label,input,send);
  panel.append(header,toolbar,mode,history,loading,form,retention); host.append(launcher,panel);
  const windowControls = attachChatWindow({ panel, maximize, toolbar, options: windowOptions });
  let generation = 0;
  let busy = false;
  let lastFocus = null;
  const quickButtons = new Set();
  function clearSynthetic() {
    for (const row of history.querySelectorAll('[data-synthetic="true"]')) row.remove();
    for (const row of history.querySelectorAll('[data-offer]')) row.remove();
  }
  function syncMode() {
    const snapshot = provider.snapshot?.();
    mode.textContent = snapshot?.consent ? 'Academic simulation selected · synthetic figures and fictional awards' : 'Official first · simulation not selected';
  }
  function factsForm(parent, message) {
    const facts = element('form',null,'m3-chat-facts');
    const initial = message.facts || {};
    const field = (name,labelText,values) => {
      const label = element('label',labelText);
      const control = element(values ? 'select' : 'input');
      control.name = name;
      if (values) for (const [value,text] of values) {
        const item = element('option',text); item.value = value; control.append(item);
      }
      if (initial[name] !== undefined) control.value = String(initial[name]);
      label.append(control); facts.append(label); return control;
    };
    const qualification = field('qualification','Qualification',[['','Unknown'],...['STPM','A-Level','UEC','Foundation','Matriculation','Diploma'].map(value=>[value,value])]);
    const grade = field('gradeACount','Grade A count (optional)'); grade.type='number'; grade.min='0';grade.max='20';grade.step='1';
    const cgpa = field('cgpa','CGPA (optional)'); cgpa.type='number';cgpa.min='0';cgpa.max='4';cgpa.step='0.0001';
    const optional = detail('Optional fictional cohort, admission and application date',facts);
    const cohort = field('intakeId','Cohort',[['','Unknown'],['simulation-cohort','Synthetic cohort — not a UTAR intake']]);
    const admitted = field('admitted','Hypothetical admission',[['','Unknown'],['true','Admitted in this scenario'],['false','Not admitted in this scenario']]);
    const date = field('applicationDate','Application date (optional)'); date.type='date';
    for (const control of [cohort,admitted,date]) optional.append(control.parentElement);
    const update = () => {
      grade.parentElement.hidden = !['STPM','A-Level','UEC'].includes(qualification.value);
      cgpa.parentElement.hidden = qualification.value !== 'Foundation';
    };
    qualification.addEventListener('change',update); update();
    const submit = button('Evaluate with these facts','m3-outline-button'); submit.type='submit'; facts.append(submit);
    facts.addEventListener('submit',event => {
      event.preventDefault(); if (!facts.reportValidity()) return;
      const values = {};
      for (const name of ['qualification','intakeId','applicationDate']) if (facts.elements[name].value) values[name] = facts.elements[name].value;
      if (admitted.value) values.admitted = admitted.value === 'true';
      if (['STPM','A-Level','UEC'].includes(values.qualification) && grade.value !== '') values.gradeACount=Number(grade.value);
      if (values.qualification === 'Foundation' && cgpa.value) values.cgpa=cgpa.value;
      deliver(() => provider.act({type:'facts',facts:values}),'Evaluate my optional scholarship facts');
    });
    parent.append(facts);
  }
  function appendResponse(message) {
    const row = element('article',null,'m3-chat-message m3-chat-assistant');
    if (message.synthetic || message.data?.mode === 'simulation') row.dataset.synthetic='true';
    if (message.actions?.some(value=>value.type === 'accept')) row.dataset.offer='true';
    if (message.text) row.append(element('p',message.text));
    if (message.type === 'estimate') {
      const card = element('div',null,'m3-result'); renderEstimate(card,message.data); row.append(card);
    } else if (message.type === 'matches') {
      const card = element('div',null,'m3-result'); renderMatches(card,message.data,message.catalogue); row.append(card);
    } else if (message.type === 'official') {
      const card = element('div',null,'m3-result'); renderOfficial(card,message.data,message.resource); row.append(card);
    } else if (message.type === 'sources') {
      row.append(element('strong',message.synthetic ? 'Simulation supporting references — not verified fee rules' : 'Official supporting references'));
      renderMetadata(row,message.data);
    } else if (message.type === 'catalogue') {
      row.append(element('strong','Fictional scholarship catalogue'));
      for (const award of message.data.awards) {
        const box=detail(award.name + ' · Fictional award',row);
        renderRules(box,award.conditions);
        box.append(element('p','Stacking restriction: ' + award.stacking.replaceAll('_',' ')));
        for (const benefit of Object.values(award.benefits)) box.append(element('p',benefitText(benefit)));
        const choose=button('Use ' + award.name,'m3-outline-button');
        choose.addEventListener('click',()=>deliver(()=>provider.sendText('Apply ' + award.id),'Apply ' + award.name));
        box.append(choose);
      }
      const references=detail('Information status and references',row); renderMetadata(references,message.data);
    } else if (message.type === 'facts') factsForm(row,message);
    else if (message.type === 'handoff') {
      const link=element('a',message.label,'m3-text-link');
      // A fixed local handoff, never an arbitrary provider-supplied URL.
      if (message.href === '/module3/fees#financial-tools') link.href=message.href;
      row.append(link);
      row.append(element('p','The financial tools have separate consent. Full page navigation resets this conversation.'));
    }
    if (message.actions?.length) {
      const replies=element('div',null,'m3-chat-replies');
      for (const value of message.actions) {
        const item=button(value.label,'m3-chat-reply');
        quickButtons.add(item);
        item.addEventListener('click',()=>deliver(()=>provider.act(value),value.label));
        replies.append(item);
      }
      row.append(replies);
    }
    history.append(row);
  }
  function apply(result) {
    if (!result || result.stale) return;
    if (result.reset) { history.replaceChildren(); quickButtons.clear(); }
    if (result.clearSynthetic) clearSynthetic();
    for (const message of result.messages || []) appendResponse(message);
    syncMode();
    history.scrollTop=history.scrollHeight;
  }
  async function deliver(operation, utterance) {
    const version=++generation;
    // Old quick replies are single-turn controls; they cannot accept a stale offer.
    for (const item of quickButtons) item.disabled=true;
    quickButtons.clear();
    if (utterance) history.append(element('article',utterance,'m3-chat-message m3-chat-user'));
    busy=true; send.disabled=true; input.disabled=true; loading.hidden=false;cancel.hidden=false;
    history.setAttribute('aria-busy','true');
    try {
      const revision=provider.snapshot?.().revision;
      const promise=operation();
      const current=provider.snapshot?.();
      if (current?.revision !== revision || current?.consent === false) clearSynthetic();
      syncMode();
      const result=await promise;
      if (version !== generation) return;
      apply(result);
    } catch {
      if (version === generation) appendResponse({type:'text',text:'The conversation provider could not complete this request. Try your question again or reset the conversation.'});
    } finally {
      if (version === generation) {
        busy=false;send.disabled=false;input.disabled=false;loading.hidden=true;cancel.hidden=true;history.removeAttribute('aria-busy');
        if (!panel.hidden) input.focus();
        history.scrollTop=history.scrollHeight;
      }
    }
  }
  function show() {
    lastFocus=document.activeElement;
    windowControls.open();launcher.hidden=true;launcher.setAttribute('aria-expanded','true');if (!input.disabled) input.focus(); else maximize.focus();
  }
  function hide() {
    windowControls.minimize();launcher.hidden=false;launcher.setAttribute('aria-expanded','false');
    (lastFocus?.isConnected ? lastFocus : launcher).focus();
  }
  launcher.addEventListener('click',show);
  minimize.addEventListener('click',hide);
  panel.addEventListener('keydown',event=>{
    if (event.key==='Escape') {
      event.preventDefault();
      if (windowControls.cancelResize()) return;
      if (windowControls.isMaximized()) windowControls.restore();
      else hide();
    }
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();if (busy || !input.value.trim() || !form.reportValidity()) return;
    const value=input.value.trim();input.value='';deliver(()=>provider.sendText(value),value);
  });
  input.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  reset.addEventListener('click',()=>deliver(()=>provider.reset()));
  withdraw.addEventListener('click',()=>deliver(()=>provider.act({type:'withdraw'}),'Withdraw simulation consent'));
  cancel.addEventListener('click',()=>deliver(()=>provider.cancel(),'Cancel request'));
  apply(provider.start());
  return { provider, destroy() { generation++;windowControls.destroy();provider.cancel();host.replaceChildren();delete host.dataset.m3ChatInitialized; } };
}
