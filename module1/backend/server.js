'use strict';
const http=require('node:http');
const H=require('../../integration/lib/http.cjs');
const {validateNlu}=require('../../integration/lib/nlu.cjs');
const {privacyGate}=require('./public/security');
const {createCatalogueAdapter}=require('../../integration/advisory-catalogue.cjs');
const {createProgramService}=require('./services/ProgramService');
const {createModuleRouter}=require('./services/ModuleRouter');
const PROFILE='academic-integration';
function createHandler({profile,parseNlu,queryAdapter=createCatalogueAdapter(),rateLimit=H.limiter()}={}){
 if(profile!==PROFILE)throw Error('Explicit academic-integration profile required');
 const service=createProgramService(queryAdapter),router=createModuleRouter(service);
 let lastRasaRequest='not-attempted',rasaRequestCount=0,lastSuccessAt=null,lastErrorCode=null,probeCount=0,probeState={at:0},probePending=null;
 async function parse(message,signal,probe=false){if(probe)probeCount++;else rasaRequestCount++;if(parseNlu)return parseNlu(message,signal);const r=await H.fetchBytes('http://127.0.0.1:5005/model/parse',{method:'POST',bytes:Buffer.from(JSON.stringify({text:message})),signal,max:262144});if(r.status!==200)H.fail(503,'RASA_UNAVAILABLE');return r.data;}
 return async(req,res)=>{
  try{
   H.boundary(req,3201,['http://127.0.0.1:3200','http://localhost:3200']);
   const route=H.target(req.url);rateLimit(req.socket?.remoteAddress||'loopback');
   if(route.path==='/api/health'){
    if(req.method!=='GET')H.fail(405,'METHOD_NOT_ALLOWED');if(Object.keys(route.query).length)H.fail(400,'INVALID_QUERY');
    return H.send(res,200,{module:'module1',backend:'available',profile:PROFILE,data:{classification:queryAdapter.classification||'engineering_test_fixture',databaseConnected:false},rasa:{lastRequest:lastRasaRequest,requestCount:rasaRequestCount,probeCount,lastOperationalProbeAt:probeState.lastInferenceAt||null,lastSuccessAt,lastErrorCode,modelRuntimeVerified:false},provider:{state:probeState.at&&Date.now()-probeState.at<30000?'operational-probe-verified':lastRasaRequest==='ok'?'user-inference-completed':'inference-not-verified',accepted:false,readinessScope:'Synthetic probe and user inference are separate observations. Gateway verifies the pinned model identity. Conversation/manual acceptance is separate.'}});
   }
   
   if(route.path==='/api/operational'){
    if(req.method!=='GET'||Object.keys(route.query).length)H.fail(400,'INVALID_INPUT');
    if(!probeState.at||Date.now()-probeState.at>30000){
     if(!probePending)probePending=(async()=>{const nlu=validateNlu(await H.deadline(s=>parse('Hello',s,true),5000),'Hello');const result=await router.route(nlu,'Hello');if(result.type!=='text'||typeof result.reply!=='string'||!result.reply)H.fail(502,'INVALID_PROBE_RESPONSE');probeState={at:Date.now(),lastInferenceAt:new Date().toISOString()};})().finally(()=>{probePending=null});
     await probePending;
    }
    return H.send(res,200,{module:'module1',state:'operational',lastInferenceAt:probeState.lastInferenceAt,probe:'non-personal fixed greeting',modelRuntimeVerified:false});
   }

   if(!['/api/chat','/api/programs/compare'].includes(route.path))H.fail(404,'NOT_FOUND');
   if(req.method!=='POST')H.fail(405,'METHOD_NOT_ALLOWED');
   if(Object.keys(route.query).length)H.fail(400,'INVALID_QUERY');
   const {data}=await H.body(req);
   if(route.path==='/api/programs/compare'){
    H.keys(data,['programIds'],['programIds']);if(!Array.isArray(data.programIds)||data.programIds.length<2||data.programIds.length>4||new Set(data.programIds).size!==data.programIds.length||data.programIds.some(v=>typeof v!=='string'||!/^[A-Za-z0-9_-]{1,20}$/.test(v)))H.fail(400,'INVALID_INPUT');
    const all=await service.allProgrammes();const selected=data.programIds.map(id=>all.find(p=>p.program_id===id));if(selected.some(p=>!p))H.fail(404,'PROGRAMME_UNAVAILABLE');
    return H.send(res,200,{type:'comparison',classification:'retained_academic_programme_reference',reply:'Here is the comparison of your selected offerings.',programs:selected,disclosure:'Retained academic references; admission applicability is unconfirmed.'});
   }
   H.keys(data,['message','activeDomain','discovery','resolvedRequest'],['message']);if(data.discovery!==undefined)require('../../integration/lib/discovery.cjs').validateDiscovery(data.discovery);const message=H.text(data.message);
   if(data.activeDomain!==undefined&&!['module1','module2','module3','module4','module5'].includes(data.activeDomain))H.fail(400,'INVALID_INPUT');
   const gate=privacyGate(message,data.activeDomain);
   if(gate)return H.send(res,200,{type:'privacy_gate',module:gate.module,reason:gate.reason,status:gate.module&&['module2','module4','module5'].includes(gate.module)?'deferred':'pending',reply:'This input was not sent to general Rasa. Use the appropriate specialized assistant for private or domain-specific information.'});
   if(data.resolvedRequest!==undefined){
    const resolved=require('../../integration/lib/discovery.cjs').validateRequest(data.resolvedRequest);
    if(data.discovery&&JSON.stringify(data.discovery)!==JSON.stringify(resolved.preferences))H.fail(400,'REQUEST_CONTEXT_MISMATCH');
    if(resolved.act==='retrieve'){
     const C=await import('./public/conversation-state.mjs'),state=C.fromFrame(resolved.preferences),all=await service.allProgrammes(),programs=C.rankProgrammes(all,state);
     return H.send(res,200,{type:programs.length?'program_list':'not_found',programs,presentation:'search',classification:'retained_academic_programme_reference',resolvedAct:resolved.act,reply:programs.length?'Matches under the retained public constraints.':'No exact offering matches those constraints.'});
    }
    return H.send(res,200,await router.route({intent:{name:'compare_programs',confidence:1},entities:[]},message,{discovery:resolved.preferences}));
   }
   const stop=new AbortController();req.once('aborted',()=>stop.abort());const onClose=()=>{if(!res.writableEnded)stop.abort();};res.once('close',onClose);
   let nlu;try{nlu=validateNlu(await H.deadline(signal=>parse(message,signal),5000,stop.signal),message);lastRasaRequest='ok';lastSuccessAt=new Date().toISOString();lastErrorCode=null;}catch(e){lastRasaRequest='failed';lastErrorCode=e instanceof H.Fault?e.code:'RASA_UNAVAILABLE';throw e;}finally{res.removeListener('close',onClose);}
   const payload=await router.route(nlu,message,{discovery:data.discovery});
   if(payload.type==='module_handoff'&&require('../../integration/gateway/readiness.cjs').enabled().includes(payload.handoff.moduleId))return H.send(res,200,{type:'module_handoff',handoff:{moduleId:payload.handoff.moduleId},reply:'Continue with the selected specialized assistant.'});
   if(payload.type==='module_handoff')return H.send(res,200,{type:'assistant_unavailable',module:payload.handoff.moduleId,status:payload.handoff.moduleId==='module3'?'pending':'deferred',reply:'The requested assistant is not active in this checkpoint.',accepted:false});
   return H.send(res,200,payload);
  }catch(e){H.failure(res,e);}
 };
}
function createApp(options){const express=require('express');const app=express();app.disable('x-powered-by');app.use(createHandler(options));return app;}
function start(){if(process.env.MODULE1_PROFILE!==PROFILE)throw Error('Set MODULE1_PROFILE=academic-integration; no other profile is available');if(process.env.HOST&&process.env.HOST!=='127.0.0.1')throw Error('Loopback only');if(process.env.PORT&&process.env.PORT!=='3201')throw Error('Module 1 integration port is 3201');const server=http.createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},createApp({profile:PROFILE}));server.on('error',()=>{console.error('Module 1 could not bind its approved loopback port.');process.exitCode=1;});server.listen(3201,'127.0.0.1');return server;}
if(require.main===module)start();
module.exports={createHandler,createApp,start,PROFILE};
