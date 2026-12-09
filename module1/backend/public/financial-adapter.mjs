import {normalizeReferences,planTurn,acceptsDomain,redirectMessage,financialSpeechAct} from './orchestrator.mjs';
// Module3 domain provider and API remain unchanged. Each financial visit owns fresh instances.
export function createFinancialAdapter({makeApi,makeProvider,fetcher=globalThis.fetch}){
 let epoch=0,session,consentChain=Promise.resolve();
 function createSession(){
  const mine=epoch,base=makeApi('/api/module3',{academicReference:true}),stop=new AbortController();
  let wanted=false,version=0,lease=Promise.resolve();
  const api={...base};
  api.setSimulationConsent=accepted=>{
   const yes=accepted===true;if(yes&&mine!==epoch)return;
   base.setSimulationConsent(yes);if(wanted===yes)return;
   wanted=yes;const revision=++version;
   lease=consentChain.catch(()=>{}).then(async()=>{
    if(yes&&(revision!==version||mine!==epoch))return;
    const r=await fetcher('/api/module3/consent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accepted:yes,...(yes?{programmeId:'utar-ise-kampar'}:{})}),cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(5000)});
    if(!r.ok)throw Error('Simulation consent unavailable');
   });consentChain=lease.catch(()=>{});lease.catch(()=>{if(revision===version)base.setSimulationConsent(false)});
  };
  const positions={readCapabilities:0,readInformation:2,readOfficial:2,readSimulation:2,writeSimulation:2,planBudget:1,planPostgraduateBudget:1};
  for(const [key,pos]of Object.entries(positions))api[key]=async(...args)=>{
   if(mine!==epoch||stop.signal.aborted)throw Error('Retired financial session');
   if(['readSimulation','writeSimulation'].includes(key)){await lease;if(!wanted||mine!==epoch)throw Error('Simulation consent required');}
   args[pos]=AbortSignal.any([stop.signal,...(args[pos]?[args[pos]]:[])]);
   const result=await base[key](...args);
   if(mine!==epoch||stop.signal.aborted)throw Error('Retired financial response');
   return result;
  };
  const provider=makeProvider({api});
  return{provider,api,retire(){stop.abort();provider.reset();api.setSimulationConsent(false);return lease.catch(()=>{})}};
 }
 session=createSession();
 const reset=async()=>{discovery=null;lastPending=null;lastPublic=null;awaitingFeeCategory=false;visited=false;const old=session;epoch++;const done=old.retire();session=createSession();await done};


 function present(result){
  const list=result?.messages||[],funding=list.find(m=>m.type==='official'&&m.data?.classification==='academic_reference_information'&&/information\/(?:scholarships|financial-assistance)$/.test(m.resource));
  if(!funding||list.some(m=>!['text','official'].includes(m.type)))return result;
  const texts=list.filter(m=>m.type==='text').map(m=>m.text).filter(Boolean),actions=list.flatMap(m=>m.actions||[]);
  return{...result,messages:[{...funding,supportingText:[...new Set(texts)],actions}]};
 }

 let hints={},discovery=null,visited=false,lastPending=null,awaitingFeeCategory=false,lastPublic=null;
 function pendingPacket(result){const ctx=session.provider.snapshot?.()?.officialContext||{};const candidates=(result?.messages||[]).flatMap(m=>[m.programme,...(m.data?.presentationProgrammes||[])]).filter(Boolean);const row=candidates.find(r=>ctx.offeringId&&r.data&&r.academicOffering?.offeringId===ctx.offeringId);if(row)lastPublic={name:row.data.name,campus:row.data.campus,offeringId:row.academicOffering.offeringId,qualificationLevel:row.academicOffering.qualificationLevel,variant:row.academicOffering.deliveryVariant};else if(ctx.offeringId&&ctx.offeringId!==lastPublic?.offeringId)lastPublic=null;lastPending=(result?.messages||[]).some(m=>m.type==='budgetReview'||m.actions?.some(a=>['informationAccept','accept','budgetConfirm'].includes(a.type)))?result:null;return result}
 const compactPending=()=>lastPending?{messages:lastPending.messages.filter(m=>m.type==='budgetReview'||m.type==='text'&&m.actions?.length)}:null;
 const resumePending=()=>discovery?discoveryPrompt():compactPending();
 const packet=(text,actions=[])=>({outcome:'clarification',messages:[{type:'text',text,actions}]});
 const choice=(field,value,label=value)=>({type:'scholarshipDiscover',field,value,label});
 function discoveryPrompt(){
  if(!discovery.level)return packet('What level are you planning to study? You can also browse general scholarship references.',[choice('level','undergraduate','Bachelor degree'),choice('level','postgraduate','Postgraduate'),choice('level','foundation','Foundation'),choice('browse','yes','Browse general references')]);
  if(!discovery.category)return packet('Are you a Malaysian or international student? This only helps narrow reference information; it does not confirm eligibility.',[choice('category','Malaysian'),choice('category','international','International'),choice('browse','yes','Browse without a profile')]);
  return packet('Which qualification are you applying with? You can skip this and view reference options.',[...['STPM','UEC','Foundation','Diploma','A Level'].map(x=>choice('qualification',x)),choice('finish','yes','Show reference options')]);
 }
 async function finishDiscovery(){
  const callEpoch=epoch,d=discovery;discovery=null;visited=true;
  const result=await session.provider.sendText('What scholarships are available for '+[d?.category,d?.level,'students'].filter(Boolean).join(' ')+'?');
  if(callEpoch!==epoch)return{stale:true,messages:[]};return present({...result,outcome:'supported',messages:[{type:'text',text:d?.category?'These references may be relevant to that study level and category. Your qualification still needs to be checked against each scheme; eligibility is not confirmed.':'Here are general reference options; no eligibility has been assessed.'},...(result.messages||[])]});
 }
 async function send(text,options={}){text=normalizeReferences(text);
  const callEpoch=epoch,plan=planTurn(text),snap=session.provider.snapshot?.()||{};
  // Alias funding mechanisms without manufacturing award conditions.
  text=text.replace(/\bbursar(?:y|ies)\b/gi,'scholarship').replace(/\bfinancial aid\b/gi,'financial assistance');
  const contextualFee=/fees?|tuition|how much|cost/i.test(text)&&!/afford|budget|monthly|expenses|simulation|trimester|semester|course fees/i.test(text);
  if(contextualFee&&/\b(?:both|each|their|these programmes|those programmes)\b/i.test(text)&&hints.displayed?.length===2){
   const refs=await session.api.readInformation('information/programmes',{});if(callEpoch!==epoch)return{stale:true,messages:[]};
   const rows=hints.displayed.map(p=>refs.records?.find(r=>r.academicOffering?.offeringId===p.offeringId));
   if(rows.some(r=>!r))return packet('Please select two exact offerings with retained fee references before comparing. No programme has been substituted.');
   const names=rows.map((r,i)=>r.data.name+(hints.displayed[i].variant==='2u2i'?' 2u2i':hints.displayed[i].variant==='conventional'&&/software engineering/i.test(r.data.name)?' conventional':''));
   text='Compare programme fees for '+names.join(' and ')+(/international/i.test(text)?' for international students':/malaysian/i.test(text)?' for Malaysian students':'');
  }else if(contextualFee&&hints.programme?.offeringId&&!/\b(?:compare|computer science|software engineering|information systems|master|bachelor|foundation|ise|cs|se)\b/i.test(text)){
   const refs=await session.api.readInformation('information/programmes',{});if(callEpoch!==epoch)return{stale:true,messages:[]};const row=refs.records?.find(r=>r.academicOffering?.offeringId===hints.programme.offeringId);
   if(row){if(snap.officialContext?.offeringId!==hints.programme.offeringId)await session.provider.act({type:'officialSet',field:'programmeId',value:row.scope.programmeId});text=row.data.name+' '+text;}
  }
  const speech=financialSpeechAct(text,{hasContext:visited||!!snap.budget?.active||!!snap.officialContext?.offeringId});
  let namedFunding=false;
  if(speech.kind==='information'&&!snap.budget?.active&&/scholarship|grant|assistance|loan/i.test(text)){const refs=await session.api.readInformation('information/scholarships',{});if(callEpoch!==epoch)return{stale:true,messages:[]};const normal=v=>String(v).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();namedFunding=(refs.records||[]).some(r=>{const name=normal((r.data.title||r.data.name||'').replace(/\([^)]*\)/g,''));return name.length>15&&normal(text).includes(name)});}
  if(['information','clarification'].includes(speech.kind)&&!namedFunding){
   const response=packet(speech.text);
   // The core expires rendered action tokens on every turn. Re-present the
   // same revision-bound review, without asking the provider to revise it.
   const review=lastPending?.messages?.find(m=>m.type==='budgetReview');
   if(review){
    const valid=snap.budget?.status==='review'&&review.actions?.every(a=>a.budgetId===snap.budget.budgetId&&a.revision===snap.budget.revision);
    if(valid)response.messages.push(review);
    else response.messages.push({type:'text',text:'The previous review controls are no longer current. Request a fresh review before confirming.'});
   }
   return response;
  }

  if(/\b(?:what if|could i|can i)\b.*\b(?:increase|change|adjust|raise)\b.*\b(?:later|afterwards|afterward)\b/i.test(text)&&!/\d/.test(text))return packet('Yes. You can revise your planning assumptions later. Each change is reviewed and explicitly confirmed before recalculation; nothing has changed yet.');
  if(/\bpersonal (?:study )?plan(?:ning)?(?: draft)?\b/i.test(text)&&!/\bbudget\b/i.test(text))text='Start a study budget plan. '+text;
  if(/\bplan\b/i.test(text)&&/overall.*(?:study|expenses)|study expenses/i.test(text)&&!/\d/.test(text))text='Start a study budget plan';
  if(hints.programme?.offeringId&&/\b(?:first|second|third|fourth|fifth|sixth) (?:one|course|degree|option|programme)|\b(?:its|that course|that programme|that degree|other option|previous recommendation)\b/i.test(text)){const data=await session.api.readInformation('information/programmes',{});if(callEpoch!==epoch)return{stale:true,messages:[]};const row=data.records?.find(r=>r.academicOffering?.offeringId===hints.programme.offeringId);if(!row)return packet('I could not join that exact offering to a fee reference. Please confirm its programme, campus and pathway.');if(snap.officialContext?.offeringId!==hints.programme.offeringId)await session.provider.act({type:'officialSet',field:'programmeId',value:row.scope.programmeId});text=text.replace(/\b(?:the )?(?:first|second|third|fourth|fifth|sixth) (?:one|course|degree|option|programme)\b|\bits\b|\bthat (?:course|programme|degree)\b|\b(?:the )?(?:other option|previous recommendation)\b/gi,row.data.name+' at '+(row.data.campus||hints.campus)+(hints.programme.variant&&hints.programme.variant!=='conventional'?' '+hints.programme.variant:'')+(['full time','part time'].includes(hints.programme.studyMode)&&!/part[- ]time|full[- ]time/i.test(text)?' '+hints.programme.studyMode:''));if(callEpoch!==epoch)return{stale:true,messages:[]};}
  const category=/\bmalaysian\b/i.test(text)?'Malaysian':/\binternational\b/i.test(text)?'international':null;
  const planning=/\b(?:afford|plan(?:ning)?|budgets?|monthly|per month|additional expenses?|hypothetical)\b/i.test(text),excludedAward=/\b(?:no|without|exclude|not using)\s+(?:a\s+|any\s+)?scholarships?\b/i.test(text);
  if(!planning&&!excludedAward&&/scholarships?/i.test(text)&&(awaitingFeeCategory&&category||/fees?|tuition|cost/i.test(text))){const result=await session.provider.sendText((category||'')+' programme fees');if(callEpoch!==epoch)return{stale:true,messages:[]};const current=session.provider.snapshot?.()||{};if(!current.officialContext?.studentCategory){awaitingFeeCategory=true;return pendingPacket(present(result))}awaitingFeeCategory=false;discovery={level:hints.qualificationLevel||current.referenceContext?.profile?.fields?.qualificationLevel?.value||null,category:current.officialContext.studentCategory};return{messages:[...(result.messages||[]).filter(m=>m.type==='official'),...discoveryPrompt().messages]};}
  if(plan.acknowledgement||/^(?:yes(?:,? please)?|ok(?:ay)?(?: sure)?|sure|i agree|hmm)[.!? ]*$/i.test(text)){if(discovery)return discoveryPrompt();return{messages:[{type:'text',text:'Please use the explicit confirmation controls below when a review is pending. A casual acknowledgement does not authorize a simulation or financial plan.'},...(compactPending()?.messages||[])]}}
  if(!discovery&&(plan.kind!=='continuation'&&(plan.kind!=='domain'||plan.domain!=='module3')||plan.kind==='continuation'&&!acceptsDomain('module3',text,visited||!!snap.budget?.active||!!snap.context?.programmeId)))return{outcome:'topic_mismatch',messages:[{type:'text',text:redirectMessage}]};
  if(discovery){
   if(/browse|skip|general references/i.test(text))return finishDiscovery();
   if(/bachelor|undergrad/i.test(text))discovery.level='undergraduate';else if(/postgrad|master|phd/i.test(text))discovery.level='postgraduate';else if(/foundation/i.test(text)&&!discovery.level)discovery.level='foundation';
   if(/malaysian|local|domestic/i.test(text))discovery.category='Malaysian';else if(/international|foreign/i.test(text))discovery.category='international';
   const q=text.match(/stpm|uec|foundation|diploma|a.level/i)?.[0];if(discovery.level&&discovery.category&&q){discovery.qualification=q;return finishDiscovery()}
   // A clear new financial task exits discovery without forwarding the profile.
   if(/fees?|budget|loans?|tuition|simulation/i.test(text)&&!/(?:scholarship)/i.test(text))discovery=null;else return discoveryPrompt();
  }
  if(/scholarships?/i.test(text)&&/\b(?:for me|can i|my options|i apply|eligible|fit me|suit me|suited to me|relevant to me)\b/i.test(text)&&!snap.consent&&!snap.budget?.active&&!/\b(?:afford|budget|expenses?|monthly|per month|hypothetical|no scholarship)\b/i.test(text)){
   discovery={level:hints.qualificationLevel||snap.referenceContext?.profile?.fields?.qualificationLevel?.value||null,category:/malaysian/i.test(text)?'Malaysian':/international/i.test(text)?'international':snap.officialContext?.studentCategory||null};return discoveryPrompt();
  }
  // Clause punctuation is syntax, not an amount change: preserve grouped thousands.
  if(planning)text=text.replace(/(\d),(?=\s*[a-z])/gi,'$1;');
  visited=true;const result=await session.provider.sendText(text);
  if(callEpoch!==epoch)return{stale:true,messages:[]};
  if(/fees?|tuition|cost|how much/i.test(text))awaitingFeeCategory=!session.provider.snapshot?.()?.officialContext?.studentCategory;
  if(!result||!Array.isArray(result.messages))throw Error('Invalid financial response');
  return pendingPacket(present({...result,outcome:'supported'}));
 }
 async function action(a){
  if(a.type==='scholarshipDiscover'){
   if(!discovery)return packet('That discovery step has expired. Ask for scholarship options again.');
   if(['browse','finish'].includes(a.field))return finishDiscovery();
   const allowed={level:['undergraduate','postgraduate','foundation'],category:['Malaysian','international'],qualification:['STPM','UEC','Foundation','Diploma','A Level']};
   if(!allowed[a.field]?.includes(a.value))return packet('Please choose one of the displayed profile options.');
   discovery[a.field]=a.value;return a.field==='qualification'?finishDiscovery():discoveryPrompt();
  }
  visited=true;const callEpoch=epoch,result=await session.provider.act(a);if(callEpoch!==epoch)return{stale:true,messages:[]};return pendingPacket(present(result));
 }
 return{id:'module3',publicHints:()=>lastPublic?{programme:{...lastPublic},campus:lastPublic.campus,qualificationLevel:lastPublic.qualificationLevel}:{},resumePending,label:'Financial assistant',available:true,expectedResponse:()=>discovery?{accepts:t=>/^(?:bachelor(?:'?s)?(?: degree)?|undergraduate|postgraduate|master(?:'?s)?|foundation|malaysian|international|stpm|uec|diploma|a.level|skip|browse)(?:[.!? ]*)$/i.test(t)}:null,setHints:h=>{hints={...h}},start:()=>{visited=true;return session.provider.start()},sendText:send,act:action,snapshot:()=>session.provider.snapshot(),recordPresented:(...a)=>session.provider.recordPresented?.(...a),reset,cancel:reset,dispose:reset};
}
