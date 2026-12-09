'use strict';
const http=require('node:http'),H=require('./http.cjs');
function start(module,port,handle){const limit=H.limiter({limit:180});const server=http.createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},async(req,res)=>{try{H.boundary(req,port,['http://127.0.0.1:3200','http://localhost:3200']);limit(req.socket.remoteAddress);const t=H.target(req.url);if(t.path==='/api/'+module+'/health'){if(req.method!=='GET'||Object.keys(t.query).length)H.fail(400,'INVALID_INPUT');return H.send(res,200,{module,ready:true,classification:'synthetic_academic_demo',databaseConnected:false,externalServices:false})}await handle(req,res,t);}catch(e){H.failure(res,e)}});server.listen(port,'127.0.0.1');return server;}
const envelope=(module,data)=>({module,classification:'synthetic_academic_demo',notice:'Academic demonstration using retained pinned-source material; not independently verified current UTAR facts or an official decision.',...data});
module.exports={start,envelope};
