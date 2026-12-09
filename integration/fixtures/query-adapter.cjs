'use strict';
const fixture=require('./programmes.json');
function createQueryAdapter(data=fixture){
 const copy=x=>structuredClone(x);
 return Object.freeze({classification:'engineering_test_fixture',async query(sql,args=[]){
  if(typeof sql!=='string'||!Array.isArray(args))throw Error('Unsupported fixture query');
  const s=sql.replace(/\s+/g,' ').trim();
  if(s==='SELECT program_id, subject_code, subject_name, study_year FROM subjects WHERE program_id IN ('+args.map(()=>'?').join(',')+')')return[copy(data.subjects.filter(r=>args.includes(r.program_id)))];
  if(s==='SELECT program_id, career_title FROM career_prospects WHERE program_id IN ('+args.map(()=>'?').join(',')+')')return[copy(data.careers.filter(r=>args.includes(r.program_id)))];
  const start="SELECT p.*, f.faculty_name, f.faculty_code FROM programs p JOIN faculties f ON p.faculty_id = f.faculty_id WHERE p.approval_status = 'approved'";
  const filters=[" AND (LOWER(f.faculty_name) LIKE LOWER(?) OR LOWER(f.faculty_code) LIKE LOWER(?))"," AND LOWER(p.study_level) = LOWER(?)"," AND (LOWER(p.program_name) LIKE LOWER(?) OR LOWER(p.program_code) = LOWER(?))"];
  if(!s.startsWith(start)||!s.endsWith(' ORDER BY p.program_name ASC'))throw Error('Unsupported fixture query');
  let rest=s.slice(start.length,-' ORDER BY p.program_name ASC'.length),offset=0,rows=data.programmes.filter(r=>r.approval_status==='approved').map(r=>({...r,...data.faculties.find(f=>f.faculty_id===r.faculty_id)}));
  const contains=(v,p)=>String(v).toLowerCase().includes(String(p).slice(1,-1).toLowerCase());
  if(rest.startsWith(filters[0])){rest=rest.slice(filters[0].length);const [a,b]=args.slice(offset,offset+2);offset+=2;rows=rows.filter(r=>contains(r.faculty_name,a)||contains(r.faculty_code,b));}
  if(rest.startsWith(filters[1])){rest=rest.slice(filters[1].length);const v=args[offset++];rows=rows.filter(r=>r.study_level.toLowerCase()===String(v).toLowerCase());}
  if(rest.startsWith(filters[2])){rest=rest.slice(filters[2].length);const [a,b]=args.slice(offset,offset+2);offset+=2;rows=rows.filter(r=>contains(r.program_name,a)||r.program_code.toLowerCase()===String(b).toLowerCase());}
  if(rest||offset!==args.length)throw Error('Unsupported fixture query');
  return[copy(rows.sort((a,b)=>a.program_name.localeCompare(b.program_name)))];
 }});
}
module.exports={createQueryAdapter};
