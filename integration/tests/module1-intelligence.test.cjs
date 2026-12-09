'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createProgramService}=require('../../module1/backend/services/ProgramService');
const {createModuleRouter}=require('../../module1/backend/services/ModuleRouter');
const {comparisonLegs,resolve}=require('../../module1/backend/services/advisory-resolution.cjs');
const {createCatalogueAdapter}=require('../advisory-catalogue.cjs');

const router=()=>createModuleRouter(createProgramService(createCatalogueAdapter()));
const catalogue=createCatalogueAdapter().readProgrammes();
const intent=(name='compare_programs',entities=[])=>({intent:{name,confidence:0.99},entities});
const entity=(text,value)=>({entity:'program_name',value,start:text.indexOf(value),end:text.indexOf(value)+value.length});

test('natural comparison phrasing resolves two explicitly named programmes across faculties',async()=>{
 const text='Can I compare Bachelor of Computer Science and conventional Bachelor of Software Engineering?';
 const result=await router().route(intent(),text,{discovery:{version:2,faculty:'FICT'}});
 assert.equal(result.type,'comparison');
 assert.deepEqual(result.programs.map(p=>p.program_name),['Bachelor of Computer Science (Honours)','Bachelor of Software Engineering (Honours)']);
 assert.notEqual(result.programs[0].faculty_code,result.programs[1].faculty_code);
});

test('programme short names compare titles with Engineering and Technology degree prefixes',async()=>{
 const text='Compare Industrial Engineering vs Construction Management';
 const result=await router().route(intent(),text);
 assert.equal(result.type,'comparison');
 assert.deepEqual(result.programs.map(p=>p.program_name),[
  'Bachelor of Engineering (Honours) Industrial Engineering',
  'Bachelor of Technology (Honours) Construction Management'
 ]);
});

test('ampersand comparisons open offering choices instead of returning a programme search',async()=>{
 const text='Compare Chemical Engineering & Construction Management';
 assert.deepEqual(comparisonLegs(text),['Chemical Engineering','Construction Management']);
 const result=await router().route(intent(),text);
 assert.equal(result.type,'clarification');
 assert.equal(result.reason,'comparison_selection');
 assert.equal(result.comparisonGroups[0].choices.length,2);
 assert.equal(result.comparisonGroups[1].choices.length,1);
});

test('general chat sends ampersand comparisons through comparison resolution',async()=>{
 const chemical=catalogue.filter(row=>row.program_name.toLowerCase().includes('chemical engineering'));
 const construction=catalogue.filter(row=>row.program_name.toLowerCase().includes('construction management'));
 let request;
 const {createGeneralProvider}=await import('../../module1/backend/public/general-conversation.mjs');
 const provider=createGeneralProvider({fetchImpl:async(url,options)=>{
  request={url,body:JSON.parse(options.body)};
  return{ok:true,json:async()=>({type:'clarification',comparisonGroups:[
   {label:'Chemical Engineering',choices:chemical},
   {label:'Construction Management',choices:construction}
  ]})};
 }});
 const result=await provider.sendText('Compare Chemical Engineering & Construction Management');
 assert.equal(request.url,'/api/chat');
 assert.equal(request.body.resolvedRequest.act,'compare');
 assert.equal(result.messages[0].data.type,'clarification');
 assert.equal(result.messages[0].data.comparisonGroups[0].choices.length,2);
});

test('student grant queries are routed to the financial assistant',async()=>{
 const {planTurn}=await import('../../module1/backend/public/orchestrator.mjs');
 assert.deepEqual(planTurn('student grant'),{kind:'domain',domain:'module3',domains:['module3']});
});

test('all retained programme titles and common specialization names resolve to their catalogue entries',()=>{
 for(const row of catalogue)assert(resolve(catalogue,row.program_name).some(match=>match.program_id===row.program_id),row.program_name);
 const aliases=[
  ['Industrial Engineering','Bachelor of Engineering (Honours) Industrial Engineering'],
  ['Construction Management','Bachelor of Technology (Honours) Construction Management'],
  ['Electronic Systems','Bachelor of Technology (Honours) in Electronic Systems'],
  ['Industrial Management','Bachelor of Technology (Honours) in Industrial Management'],
  ['Computer Engineering','Bachelor of Information Technology (Honours) (Computer Engineering)'],
  ['Industrial Intelligent Systems','Bachelor of Information Technology (Honours) (Industrial Intelligent Systems)'],
  ['Guidance and Counselling','Bachelor of Social Science (Honours) Guidance and Counselling'],
  ['Teaching English as a Second Language','Bachelor of Education in Teaching English as a Second Language (TESL) with Honours'],
  ['MBBS','Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.)']
 ];
 for(const [alias,title] of aliases)assert(resolve(catalogue,alias).some(match=>match.program_name===title),alias);
});

test('comparison intent can use validated programme entities when wording is not covered by the parser',async()=>{
 const text='Show the differences in outcomes between Bachelor of Computer Science and conventional Bachelor of Software Engineering.';
 const entities=[entity(text,'Bachelor of Computer Science'),entity(text,'conventional Bachelor of Software Engineering')];
 const result=await router().route(intent('compare_programs',entities),text);
 assert.equal(result.type,'comparison');
 assert.deepEqual(result.programs.map(p=>p.program_name),['Bachelor of Computer Science (Honours)','Bachelor of Software Engineering (Honours)']);
});

test('programme entities keep conjunctions inside programme titles intact',async()=>{
 const text='Compare Guidance and Counselling and Industrial Engineering';
 const entities=[entity(text,'Guidance and Counselling'),entity(text,'Industrial Engineering')];
 const result=await router().route(intent('compare_programs',entities),text);
 assert.equal(result.type,'comparison');
 assert.deepEqual(result.programs.map(p=>p.program_name),[
  'Bachelor of Social Science (Honours) Guidance and Counselling',
  'Bachelor of Engineering (Honours) Industrial Engineering'
 ]);
});

test('unmatched programme names are not silently replaced during comparison',async()=>{
 const text='Compare Bachelor of Quantum Astronomy and conventional Bachelor of Software Engineering.';
 const result=await router().route(intent('compare_programs',[entity(text,'Bachelor of Quantum Astronomy'),entity(text,'conventional Bachelor of Software Engineering')]),text);
 assert.equal(result.type,'clarification');
 assert.equal(result.reason,'unknown_comparison_programme');
 assert.match(result.reply,/could not identify Bachelor of Quantum Astronomy/);
});

test('incomplete comparisons clarify and unrelated questions stay out of scope',async()=>{
 const missing=await router().route(intent(), 'Can you compare some computing programmes?');
 assert.equal(missing.type,'clarification');
 assert.equal(missing.reason,'comparison_needs_two_programmes');
 const finance=await router().route(intent('ask_fees_scholarships'), 'Compare the scholarships available for Computer Science and Software Engineering.');
 assert.equal(finance.type,'module_handoff');
 assert.equal(finance.handoff.moduleId,'module3');
 const admissionText='How do I apply for Bachelor of Computer Science?';
 const admission=await router().route(intent('ask_admission_requirements',[entity(admissionText,'Bachelor of Computer Science')]), admissionText);
 assert.equal(admission.type,'module_handoff');
 assert.equal(admission.handoff.moduleId,'module2');
 const unrelated=await router().route(intent('ask_fees_scholarships'), 'What is the weather today?');
 assert.equal(unrelated.reason,'unsupported_semantics');
 assert.match(unrelated.reply,/UTAR admission-related inquiries/);
 const misclassified=await router().route(intent('compare_programs'), 'What is the weather today?');
 assert.equal(misclassified.reason,'unsupported_semantics');
 assert.match(misclassified.reply,/UTAR admission-related inquiries/);
});

test('comparison parser handles request and side-by-side paraphrases',()=>{
 assert.deepEqual(comparisonLegs('I want to compare Computer Science and Software Engineering.'),['Computer Science','Software Engineering']);
 assert.deepEqual(comparisonLegs('Compare Chemical Engineering & Construction Management'),['Chemical Engineering','Construction Management']);
 assert.deepEqual(comparisonLegs('Put Computer Science and Software Engineering side by side.'),['Computer Science','Software Engineering']);
});

test('entering foundation or Centre for Foundation Studies surfaces CFS programmes',async()=>{
 const {planTurn,acceptsDomain}=await import('../../module1/backend/public/orchestrator.mjs');
 assert.deepEqual(planTurn('foundation'),{kind:'domain',domain:'module1',domains:['module1']});
 assert.equal(acceptsDomain('module1','foundation',false),true);
 assert.deepEqual(planTurn('Centre for Foundation Studies'),{kind:'domain',domain:'module1',domains:['module1']});
 const res=await router().route(intent('nlu_fallback'),'foundation');
 assert.equal(res.type,'program_list');
 assert.equal(res.programs.length,4);
 assert(res.programs.every(p=>/Centre for Foundation Studies/i.test(p.faculty)&&p.faculty_code==='CFS'));
 const {interpret,applyOperations,emptyConversation,rankProgrammes}=await import('../../module1/backend/public/conversation-state.mjs');
 const d=interpret('Centre for Foundation Studies');
 const ranked=rankProgrammes(catalogue,applyOperations(emptyConversation(),d.operations));
 assert.equal(ranked.length,4);
});

test('admission process and application process route to module2 without stealing module3 processing queries',async()=>{
 const {planTurn,acceptsDomain}=await import('../../module1/backend/public/orchestrator.mjs');
 for(const q of ['admission process','What is the admission process?','application process']){
  assert.deepEqual(planTurn(q),{kind:'domain',domain:'module2',domains:['module2']});
  assert.equal(acceptsDomain('module2',q,true),true);
 }
 assert.deepEqual(planTurn('transfer processing fee'),{kind:'domain',domain:'module3',domains:['module3']});
 const {classify,chat}=await import('../../module2/runtime/dialogue.mjs');
 const [intent]=classify('admission process');
 assert.equal(intent,'application_steps');
 const reply=await chat({sender:'adm-test-process',message:'admission process'});
 assert.equal(reply.slot,'citizenship');
});
