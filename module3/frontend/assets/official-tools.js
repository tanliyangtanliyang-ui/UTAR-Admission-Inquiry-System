import { createFinancialApi } from './api.js';
import { createRequestSlot } from './financial-core.js';
import { element, message, renderOfficial } from './renderers.js';

export function initOfficialInformation(root, { api = createFinancialApi() } = {}) {
  const form=root.querySelector('[data-m3-fee-form]');
  if (!form) return;
  const programme=form.elements.programmeId,category=form.elements.studentCategory,variant=form.elements.studyVariant,intake=form.elements.intakeId;
  const search=form.querySelector('[data-m3-programme-search]'),target=root.querySelector('[data-m3-fee-result]');
  const slot=createRequestSlot(),loadSlot=createRequestSlot();let catalogue=[];
  const allTargets=[target,...root.querySelectorAll('[data-m3-result]')];
  function invalidate(){slot.cancel();for(const t of allTargets){t.replaceChildren();t.hidden=true;t.removeAttribute('aria-busy');}}
  function option(select,value,label){const o=element('option',label);o.value=value;select.append(o);}
  function selectors(){
    const rows=catalogue.filter(r=>r.scope.programmeId===programme.value&&(!category.value||r.scope.studentCategory===category.value));
    variant.replaceChildren();option(variant,'','All published study variants');
    if(api.academicReference){variant.options[0].textContent='General reference / select study mode';for(const id of new Set(rows.flatMap(r=>r.academicOffering?.feeStudyModes||[])))option(variant,id,id.replaceAll('_',' '));variant.required=variant.options.length>2;}
    else for(const [id,label] of new Map(rows.flatMap(r=>[[r.scope.studyVariant,r.scope.studyVariant.replaceAll('_',' ')],...(r.data.studyVariants||[]).map(v=>[v.id,v.label])])).entries())option(variant,id,label);
    intake.replaceChildren();option(intake,'','General reference · intake unconfirmed unless stated');
    for(const [id,label] of new Map(rows.flatMap(r=>(r.data.intakes||[]).map(i=>[i.id,i.label+' · '+i.startsOn]))).entries())option(intake,id,label);
  }
  function programmeOptions(){
    const selected=programme.value;programme.replaceChildren();option(programme,'',api.academicReference?'Select a source-backed programme':'Select a published programme');const term=search.value.trim().toLowerCase();
    const rows=catalogue.filter(r=>[r.data.name,r.data.faculty,r.academicOffering?.displayLabel,r.academicOffering?.qualificationLevel,...(r.data.aliases||[])].filter(Boolean).some(s=>s.toLowerCase().includes(term)));
    for(const [id,label] of new Map(rows.map(r=>[r.scope.programmeId,r.academicOffering?.displayLabel||r.data.name+' · '+r.data.campus])).entries())option(programme,id,label);
    if([...programme.options].some(o=>o.value===selected))programme.value=selected;
    programme.disabled=!catalogue.length;selectors();
  }
  const params=()=>Object.fromEntries([[api.academicReference?'offeringId':'programmeId',api.academicReference?catalogue.find(r=>r.scope.programmeId===programme.value)?.academicOffering?.offeringId:programme.value],['studentCategory',category.value],[api.academicReference?'studyMode':'studyVariant',variant.value],['intakeId',intake.value]].filter(([,v])=>v));
  async function run(resource,destination){
    const ticket=slot.start();message(destination,'Checking source information…',api.academicReference?'Reading academic reference records.':'Checking reviewed published records.','loading');destination.setAttribute('aria-busy','true');
    try{
      const data=await (api.readInformation || api.readOfficial).call(api,'information/'+resource,params(),ticket.signal);if(!ticket.current())return;
      renderOfficial(destination,data,'information/'+resource);
      if(resource==='programme-fees'){
        const grouped=await (api.readInformation || api.readOfficial).call(api,'information/fee-groups',params(),ticket.signal);if(!ticket.current())return;
        if(grouped.status==='available'&&grouped.records.length){const box=element('div',null,'m3-result');renderOfficial(box,grouped,'information/fee-groups');destination.append(box);}
      }
    }catch(error){if(ticket.current())message(destination,'We could not check availability',error.message+' Please retry.','error');}
    finally{if(ticket.current())destination.removeAttribute('aria-busy');}
  }
  search.addEventListener('input',()=>{invalidate();programmeOptions();});
  programme.addEventListener('change',()=>{invalidate();selectors();});category.addEventListener('change',()=>{invalidate();selectors();});
  for(const select of [variant,intake])select.addEventListener('change',invalidate);
  form.addEventListener('submit',event=>{event.preventDefault();if(form.reportValidity())run('programme-fees',target);});
  for(const button of root.querySelectorAll('[data-m3-check]'))button.addEventListener('click',()=>run(button.dataset.m3Check,root.querySelector('[data-m3-result="'+button.dataset.m3Check+'"]')));
  async function load(){
    const ticket=loadSlot.start();search.disabled=true;
    try{const data=await (api.readInformation || api.readOfficial).call(api,'information/programmes',{},ticket.signal);if(!ticket.current())return;catalogue=data.status==='available'?data.records:[];programmeOptions();if(!catalogue.length)renderOfficial(target,data,'information/programmes');
      if(data.classification==='engineering_test_fixture'&&!form.querySelector('[data-m3-fixture-banner]')){const note=element('p','ENGINEERING FIXTURE DEMONSTRATION · Programme records and figures are fictional, not official UTAR information.','m3-simulation-label');note.dataset.m3FixtureBanner='true';form.prepend(note);}
    }
    catch(error){if(ticket.current())message(target,'Programme information unavailable',error.message,'error');}
    finally{if(ticket.current())search.disabled=false;}
  }
  form.querySelector('[data-m3-reload]')?.addEventListener('click',()=>{invalidate();void load();});
  void load();return {reload:load,destroy:()=>{slot.cancel();loadSlot.cancel();}};
}
