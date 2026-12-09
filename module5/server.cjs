'use strict';
const H=require('../integration/lib/http.cjs'),{start,envelope}=require('../integration/lib/demo-http.cjs'),{createSessions}=require('../integration/lib/sessions.cjs'),{classify}=require('./source/src/services/intent'),security=require('../module1/backend/public/security');
const fictional=Object.freeze({A:{reference:'DEMO-2026-0001',email:'applicant-a@example.invalid',name:'Fictional Applicant A',status:'Under Review'},B:{reference:'DEMO-2026-0002',email:'applicant-b@example.invalid',name:'Fictional Applicant B',status:'Additional Documents Required'}});
function createHandler({sessions=createSessions()}={}){
 return async(req,res,t)=>{const action=t.path.replace('/api/module5/',''),keys={session:[],chat:['token','message'],verify:['token','reference','email'],status:['token'],escalate:['token','reason'],support:['token'],dispose:['token']};if(!keys[action])H.fail(404,'NOT_FOUND');if(req.method!=='POST')H.fail(405,'METHOD_NOT_ALLOWED');if(Object.keys(t.query).length)H.fail(400,'INVALID_QUERY');const{data}=await H.body(req);H.keys(data,keys[action],keys[action]);let result;
 if(action==='session')result={token:sessions.open().token};
 else{const row=sessions.get(data.token);
 if(action==='dispose'){sessions.dispose(data.token);result={disposed:true}}
 else if(action==='verify'){H.text(data.reference,40);H.text(data.email,100);const match=Object.entries(fictional).find(([id,x])=>x.reference===data.reference&&x.email===data.email);if(!match||row.principal&&row.principal!==match[0])H.fail(403,'APPLICANT_DENIED');row.principal=match[0];result={verified:true,applicant:fictional[row.principal],simulation:true}}
 else if(action==='chat'){H.text(data.message,500);const gate=security.privacyGate(data.message);if(gate)H.fail(400,'DOMAIN_PRIVACY');const intent=classify(data.message);let text;
 if(intent.intent==='faq'&&/^Application statuses:/.test(intent.answer))text=intent.answer;
 else if(intent.intent==='contact')text='Retained admissions contact reference: https://admission.utar.edu.my/Contact-Us.php . Current contact details have not been independently rechecked.';
 else if(intent.intent==='greeting'||intent.intent==='thanks')text='This is a local fictional status and support demonstration.';
 else if(intent.intent==='live')text='Verify a fictional applicant before opening a local simulated support session. No real officer or email service is connected.';
 else text='Choose a fictional applicant to demonstrate status lookup, ask what statuses mean, or explore admissions contacts. Never enter real applicant information.';
 result={intent:intent.intent,text,contactUrl:intent.intent==='contact'?'https://admission.utar.edu.my/Contact-Us.php':null};}
 else{if(!row.principal)H.fail(403,'APPLICANT_REQUIRED');
 if(action==='status')result={applicant:fictional[row.principal],simulation:true};
 else if(action==='escalate'){if(!['status_explanation','document_question'].includes(data.reason))H.fail(400,'INVALID_REASON');row.support={state:'Simulated queue',reason:data.reason,owner:row.principal,messages:['Local demonstration request received. No officer is connected and no email was sent.']};result={support:row.support};}
 else if(action==='support'){if(!row.support)H.fail(404,'SUPPORT_NOT_FOUND');if(row.support.owner!==row.principal)H.fail(403,'SUPPORT_DENIED');result={support:row.support};}
 }}
 H.send(res,200,envelope('module5',{...result,notice:'Fictional applicant and local support simulation only. No real applicant database, mail transport, Socket.IO or admissions officer connection.'}));};}
if(require.main===module)start('module5',3205,createHandler());module.exports={createHandler,fictional};
