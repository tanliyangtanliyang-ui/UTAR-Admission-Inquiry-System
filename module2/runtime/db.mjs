import * as seed from './seed.mjs';
const fields='programme_id,qualification_id,citizenship,criterion,label,kind,min_value,value_list,grp,note,fail_note,conditional,effective_from,effective_to,verify,source_url,last_checked'.split(',');
const rows=seed.ictRules().map((a,i)=>({...Object.fromEntries(fields.map((k,j)=>[k,a[j]])),id:i+1}));
const programmes=seed.PROGRAMMES.map(a=>({id:a[0],name:a[1],university:a[2],office_url:a[3]}));
const qualifications=seed.QUALIFICATIONS.map(a=>({id:a[0],name:a[1]}));
const docs=seed.demoDocuments().map((a,i)=>({id:i+1,name:a[0],programme_id:null,scope_type:a[1],scope_value:a[2],source_url:a[3],last_checked:seed.LAST_CHECKED,verify:1}));
export async function query(sql,args=[]){let result;
 if(sql==='SELECT * FROM requirement WHERE programme_id=? AND qualification_id=? ORDER BY id')result=rows.filter(r=>r.programme_id===args[0]&&r.qualification_id===args[1]);
 else if(sql.startsWith('SELECT label FROM requirement WHERE criterion='))result=rows.filter(r=>r.criterion===args[0]&&(args.length===1||r.programme_id===args[1]&&r.qualification_id===args[2])).slice(0,1);
 else if(sql==='SELECT * FROM programme WHERE id=?')result=programmes.filter(r=>r.id===args[0]);
 else if(sql==='SELECT name FROM qualification WHERE id=?')result=qualifications.filter(r=>r.id===args[0]);
 else if(sql.startsWith('SELECT * FROM document WHERE '))result=docs.filter(r=>r.scope_type==='base'||r.scope_type==='qualification'&&r.scope_value===args[1]||r.scope_type==='citizenship'&&r.scope_value===args[2]);
 else if(sql==='SELECT * FROM application_step WHERE programme_id=? AND pathway=? ORDER BY step_no')result=seed.steps(args[0]).filter(a=>a[0]===args[1]).map(a=>({pathway:a[0],channel:a[1],programme_id:a[2],step_no:a[3],description:a[4],verify:1,source_url:a[6],last_checked:seed.LAST_CHECKED}));
 else if(sql==='SELECT * FROM key_date WHERE programme_id=? ORDER BY id')result=[]; // Dates intentionally unavailable rather than inventing current intake facts.
 else throw Error('Unsupported synthetic rule query');
 return structuredClone(result);
}
export const execute=()=>{throw Error('Writes disabled')};
export const fixtureSummary={rules:rows.length,programmes:programmes.length,qualifications:qualifications.length,documents:docs.length,dates:'unavailable'};
