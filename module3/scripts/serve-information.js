'use strict';
// Explicit reader-only bridge to the protected local workspace. No administrator
// credentials, candidate files or fixture records are passed to the application.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {createDatabasePool}=require('../backend/database'),{createOfficialRepository}=require('../backend/official/repository'),{createApp}=require('../backend/app');
function parse(args){const out={};for(let i=0;i<args.length;i++){const flag=args[i];assert(['--authorized-read-only','--private-root','--port'].includes(flag)&&!Object.hasOwn(out,flag),'Unsupported/duplicate reader argument');out[flag]=flag==='--authorized-read-only'?true:args[++i];}assert(out['--authorized-read-only']&&typeof out['--private-root']==='string','Explicit read-only authorization and protected workspace required');const port=Number(out['--port']||3103);assert(Number.isInteger(port)&&port>1024&&port<65536,'Invalid loopback application port');return {privateRoot:path.resolve(out['--private-root']),port};}
async function serve(settings){
  assert.notEqual(settings.privateRoot.toLowerCase(),path.resolve(__dirname,'..').toLowerCase(),'Do not copy private credentials into the shared checkout');assert.equal(fs.realpathSync.native(settings.privateRoot).toLowerCase(),settings.privateRoot.toLowerCase(),'Redirected private workspace');
  const local=require(path.join(settings.privateRoot,'scripts/local-mysql.js'));local.assertPaths();const account=local.secrets().accounts.dev_reader;assert.equal(account.user,'m3_dev_reader');
  const pool=createDatabasePool({host:'127.0.0.1',port:3307,database:'utar_module3_dev',user:account.user,password:account.password});
  try{
    await local.identity({query:options=>pool.query(options.sql)});
    const [[who]]=await pool.query('SELECT DATABASE() AS target,CURRENT_USER() AS principal');assert.equal(who.target,'utar_module3_dev');assert.equal(who.principal,'m3_dev_reader@127.0.0.1');
    const app=createApp({officialReader:createOfficialRepository(pool)});const server=app.listen(settings.port,'127.0.0.1',()=>console.log('Module 3 restricted official reader: http://127.0.0.1:'+settings.port+'/module3/fees'));
    const close=()=>server.close(()=>pool.end());for(const signal of ['SIGINT','SIGTERM'])process.once(signal,close);server.once('error',()=>{void pool.end();console.error('Loopback application could not start; existing services were not stopped.');process.exitCode=1;});return {server,pool};
  }catch(error){await pool.end();throw error;}
}
if(require.main===module){try{serve(parse(process.argv.slice(2))).catch(()=>{console.error('Restricted reader startup stopped; no migration, import or publication was performed.');process.exitCode=1;});}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={parse,serve};
