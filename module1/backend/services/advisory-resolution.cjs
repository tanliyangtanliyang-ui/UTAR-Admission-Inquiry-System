'use strict';
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const OUT_OF_SCOPE="I'm sorry, I don't understand what you're asking. I'm here to assist you with UTAR admission-related inquiries, including programmes, admission requirements, tuition fees, scholarships, campus facilities and application status.";
const aliases={cs:'computer science',se:'software engineering',ise:'information systems engineering'};
function expand(t){return norm(t).replace(/\b(cs|se|ise)\b/g,m=>aliases[m])}
function qualifiers(text){const t=norm(text);return{level:/\bbachelor|undergraduate\b/.test(t)?'undergraduate':/\bmaster|phd|doctor|postgraduate\b/.test(t)?'postgraduate':/\bfoundation\b/.test(t)?'foundation':null,study:/\bphd|doctor\b/.test(t)?'PhD':/\bmaster\b/.test(t)?'Master':null,campus:/sungai long/.test(t)?'Sungai Long':/\bkampar\b/.test(t)?'Kampar':null,variant:/2u2i/.test(t)?'2u2i':/conventional/.test(t)?'conventional':null,mode:/part time/.test(t)?'part time':/full time/.test(t)?'full time':null}}
function filterScope(rows,text){const q=qualifiers(text);return rows.filter(r=>(!q.level||(r.qualification_level||({Bachelor:'undergraduate',Foundation:'foundation',Master:'postgraduate',PhD:'postgraduate'})[r.study_level])===q.level)&&(!q.study||r.study_level===q.study)&&(!q.campus||r.campus===q.campus)&&(!q.variant||(r.variant||(/2u2i/i.test(r.program_name)?'2u2i':'conventional'))===q.variant)&&(!q.mode||String(r.study_mode).includes(q.mode)))}
function shortName(r){return norm(r.program_name).replace(/^bachelor of (?:engineering|technology) honours(?: in)? /,'').replace(/^bachelor of education in /,'').replace(/^master of engineering in /,'').replace(/^(?:bachelor|master|doctor) (?:of |in )?(?:arts |science |philosophy )?/,'').replace(/^postgraduate diploma in |^foundation in /,'').replace(/^(?:in|with|of)\s+/,'').replace(/\bhonours\b|\bhons\b|\b2u2i\b|\bmode\b/g,'').replace(/\s+with$/,'').replace(/\s+/g,' ').trim()}
function shortNames(r){
 const title=String(r.program_name||''),normalized=norm(title),names=new Set([shortName(r)]);
 for(const match of title.matchAll(/\(([^()]*)\)/g)){
  const raw=match[1].trim(),value=norm(raw);
  if(value&&!/^(?:honours?|hons?|2u2i|mode|wbl)$/.test(value))names.add(value);
  if(/^(?:[a-z]\.){2,}[a-z]?\.?$/i.test(raw))names.add(raw.replace(/\./g,'').toLowerCase());
 }
 const marker=normalized.indexOf(' honours ');
 if(marker>=0){const value=normalized.slice(marker+' honours '.length).replace(/^(?:in|with|of)\s+/,'').replace(/\s+with$/,'').trim();if(value)names.add(value);}
 return[...names].filter(Boolean);
}
function resolve(rows,text){
 const t=expand(text).replace(/^(?:please )?(?:tell me (?:more )?about |show me |details (?:of|about) |the )/,'').replace(/\b(?:programmes?|programs?|degrees?)\b/g,'').trim();
 const id=rows.filter(r=>[r.program_id,r.program_code].some(x=>x&&norm(x)===norm(text)));if(id.length)return id;
 const exact=rows.filter(r=>norm(r.program_name)===t);if(exact.length)return filterScope(exact,text);
 let family=null;for(const a of ['information systems engineering','software engineering','computer science','foundation in science','foundation in arts'])if(t.includes(a)){family=a;break}
 let candidates;
 if(family){const rest=t.replace(family,'').replace(/\b(?:bachelor|master|doctor|philosophy|of|in|honours|hons|undergraduate|postgraduate|kampar|sungai|long|conventional|2u2i|mode|full|part|time|and)\b/g,'').trim();if(rest)return[];candidates=rows.filter(r=>expand(r.program_name).includes(family))}
 else candidates=rows.filter(r=>{
  const title=norm(r.program_name),names=shortNames(r);
  if(title===t||names.includes(t))return true;
  if(t.split(' ').length<2)return false;
  return[title,...names].some(name=>(' '+name+' ').includes(' '+t+' '));
 });
 return filterScope(candidates,text);
}
function comparisonLegs(text){const t=text.trim().replace(/[?.!]$/,'');const m=t.match(/^(?:(?:please|can you|could you|would you|can i|could i|i want to|i would like to|help me)\s+)*(?:compare|contrast)\s+(.+?)\s+(?:and|&|vs\.?|versus|with|against)\s+(.+)$/i)||t.match(/\b(?:difference|differences) between\s+(.+?)\s+(?:and|&)\s+(.+)$/i)||t.match(/\b(?:put|show)\s+(.+?)\s+(?:and|&)\s+(.+?)\s+side by side\b/i);if(!m)return null;let [a,b]=[m[1],m[2]];if(/^(?:2u2i(?: mode)?|conventional(?: mode)?)$/i.test(b)&&/software engineering|\bSE\b/i.test(a))b='Software Engineering '+b;if(/^(?:2u2i(?: mode)?|conventional(?: mode)?)$/i.test(a)&&/software engineering|\bSE\b/i.test(b))a='Software Engineering '+a;return[a,b]}
function isDiscovery(t){return /\b(?:programmes?|programs?|courses?|degrees?|faculty|faculties)\b/i.test(t)&&/\b(?:show|list|find|search|browse|offer|available|engineering|bachelor|master|phd|foundation)\b/i.test(t)||/\bwhat can i study(?: after foundation)?\b/i.test(t)||/^(?:bachelor|master|phd|foundation).*\b(?:FICT|FES|programmes?|programs?|degrees?)\b/i.test(t)}
function discoverySupported(text,rows){
 let rest=' '+norm(text)+' ';
 const labels=[...new Set(rows.flatMap(r=>[norm(r.program_name),shortName(r),norm(r.faculty),norm(r.faculty_code)]).filter(x=>x.length>=3))].sort((a,b)=>b.length-a.length);
 for(const label of labels)rest=rest.replace(new RegExp('\\b'+label+'\\b','g'),' ');
 rest=rest.replace(/\b(?:please|show|me|list|browse|find|search|all|available|programme|program|programmes|programs|course|courses|degree|degrees|faculty|faculties|bachelor|bachelors|undergraduate|postgraduate|master|masters|phd|doctorate|doctoral|foundation|engineering|business|science|arts|what|can|could|i|study|after|offer|offers|offered|does|do|at|in|for|by|from|of|the|and|utar|university|options|are|is|currently|about|kampar|sungai|long)\b/g,' ');
 return !rest.trim();
}
function explicitAll(t){return /\b(?:all|available|offer)\b/i.test(t)&&/\b(?:programmes?|programs?|courses?|degrees?)\b/i.test(t)}
function details(t){return /\b(?:tell me (?:more |more about |about)|details?|curricul(?:um|a)|subjects?|careers?|duration|study mode)\b/i.test(t)}
module.exports={norm,expand,resolve,qualifiers,filterScope,discoverySupported,comparisonLegs,isDiscovery,explicitAll,details,OUT_OF_SCOPE};
