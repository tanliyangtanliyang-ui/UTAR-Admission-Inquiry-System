
'use strict';
const fs=require('fs'),{browserFile}=require('../../module3/config/frontend-assets');
const cache=new Map();
function url(name){if(cache.has(name))return cache.get(name);let s=fs.readFileSync(browserFile(name),'utf8');s=s.replace(/from '(\.\/[^']+\.js)'/g,(_m,p)=>'from '+JSON.stringify(url(p.slice(2))));const value='data:text/javascript;base64,'+Buffer.from(s).toString('base64');cache.set(name,value);return value;}
module.exports={importFrontend:name=>import(url(name))};
