'use strict';
const {randomBytes}=require('node:crypto'),H=require('../lib/http.cjs');
function createConsentStore({now=Date.now}={}){
 const entries=new Map();
 function sweep(){for(const[k,v]of entries)if(v.expires<=now()){v.controller.abort();entries.delete(k)}}
 function id(req){const c=req.headers.cookie||'';const parts=c.split(';').map(x=>x.trim()).filter(x=>x.startsWith('unichat_sim='));if(parts.length!==1)return null;const v=parts[0].slice(12);return/^[a-f0-9]{64}$/.test(v)?v:null;}
 function remove(req){const k=id(req),v=entries.get(k);v?.controller.abort();entries.delete(k)}
 return{
  change(req,res,data){H.keys(data,['accepted','programmeId'],['accepted']);if(typeof data.accepted!=='boolean'||data.accepted&&data.programmeId!=='utar-ise-kampar'||!data.accepted&&data.programmeId!==undefined)H.fail(400,'INVALID_CONSENT');sweep();remove(req);if(data.accepted){if(entries.size>=128)H.fail(503,'CONSENT_CAPACITY');const k=randomBytes(32).toString('hex');entries.set(k,{expires:now()+30*60000,controller:new AbortController()});res.setHeader('Set-Cookie','unichat_sim='+k+'; HttpOnly; SameSite=Strict; Path=/api/module3');}else res.setHeader('Set-Cookie','unichat_sim=; HttpOnly; SameSite=Strict; Path=/api/module3; Max-Age=0');return{status:'available',consent:data.accepted,programmeId:data.accepted?'utar-ise-kampar':null}},
  require(req){sweep();const value=entries.get(id(req));if(!value)H.fail(403,'SIMULATION_CONSENT_REQUIRED');return value.controller.signal},
  dispose(){for(const v of entries.values())v.controller.abort();entries.clear()}
 };
}
module.exports={createConsentStore};
