'use strict';
// Credential-free loopback academic demonstration. No database or governance writer.
const {createApp}=require('../backend/app');
const args=process.argv.slice(2);if(args.length&&!(args.length===2&&args[0]==='--port'))throw new Error('Use --port NUMBER only');
const port=Number(args[1]||3113);if(!Number.isInteger(port)||port<1025||port>65535)throw new Error('Invalid loopback port');
const server=createApp().listen(port,'127.0.0.1',()=>{
 console.log('Academic reference: http://127.0.0.1:'+port+'/module3/fees?reference=academic');
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),root=path.resolve(__dirname,'..'),digest=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');
 console.log(JSON.stringify({runtime:'academic-loopback',pid:process.pid,cwd:process.cwd(),applicationRoot:root,entryPoint:__filename,port,referenceDatasetSHA256:digest('data/reference/financial-reference.json'),catalogueSHA256:digest('data/reference/academic-catalogue.json')}));
});
server.once('error',()=>{console.error('Port unavailable; select another --port. Existing services were not stopped.');process.exitCode=1;});
for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>server.close());
