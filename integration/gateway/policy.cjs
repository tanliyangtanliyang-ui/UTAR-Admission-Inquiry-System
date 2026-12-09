'use strict';
const H=require('../lib/http.cjs');
const Demo=require('./demo-policy.cjs'),Ready=require('./readiness.cjs');
const refs=['programmes','programme-fees','fee-groups','scholarships','financial-assistance','curriculum-summaries'];
const selectors=['mode','programmeId','programmeIdentityId','offeringId','campus','qualificationLevel','deliveryVariant','studyMode','studentCategory','studyVariant','intakeId','search'];
const budgets=['mode','offeringId','studentCategory','planningMonths','monthlyLivingExpenses','additionalExpenses','personalBudget','hypotheticalScholarship','hypotheticalLoan'];
const routes=new Map([['/api/chat',{method:'POST',module:'module1',path:'/api/chat',kind:'module1'}],['/api/programs/compare',{method:'POST',module:'module1',path:'/api/programs/compare',kind:'module1'}],['/api/module1/health',{method:'GET',module:'module1',path:'/api/health',kind:'module1-health'}],['/api/module3/health',{method:'GET',module:'module3',path:'/api/module3/health',kind:'health'}],['/api/module3/capabilities',{method:'GET',module:'module3',path:'/api/module3/capabilities',kind:'capabilities'}]]);
for(const r of refs)routes.set('/api/module3/reference/'+r,{method:'GET',module:'module3',path:'/api/module3/reference/'+r,kind:'reference'});
routes.set('/api/module3/reference/planning-capabilities',{method:'GET',module:'module3',path:'/api/module3/reference/planning-capabilities',kind:'planning'});
for(const p of ['programme-budget','postgraduate-budget'])routes.set('/api/module3/reference/'+p,{method:'POST',module:'module3',path:'/api/module3/reference/'+p,kind:'budget'});
function routeRequest(method,url){
 const t=H.target(url);
 if(/^\/api\/module[245](?:\/|$)/.test(t.path)){const r=Demo.route(method,t);return Ready.enabled().includes(r.module)?r:{...r,deferred:true};}
 const r=routes.get(t.path);if(!r)H.fail(404,'NOT_FOUND');if(method!==r.method)H.fail(405,'METHOD_NOT_ALLOWED');
 if((r.kind==='simulation'&&t.query.mode==='official'&&r.path==='/api/module3/scholarships')||r.kind==='public-unavailable'){if(t.query.mode!=='official'||t.query.programmeId!=='utar-ise-kampar')H.fail(400,'OFFICIAL_CLAIMS_UNAVAILABLE');try{V.query(t.query,['studentCategory'])}catch{H.fail(400,'INVALID_QUERY')}return{...r,kind:'public-unavailable',query:t.query,search:t.search};}
 if(r.kind==='simulation'){if(r.method==='GET')validateSimulation(t.query,r,true);else if(Object.keys(t.query).length)H.fail(400,'INVALID_QUERY');return{...r,query:t.query,search:t.search};}
 const q=t.query,allowed=r.kind==='reference'?selectors:r.kind==='planning'?['mode','offeringId']:[];
 if(Object.keys(q).some(k=>!allowed.includes(k)))H.fail(400,'INVALID_QUERY');
 if(['reference','planning'].includes(r.kind)){
  if(q.mode!=='academic_reference')H.fail(400,'ACADEMIC_REFERENCE_REQUIRED');
  for(const v of Object.values(q))if(!v.trim()||v.length>120)H.fail(400,'INVALID_QUERY');
  for(const [key,values]of Object.entries({studentCategory:['Malaysian','international'],campus:['Kampar','Sungai Long'],qualificationLevel:['foundation','undergraduate','postgraduate'],deliveryVariant:['conventional','2u2i','work_based_learning'],studyMode:['full_time','part_time']}))if(q[key]&&!values.includes(q[key]))H.fail(400,'INVALID_QUERY');
  if(q.offeringId&&!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/.test(q.offeringId))H.fail(400,'INVALID_QUERY');
 }
 return{...r,query:q,search:t.search};
}
function requestBody(route,data){
 if(route.kind==='demo')return Demo.request(route,data);
 if(route.kind==='simulation'){validateSimulation(data,route);return;}
 if(route.kind==='budget'){
  H.keys(data,[...budgets,'studyMode'],budgets);
  if(data.mode!=='academic_reference'||typeof data.offeringId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/.test(data.offeringId)||!['Malaysian','international'].includes(data.studentCategory)||!Number.isSafeInteger(data.planningMonths)||data.planningMonths<1||data.planningMonths>240)H.fail(400,'INVALID_INPUT');
  if(Object.hasOwn(data,'studyMode')&&!['full_time','part_time'].includes(data.studyMode))H.fail(400,'INVALID_INPUT');
  for(const k of budgets.slice(4))if(typeof data[k]!=='string'||!/^\d{1,12}(?:\.\d{1,2})?$/.test(data[k]))H.fail(400,'INVALID_INPUT');
 }else if(route.path==='/api/chat'){H.keys(data,['message','activeDomain','discovery','resolvedRequest'],['message']);if(data.resolvedRequest!==undefined)require('../lib/discovery.cjs').validateRequest(data.resolvedRequest);if(data.discovery!==undefined)require('../lib/discovery.cjs').validateDiscovery(data.discovery);H.text(data.message);if(data.activeDomain!==undefined&&!['module1','module2','module3','module4','module5'].includes(data.activeDomain))H.fail(400,'INVALID_INPUT');}
 else{H.keys(data,['programIds'],['programIds']);if(!Array.isArray(data.programIds)||data.programIds.length<2||data.programIds.length>4||new Set(data.programIds).size!==data.programIds.length||data.programIds.some(v=>typeof v!=='string'||!/^[A-Za-z0-9_-]{1,20}$/.test(v)))H.fail(400,'INVALID_INPUT');}
}
function responseBody(route,data){
 if(route.kind==='demo')return Demo.response(route,data);
 if(!H.object(data))H.fail(502,'INVALID_UPSTREAM');
 if(route.kind==='public-unavailable'){if(data.status!=='unavailable'||data.mode!=='official'||data.classification!=='information_unavailable'||data.information!==null)H.fail(502,'OFFICIAL_CLAIMS_UNAVAILABLE');return data;}
 if(route.kind==='simulation'){if(data.mode!=='simulation'||data.classification!=='synthetic_simulation'||data.programmeId!=='utar-ise-kampar'||data.variantId!=='conventional'||typeof data.modelVersion!=='string')H.fail(502,'INVALID_SIMULATION_RESPONSE');return data;}
 if(route.kind==='reference'){
  if(data.schemaVersion!==1||data.mode!=='academic_reference'||!Array.isArray(data.records)||!['available','unavailable'].includes(data.status))H.fail(502,'INVALID_UPSTREAM');
  if(data.status==='available'&&(data.classification!=='academic_reference_information'||data.records.some(r=>r.classification!=='academic_reference_information'||r.independentHumanApproval!==false)))H.fail(502,'INVALID_UPSTREAM');
  if(data.status==='unavailable'&&(data.information!==null||data.classification!=='information_unavailable'))H.fail(502,'INVALID_UPSTREAM');
 }else if(route.kind==='budget'){
  // Existing budget responses are classified but intentionally contain no mode field.
  if(data.schemaVersion!==1)H.fail(502,'INVALID_UPSTREAM');
  if(data.classification!=='academic_budget_planning'||data.officialCalculationsEnabled!==false||!['available','unavailable'].includes(data.status))H.fail(502,'INVALID_UPSTREAM');
  if(data.status==='available'&&(!H.object(data.totals)||Object.values(data.totals).some(v=>typeof v!=='string'||!/^\d+\.\d{2}$/.test(v))))H.fail(502,'INVALID_UPSTREAM');
  if(data.status==='unavailable'&&data.totals!==null)H.fail(502,'INVALID_UPSTREAM');
 }else if(route.kind==='planning'){
  if(data.classification!=='academic_planning_capabilities'||data.mode!=='academic_reference'||data.officialCalculationsEnabled!==false||!Array.isArray(data.offerings))H.fail(502,'INVALID_UPSTREAM');
 }else if(route.kind==='capabilities'){
  if(data.classification!=='programme_capabilities'||!Array.isArray(data.programmes)||data.programmes.some(p=>p.simulationAvailable&&p.programmeId!=='utar-ise-kampar'))H.fail(502,'INVALID_UPSTREAM');
 }else if(route.kind==='health'){if(data.module!=='module3'||data.status!=='foundation')H.fail(502,'INVALID_UPSTREAM');}
 else if(route.kind==='module1-health'){if(data.module!=='module1'||data.profile!=='academic-integration')H.fail(502,'INVALID_UPSTREAM');}
 else if(!(data.programs&&Array.isArray(data.programs))&&!['text','clarification','program_list','comparison','not_found','privacy_gate','assistant_unavailable','module_handoff'].includes(data.type))H.fail(502,'INVALID_UPSTREAM');
 return data;
}
module.exports={routes,refs,selectors,routeRequest,requestBody,responseBody};

const V=require('../../module3/backend/api/validation');
const simulationQueries={
 programmes:[],courses:['term','group'],'study-plan':['term','electives'],model:['studentCategory'],scholarships:['studentCategory']
};
for(const [name,fields]of Object.entries(simulationQueries))routes.set('/api/module3/'+name,{method:'GET',module:'module3',path:'/api/module3/'+name,kind:'simulation',fields});
for(const name of ['estimate','scholarships/match'])routes.set('/api/module3/'+name,{method:'POST',module:'module3',path:'/api/module3/'+name,kind:'simulation'});
function validateSimulation(body,route,isQuery=false){
 if(body.mode!=='simulation'||body.programmeId!=='utar-ise-kampar'||body.variantId!==undefined&&body.variantId!=='conventional')H.fail(400,'ISE_SIMULATION_ONLY');
 try{if(isQuery)return V.query(body,route.fields);if(route.path.endsWith('/estimate'))return V.estimate(body);return V.match(body)}catch(e){H.fail(400,'INVALID_SIMULATION_INPUT')}
}

for(const name of ['programme-information','financial-assistance'])routes.set('/api/module3/'+name,{method:'GET',module:'module3',path:'/api/module3/'+name,kind:'public-unavailable'});
