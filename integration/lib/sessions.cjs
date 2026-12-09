'use strict';
const crypto=require('node:crypto'),H=require('./http.cjs');
function createSessions({ttl=900000,max=128,now=Date.now,onDrop=()=>{}}={}){const key=crypto.randomBytes(32),rows=new Map();const mac=x=>crypto.createHmac('sha256',key).update(x).digest('hex');
 function drop(id){rows.delete(id);onDrop(id)}
 function sweep(){for(const[id,r]of rows)if(r.expires<=now())drop(id)}
 function open(){sweep();if(rows.size>=max)H.fail(429,'SESSION_LIMIT');const id=crypto.randomBytes(24).toString('hex'),expires=now()+ttl,payload=id+'.'+expires;rows.set(id,{id,expires});return{token:payload+'.'+mac(payload),id};}
 function get(token){sweep();if(typeof token!=='string'||! /^[a-f0-9]{48}\.\d{13}\.[a-f0-9]{64}$/.test(token))H.fail(403,'SESSION_DENIED');const[id,expires,sig]=token.split('.'),expected=mac(id+'.'+expires);if(!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))H.fail(403,'SESSION_DENIED');const r=rows.get(id);if(!r||r.expires!==Number(expires)||r.expires<=now())H.fail(403,'SESSION_DENIED');return r}
 return{open,get,dispose(token){const r=get(token);drop(r.id)},size:()=>{sweep();return rows.size}}}
module.exports={createSessions};
