'use strict';
const seed=require('../../module4/source/database/seed.json');
const studentClubs=require('../fixtures/student-clubs.json');
const columns={facilities:'id,name,category,description,photo_url,tour_url,source_url',accommodation:'id,name,room_type,monthly_rent,is_starting_price,rent_from,rent_to,distance_km,amenities,source_url',clubs:'id,name,category,description,source_url',events:'id,name,category,description,source_url',contacts:'id,name,category,description,email,phone,source_url',faqs:'id,question,category,answer,source_url'};
const safe=u=>{try{const a=new URL(u);return a.protocol==='https:'&&!a.username&&!a.password&&(a.hostname==='utar.edu.my'||a.hostname.endsWith('.utar.edu.my'))?a.href:null}catch{return null}};
const tables={};let removed=0;
for(const [table,names]of Object.entries(columns))tables[table]=seed[table].flatMap(row=>{
 const x=Object.fromEntries(names.split(',').map((key,i)=>[key,row[i]]));
 // Exclude malformed/unsupported records and private contact fields from runtime projection.
 if(!Number.isInteger(x.id)||!(x.name||x.question)||!safe(x.source_url)){removed++;return []}
 x.source_url=safe(x.source_url);x.campus=/kampar|kpr\.utar/i.test(JSON.stringify(row))?'Kampar':/sungai long|sl\.utar/i.test(JSON.stringify(row))?'Sungai Long':null;
 for(const k of ['photo_url','tour_url','email','phone'])delete x[k];
 x.checked_on=null;
 if(table==='accommodation'){
  x.amenities=JSON.parse(x.amenities||'[]');
  const d=seed.accommodation_details.find(d=>d[0]===x.id);
  x.description=d?.[1]||null;
  x.brochure_url=safe(d?.[2]);
  // The retained MH Unilodge listing explicitly names these three options.
  if(x.id===3&&x.name==='MH Unilodge Hostel')x.room_types=['Single','Ensuite','Studio'];
 }
 return[x];
});
tables.clubs=studentClubs;
function createDb(campus=''){return{async execute(sql,params=[]){const m=sql.match(/FROM (facilities|accommodation|clubs|events|contacts|faqs)\s+(?:WHERE|\n)/);if(!m)throw Error('Unsupported academic query');let rows=structuredClone(tables[m[1]]);if(campus)rows=rows.filter(r=>r.campus===campus);let i=0;
 if(sql.includes('id IN (')){const ids=params.map(String);return[rows.filter(r=>ids.includes(String(r.id)))]}
 if(sql.includes('monthly_rent <= ?')){const n=params[i++];rows=rows.filter(r=>r.monthly_rent!==null&&Number(r.monthly_rent)<=n)}
 if(sql.includes('distance_km <= ?')){const n=params[i++];rows=rows.filter(r=>r.distance_km!==null&&Number(r.distance_km)<=n)}
 if(sql.includes('room_type = ?')){const v=params[i++];rows=rows.filter(r=>r.room_type===v)}
 for(const unused of sql.matchAll(/JSON_CONTAINS/g)){const v=params[i++];rows=rows.filter(r=>r.amenities?.includes(v))}
 if(sql.includes('category = ?')){const v=params[i++];rows=rows.filter(r=>r.category===v)}
 const fields=[...sql.matchAll(/LOCATE\(\?, (\w+)\)/g)].map(m=>m[1]);if(fields.length){const terms=params.slice(i,i+fields.length);i+=fields.length;rows=rows.filter(r=>fields.some((f,j)=>String(r[f]||'').toLowerCase().includes(String(terms[j]).toLowerCase())))}
 if(i!==params.length)throw Error('Unsupported academic parameters');
 return[rows.sort((a,b)=>sql.includes('ORDER BY distance')?(a.distance_km??Infinity)-(b.distance_km??Infinity)||a.id-b.id:sql.includes('ORDER BY name')?a.name.localeCompare(b.name):a.id-b.id)];
}}}
module.exports={createDb,tables,screening:{removed,retained:Object.fromEntries(Object.entries(tables).map(([k,v])=>[k,v.length])),policy:'Official-domain source URL required; contact identifiers and photos omitted; campus unknown unless source text identifies it; no live availability'}};
