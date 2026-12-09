
'use strict';
const fs=require('node:fs'),path=require('node:path'),H=require('../lib/http.cjs');
const modelId='2c0a19da29bd4ff0b08f29638412d613';
const ports={module1:3201,module2:3202,module3:3203,module4:3204,module5:3205};
const enabled=()=>JSON.parse(fs.readFileSync(path.join(__dirname,'../enabled-assistants.json'),'utf8'));
async function readiness(transport=H.fetchBytes){
 const ids=enabled(),services={},providers={};
 await Promise.all([...ids,'rasa'].map(async id=>{try{
  const url=id==='rasa'?'http://127.0.0.1:5005/status':'http://127.0.0.1:'+ports[id]+(id==='module1'?'/api/health':'/api/'+id+'/health');
  const r=await H.deadline(signal=>transport(url,{signal,max:262144}),2000);
  const valid=r.status===200&&(id==='rasa'?r.data.model_id===modelId:id==='module1'?r.data.module==='module1'&&r.data.profile==='academic-integration':id==='module3'?r.data.module==='module3'&&r.data.status==='foundation':r.data.module===id&&r.data.classification==='synthetic_academic_demo'&&r.data.ready===true);
  services[id]=valid?'ready':'unavailable';
 }catch{services[id]='unavailable'}}));
 let operational={state:'not-verified'};
 if(services.module1==='ready'&&services.rasa==='ready')try{
  const r=await H.deadline(signal=>transport('http://127.0.0.1:3201/api/operational',{signal,max:262144}),6000);
  operational=r.status===200&&r.data.module==='module1'&&r.data.state==='operational'&&typeof r.data.lastInferenceAt==='string'?{state:'verified',lastInferenceAt:r.data.lastInferenceAt,scope:'bounded synthetic Module1 -> Rasa -> router probe'}:{state:'failed'};
 }catch{operational={state:'failed'}}
 for(const id of Object.keys(ports))providers[id]=ids.includes(id)?(services[id]==='ready'&&(id!=='module1'||services.rasa==='ready'&&operational.state==='verified')?'ready':'unavailable'):'deferred';
 return{gateway:{state:'available'},services,providers,enabled:ids,ready:ids.every(id=>providers[id]==='ready')&&services.rasa==='ready',readinessScope:'Reachability, pinned model identity and bounded synthetic general inference; student conversation acceptance is separate.',operational,classification:'academic_integration',productionReady:false,rasa:{modelId,modelRuntimeVerified:services.rasa==='ready',inferenceOperational:operational.state==='verified'}};
}
module.exports={enabled,readiness,modelId};
