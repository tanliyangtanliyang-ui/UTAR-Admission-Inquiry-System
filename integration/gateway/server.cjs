'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const H=require('../lib/http.cjs'),P=require('./policy.cjs');
const {createConsentStore}=require('./consent.cjs');
const Ready=require('./readiness.cjs');
const ROOT=path.resolve(__dirname,'../..');
const origins=['http://127.0.0.1:3200','http://localhost:3200'];
const upstreams=Object.freeze({module1:'http://127.0.0.1:3201',module2:'http://127.0.0.1:3202',module4:'http://127.0.0.1:3204',module5:'http://127.0.0.1:3205',module3:'http://127.0.0.1:3203'});
const publicFiles=new Map([['/','module1/backend/public/index.html'],['/index.html','module1/backend/public/index.html'],['/app.js','module1/backend/public/app.js'],['/security.js','module1/backend/public/security.js'],['/view.js','module1/backend/public/view.js'],['/unichat-logo.png','module1/backend/public/unichat-logo.png']]);
const names=['admission-provider.js','chat-provider.js','chat-interpret.js','api.js','budget-dialogue.js','budget-intelligence.js','financial-core.js','reference-core.js','reference-dialogue.js','reference-intelligence.js','renderers.js','nlp-core.js','nlp-model.js','nlp-runtime.js'];
const mapped=require('../../module3/config/frontend-assets').routes;
for(const n of names)publicFiles.set('/module3/assets/'+n,'module3/'+mapped['/assets/'+n]);
for(const n of ['conversation-state.mjs','general-conversation.mjs','orchestrator.mjs','financial-adapter.mjs','financial-view.mjs','financial-forms.mjs','integration.css','specialized-providers.mjs','specialized-view.mjs'])publicFiles.set('/'+n,'module1/backend/public/'+n);
function fileBytes(relative){const t=path.resolve(ROOT,relative);if(!t.startsWith(ROOT+path.sep))H.fail(404,'NOT_FOUND');for(let p=t;p!==ROOT;p=path.dirname(p))if(fs.lstatSync(p).isSymbolicLink())H.fail(404,'NOT_FOUND');if(fs.statSync(t).size>8388608)H.fail(413,'ASSET_TOO_LARGE');return fs.readFileSync(t);}
function health(){return{gateway:{state:'available'},enabled:Ready.enabled(),readiness:'not-probed; use /ready',classification:'academic_integration',productionReady:false};}
function createHandler({transport=(url,options)=>H.fetchBytes(url,options),rateLimit=H.limiter({limit:120}),timeoutMs=7000}={}){
 const consent=createConsentStore();
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>7000)throw Error('Invalid timeout');
 return async(req,res)=>{
  try{
   H.boundary(req,3200,req.headers.origin?['http://'+req.headers.host]:origins);rateLimit(req.socket?.remoteAddress||'loopback');
   const t=H.target(req.url);
   if(t.path==='/api/providers'){if(req.method!=='GET'||Object.keys(t.query).length)H.fail(400,'INVALID_INPUT');return H.send(res,200,{enabled:Ready.enabled(),classification:'academic_integration'})}
   if(publicFiles.has(t.path)){
    if(!['GET','HEAD'].includes(req.method))H.fail(405,'METHOD_NOT_ALLOWED');if(Object.keys(t.query).length)H.fail(400,'INVALID_QUERY');
    const bytes=fileBytes(publicFiles.get(t.path)),ext=path.extname(publicFiles.get(t.path));H.headers(res);res.statusCode=200;res.setHeader('Content-Type',ext==='.png'?'image/png':['.js','.mjs'].includes(ext)?'text/javascript; charset=utf-8':ext==='.css'?'text/css; charset=utf-8':'text/html; charset=utf-8');res.setHeader('Content-Length',bytes.length);return res.end(req.method==='HEAD'?undefined:bytes);
   }
   if(['/health','/ready'].includes(t.path)){
    if(req.method!=='GET')H.fail(405,'METHOD_NOT_ALLOWED');if(Object.keys(t.query).length)H.fail(400,'INVALID_QUERY');
    const result=t.path==='/ready'?await Ready.readiness(transport):health();return H.send(res,t.path==='/ready'&&!result.ready?503:200,result);
   }
   if(t.path==='/api/module3/consent'){if(req.method!=='POST')H.fail(405,'METHOD_NOT_ALLOWED');if(Object.keys(t.query).length)H.fail(400,'INVALID_QUERY');const{data}=await H.body(req);return H.send(res,200,consent.change(req,res,data));}
   const route=P.routeRequest(req.method,req.url);if(route.deferred)return H.send(res,503,{module:route.module,status:'deferred',accepted:false,error:{code:'ASSISTANT_DEFERRED',message:'This assistant is not activated.'}});
   let bytes;if(req.method==='POST'){const parsed=await H.body(req);P.requestBody(route,parsed.data);bytes=parsed.bytes;}
   const consentSignal=route.kind==='simulation'?consent.require(req):null;
   const abort=new AbortController();req.once('aborted',()=>abort.abort());const onClose=()=>{if(!res.writableEnded)abort.abort();};res.once('close',onClose);
   let result;try{result=await H.deadline(signal=>transport(upstreams[route.module]+route.path+route.search,{method:req.method,bytes,signal}),timeoutMs,consentSignal?AbortSignal.any([abort.signal,consentSignal]):abort.signal);}finally{res.removeListener('close',onClose);}
   if(!Number.isInteger(result.status)||result.status<200||result.status>=600)H.fail(502,'INVALID_UPSTREAM');
   if(result.status>=300&&result.status<400)H.fail(502,'INVALID_UPSTREAM');
   if(result.status>=400)return H.send(res,result.status,{error:{code:/^[A-Z_]{1,60}$/.test(result.data?.error?.code)?result.data.error.code:'UPSTREAM_UNAVAILABLE',message:'The requested assistant could not complete the request.'}});
   P.responseBody(route,result.data);if(!Buffer.isBuffer(result.bytes)||result.bytes.length>8388608)H.fail(502,'INVALID_UPSTREAM');
   H.headers(res);res.statusCode=result.status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Length',result.bytes.length);res.end(result.bytes);
  }catch(e){H.failure(res,e);}
 };
}
function start(){if(process.env.HOST&&process.env.HOST!=='127.0.0.1')throw Error('Loopback only');if(process.env.PORT&&process.env.PORT!=='3200')throw Error('Gateway port is 3200');const server=http.createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},createHandler());server.on('error',()=>{console.error('Gateway could not bind its approved loopback port.');process.exitCode=1;});server.listen(3200,'127.0.0.1');return server;}
if(require.main===module)start();
module.exports={createHandler,health,publicFiles,upstreams,start};
