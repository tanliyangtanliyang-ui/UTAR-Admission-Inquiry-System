'use strict';
const H=require('../lib/http.cjs');
const routes={
 '/api/module4/health':{method:'GET',keys:[]},
 '/api/module4/facilities':{method:'GET',keys:['campus','category','q']},
 '/api/module4/accommodation':{method:'GET',keys:['campus','budget','distance','roomType','amenities']},
 '/api/module4/accommodation/compare':{method:'GET',keys:['campus','ids']},
 '/api/module4/student-life':{method:'GET',keys:['campus','type','category','q']}
};
for(const m of ['module2','module5']){routes['/api/'+m+'/health']={method:'GET',keys:[]};for(const action of ['session','chat','dispose'])routes['/api/'+m+'/'+action]={method:'POST',keys:action==='session'?[]:action==='chat'?['token','message']:['token']};}
for(const[action,keys]of Object.entries({verify:['token','reference','email'],status:['token'],faculties:['token'],faculty:['token','query'],escalate:['token','enquiry'],message:['token','text'],leave:['token'],support:['token']}))routes['/api/module5/'+action]={method:'POST',keys};
function route(method,t){const rule=routes[t.path];if(!rule)H.fail(404,'NOT_FOUND');if(rule.method!==method)H.fail(405,'METHOD_NOT_ALLOWED');const module=t.path.split('/')[2];if(method==='GET'){H.keys(t.query,rule.keys);for(const v of Object.values(t.query))H.text(v,200);if(t.query.campus&&!['Kampar','Sungai Long'].includes(t.query.campus))H.fail(400,'INVALID_QUERY')}else if(Object.keys(t.query).length)H.fail(400,'INVALID_QUERY');return{module,path:t.path,search:t.search,kind:'demo',rule};}
function request(r,data){H.keys(data,r.rule.keys,r.rule.keys);for(const[k,v]of Object.entries(data))H.text(v,k==='token'?200:600)}
function response(r,data){if(!H.object(data)||data.module!==r.module||data.classification!=='synthetic_academic_demo')H.fail(502,'INVALID_DEMO_RESPONSE');if(data.records&&(!Array.isArray(data.records)||data.records.length>100))H.fail(502,'INVALID_DEMO_RESPONSE');return data}
module.exports={route,request,response,routes};
