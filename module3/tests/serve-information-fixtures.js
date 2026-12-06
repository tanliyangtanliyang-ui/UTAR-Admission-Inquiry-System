'use strict';
// Explicit developer test entry only. Production runtime never imports this file.
// No DB runtime, credentials, private data or actual publication is loaded.
const {createApp}=require('../backend/app');
const {createFixtureReader}=require('./fixtures/information');
if(require.main===module){
  const server=createApp({officialReader:createFixtureReader()}).listen(0,'127.0.0.1',()=>console.log('ENGINEERING FIXTURES ONLY http://127.0.0.1:'+server.address().port+'/module3/fees'));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close());
}
