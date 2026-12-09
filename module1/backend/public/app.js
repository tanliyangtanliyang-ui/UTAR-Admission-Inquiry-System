import {createSpecializedProviders} from './specialized-providers.mjs';
import {renderHousingComparisonPicker,renderSpecialized} from './specialized-view.mjs';
import {createUniChat,unavailableProvider,createGeneralProvider} from './orchestrator.mjs';
import {createFinancialAdapter} from './financial-adapter.mjs';
import {renderFinancial} from './financial-view.mjs';
import {createFinancialApi} from '/module3/assets/api.js';
import {createAdmissionProvider} from '/module3/assets/admission-provider.js';
const ui=UniChatView.createUi(document),security=UniChatSecurity;
const chatBox=document.getElementById('chat-box'),chatForm=document.getElementById('chat-form'),chatInput=document.getElementById('chat-input'),comparisonPanel=document.getElementById('comparison-panel');
chatInput.setAttribute('aria-label','Ask UniChat');
chatForm.querySelector('button').setAttribute('aria-label','Send message');chatForm.querySelector('button').textContent='Send';
const finance=createFinancialAdapter({makeApi:createFinancialApi,makeProvider:createAdmissionProvider});
const general=createGeneralProvider();
const enabled=await fetch('/api/providers',{cache:'no-store'}).then(r=>r.json()).then(d=>d.enabled).catch(()=>[]);
const specialized=createSpecializedProviders(enabled);
const providers=[general,specialized[0],finance,specialized[1],specialized[2]];
const toolbar=ui.el('div',null,'uc-integration-toolbar');
const status=ui.el('span',null,'uc-owner-status');status.setAttribute('aria-live','polite');toolbar.append(status);
let core,dismissedComparison=null,wasBusy=false,announcedId=null,returnFocus=false;
for(const [caption,method]of [['Cancel','cancel'],['Reset conversation','reset'],['Withdraw simulation','withdraw']]){const b=ui.el('button',caption);b.type='button';b.dataset.control=method;b.addEventListener('click',()=>{chatInput.value='';comparisonPanel.replaceChildren();core[method]()});toolbar.append(b)}
chatBox.parentElement.insertBefore(toolbar,chatBox);chatBox.setAttribute('role','log');chatBox.setAttribute('aria-label','Conversation');chatBox.setAttribute('aria-live','off');
function render(state){
 const oldScroll=chatBox.scrollTop;
 const previousRows=[...chatBox.querySelectorAll('[data-row-id]')];
 const previousIds=new Set(previousRows.map(row=>row.dataset.rowId));
 const firstNewReply=state.rows.find(row=>row.role==='assistant'&&!previousIds.has(String(row.id)));
 const openDetails=new Set(previousRows.flatMap(row=>[...row.querySelectorAll('details')].map((d,i)=>d.open?row.dataset.rowId+':'+i:null).filter(Boolean)));
 const focused=document.activeElement,focusRow=focused?.closest?.('[data-row-id]'),focusIndex=focusRow?[...focusRow.querySelectorAll('button,input,select,textarea,summary,a')].indexOf(focused):-1,focusRowId=focusRow?.dataset.rowId;

 const selectedKey=general.snapshot().selected.join('|');
 const activeComparison=state.owner==='module1'&&selectedKey?state.rows.filter(r=>r.message.type==='general'&&r.message.data.type==='comparison'&&r.message.data.programs.map(p=>p.program_id).join('|')===selectedKey).at(-1):null;
 comparisonPanel.replaceChildren();document.querySelector('.uc-main').dataset.comparisonOpen=String(!!activeComparison&&activeComparison.id!==dismissedComparison);
 toolbar.querySelector('[data-control=cancel]').hidden=!state.busy&&!general.snapshot().pending&&!general.snapshot().discovery?.clarify&&!finance.snapshot()?.budget?.active&&!['module2','module5'].includes(state.owner);
 toolbar.querySelector('[data-control=withdraw]').hidden=state.owner!=='module3'||finance.snapshot()?.consent!==true;
 document.querySelector('.uc-quick-replies').hidden=state.rows.some(r=>r.role==='user');
 chatBox.setAttribute('aria-busy',String(state.busy));status.textContent=state.busy?'UniChat is responding…':'';chatForm.querySelector('button').textContent=state.busy?'Sending…':'Send';
 chatInput.disabled=state.busy;for(const b of chatForm.querySelectorAll('button'))b.disabled=state.busy;
 const latest=Math.max(0,...state.rows.map(r=>r.turn)),fragment=document.createDocumentFragment();
 for(const row of state.rows){
  const m=row.message,content=ui.el('div'),t={owner:state.owner,generation:state.generation},valid=(row.owner===state.owner||m.centralControl===true&&row.owner==='module1'&&m.actions?.every(a=>a.type==='__switch__'))&&row.generation===state.generation&&row.turn===latest&&!state.busy;
  const register=action=>valid?core.registerAction(action,t):null;
  const formId=valid?core.registerForm(t):null;
  const dispatch=action=>formId?core.act(formId,action):Promise.resolve({stale:true});
  if(row.role==='user')content.textContent=m.text;
  else if(m.type==='general'){
   content.append(ui.reply(m.data,{showDetails:id=>dispatch({type:'viewProgramme',id})}));
   if(m.data.comparisonGroups?.length===2&&m.data.comparisonGroups.every(g=>g.choices.length)){
    const form=ui.el('form',null,'uc-exact-comparison');const selectors=[];
    for(const [index,caption]of ['First programme','Second programme'].entries()){
     const lab=ui.el('label',caption),sel=ui.el('select');sel.setAttribute('aria-label',caption);const empty=ui.el('option','Choose a programme offering');empty.value='';sel.append(empty);
     for(const p of m.data.comparisonGroups[index].choices){const o=ui.el('option',[p.program_name,p.campus,p.variant].filter(Boolean).join(' · '));o.value=p.program_id;sel.append(o)}
     if(m.data.comparisonGroups[index].choices.length===1){const fixed=m.data.comparisonGroups[index].choices[0];sel.value=fixed.program_id;sel.hidden=true;lab.append(ui.el('p',[fixed.program_name,fixed.campus,fixed.variant].filter(Boolean).join(' · ')))}lab.append(sel);form.append(lab);selectors.push(sel);
    }
    const submit=ui.el('button','Compare selected programmes');submit.type='submit';form.append(submit);
    form.addEventListener('submit',e=>{e.preventDefault();const ids=selectors.map(x=>x.value);if(ids.every(Boolean)&&ids[0]!==ids[1])dispatch({type:'compareProgrammes',programIds:ids});});content.append(form);
   }
   if(m.data.type==='comparison'){if(activeComparison?.id===row.id&&row.id!==dismissedComparison)comparisonPanel.replaceChildren(ui.comparison(m.data.programs));const inline=ui.el('div',null,'uc-inline-comparison');inline.append(ui.comparison(m.data.programs));content.append(inline);}
  }else if(m.type==='specialized'){renderSpecialized(content,m,ui,dispatch);
  }else if(row.owner==='module3'&&m.type!=='mixed'){
   content.className='uc-financial';
   renderFinancial(content,m,{dispatch,sendText:text=>core.isCurrent(t)&&core.sendText(text),recordPresented:(...args)=>core.isCurrent(t)&&finance.recordPresented(...args),isBusy:()=>core.snapshot().busy});
  }else content.append(ui.el('p',m.text||''));
  if(m.type==='mixed'){
   for(const [name,module]of [['Handle financial topic','module3'],['Switch to general','module1']]){const b=ui.el('button',name);b.type='button';b.addEventListener('click',()=>core.chooseMixed(module));content.append(b)}
  }
  const actionHost=row.owner==='module2'&&(m.actions||[]).length?ui.el('div',null,'uc-admission-actions'):content;
  for(const action of m.actions||[]){
   if(action.type==='chooseHousingComparison'){
    if(!m.data?.housingDirectory)actionHost.append(renderHousingComparisonPicker(action,ui,dispatch));
    continue;
   }
   const b=ui.el('button',action.label||'Continue','uc-domain-action');b.type='button';const id=register(action);b.disabled=!id;b.addEventListener('click',()=>id&&core.act(id));
   actionHost.append(b);
  }
  if(actionHost!==content)content.append(actionHost);
  if(!valid)for(const n of content.querySelectorAll('button,input,select:not([data-local-filter]),textarea'))n.disabled=true;
  const node=ui.message(content,row.role==='user'?'user':'bot',row.createdAt);node.dataset.owner=row.owner;node.dataset.rowId=String(row.id);fragment.append(node);
 }
 chatBox.replaceChildren(fragment);
 for(const row of chatBox.querySelectorAll('[data-row-id]'))for(const [i,d]of [...row.querySelectorAll('details')].entries())if(openDetails.has(row.dataset.rowId+':'+i))d.open=true;
 const reply=firstNewReply&&chatBox.querySelector('[data-row-id="'+firstNewReply.id+'"]');
 if(reply){
  const topInset=parseFloat(getComputedStyle(chatBox).paddingTop)||0;
  chatBox.scrollTop+=reply.getBoundingClientRect().top-chatBox.getBoundingClientRect().top-chatBox.clientTop-topInset;
 }else chatBox.scrollTop=oldScroll;
 const jump=document.getElementById('uc-jump');jump.hidden=chatBox.scrollHeight-chatBox.scrollTop-chatBox.clientHeight<80;jump.onclick=()=>{chatBox.scrollTop=chatBox.scrollHeight;jump.hidden=true};
 const last=state.rows.at(-1);if(!state.busy&&last?.id!==announcedId){document.getElementById('uc-announcement').textContent=ui.announcement(state,last);announcedId=last?.id}
 if(!state.busy&&focusRowId){const row=[...chatBox.querySelectorAll('[data-row-id]')].find(x=>x.dataset.rowId===focusRowId),target=row?.querySelectorAll('button,input,select,textarea,summary,a')[focusIndex];if(target&&!target.disabled)target.focus({preventScroll:true});else if(returnFocus)chatInput.focus({preventScroll:true})}
 if(wasBusy&&!state.busy&&returnFocus){chatInput.focus({preventScroll:true});returnFocus=false}wasBusy=state.busy;

}
core=createUniChat({providers,security,onChange:render});

chatForm.addEventListener('submit',e=>{e.preventDefault();if(core.snapshot().busy)return;const t=chatInput.value;if(!t.trim())return;returnFocus=true;chatInput.value='';chatInput.style.height='';core.sendText(t)});
chatInput.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!core.snapshot().busy)chatForm.requestSubmit()}});
chatInput.addEventListener('input',()=>{chatInput.style.height='auto';chatInput.style.height=Math.min(chatInput.scrollHeight,144)+'px'});
chatBox.addEventListener('click',e=>{if(e.target.closest('button'))returnFocus=true},true);
chatBox.addEventListener('scroll',()=>{document.getElementById('uc-jump').hidden=chatBox.scrollHeight-chatBox.scrollTop-chatBox.clientHeight<80},{passive:true});
const quickMessages={'Bachelor in FICT':'Show Bachelor programmes in FICT','Compare CS vs SE':'Compare Computer Science and Software Engineering','Master programmes':'Show Master programmes','Scholarships':'What scholarships are available?','Admission requirements':'What are the entry requirements?','Campus facilities':'What campus facilities are available?'};
document.querySelectorAll('.quick-btn').forEach(b=>b.addEventListener('click',()=>{const text=b.textContent.replace(/[\uE000-\uF8FF]/g,'').trim();core.sendText(quickMessages[text]||text)}));
document.getElementById('clear-compare').addEventListener('click',()=>{const rows=core.snapshot().rows;dismissedComparison=[...rows].reverse().find(r=>r.message.type==='general'&&r.message.data.type==='comparison')?.id;comparisonPanel.replaceChildren();document.querySelector('.uc-main').dataset.comparisonOpen='false'});
window.addEventListener('pagehide',()=>{core.dispose();chatBox.replaceChildren();comparisonPanel.replaceChildren();chatInput.value=''});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
core.start();

// Acceptance diagnostic exposes only storage entry counts, never contents.
if(true){const observe=()=>{document.documentElement.dataset.acceptanceStorage=JSON.stringify({local:localStorage.length,session:sessionStorage.length})};new MutationObserver(observe).observe(chatBox,{childList:true,subtree:true});observe();}
