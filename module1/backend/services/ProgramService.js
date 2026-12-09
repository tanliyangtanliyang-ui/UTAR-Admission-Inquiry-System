
const R=require('./advisory-resolution.cjs');
class ProgramService{
 constructor(db){if(!db||typeof db.query!=='function'&&typeof db.readProgrammes!=='function')throw Error('Query adapter required');this.db=db}
 async allProgrammes(){if(this.db.readProgrammes)return this.db.readProgrammes();const[rows]=await this.db.query("SELECT p.*, f.faculty_name, f.faculty_code FROM programs p JOIN faculties f ON p.faculty_id = f.faculty_id WHERE p.approval_status = 'approved' ORDER BY p.program_name ASC",[]);return this.enrichPrograms(rows)}
 async enrichPrograms(rows){if(!rows.length)return[];const ids=rows.map(r=>r.program_id),qs=ids.map(()=>'?').join(',');const[subjects]=await this.db.query('SELECT program_id, subject_code, subject_name, study_year FROM subjects WHERE program_id IN ('+qs+')',ids);const[careers]=await this.db.query('SELECT program_id, career_title FROM career_prospects WHERE program_id IN ('+qs+')',ids);return rows.map(p=>({classification:'engineering_test_fixture',catalogueCandidates:p.catalogueCandidates,program_id:p.program_id,program_code:p.program_code,program_name:p.program_name,faculty:p.faculty_name,faculty_code:p.faculty_code,study_level:p.study_level,qualification_level:({Bachelor:'undergraduate',Master:'postgraduate',PhD:'postgraduate',Foundation:'foundation'})[p.study_level],study_mode:p.study_mode||null,duration:p.duration||null,subjects:subjects.filter(s=>s.program_id===p.program_id).map(s=>(s.subject_code?s.subject_code+' ':'')+s.subject_name),career_prospects:careers.filter(s=>s.program_id===p.program_id).map(s=>s.career_title),official_source_url:p.official_source_url,sources:p.official_source_url?[p.official_source_url]:[],admissionConfirmed:false}))}
 async searchPrograms({faculty,study_level,program_name,field,allowAll=false}={}){
  if(!faculty&&!study_level&&!program_name&&!field&&!allowAll)return[];
  let rows=await this.allProgrammes();if(program_name)rows=R.resolve(rows,program_name);
  if(faculty)rows=rows.filter(r=>R.norm(r.faculty).includes(R.norm(faculty))||R.norm(r.faculty_code)===R.norm(faculty));
  if(study_level)rows=rows.filter(r=>R.norm(r.study_level)===R.norm(study_level));
  if(field)rows=rows.filter(r=>R.norm(r.program_name).includes(R.norm(field)));
  return rows;
 }
 async choices(text){return R.resolve(await this.allProgrammes(),text)}
 async comparisonGroups(names,raw=''){const legs=R.comparisonLegs(raw)||names;if(!Array.isArray(legs)||legs.length!==2)return[];const all=await this.allProgrammes();return legs.map(label=>({label,choices:R.resolve(all,label)}))}
 async comparePrograms(names,raw=''){const groups=await this.comparisonGroups(names,raw);if(groups.length!==2)return[];if(groups.some(g=>g.choices.length!==1)){const e=Error('Programme clarification required');e.code=groups.some(g=>!g.choices.length)?'UNKNOWN_PROGRAMME':'AMBIGUOUS_PROGRAMME';e.groups=groups;e.choices=groups.flatMap(g=>g.choices);throw e}const rows=groups.map(g=>g.choices[0]);if(rows[0].program_id===rows[1].program_id){const e=Error('Distinct offerings required');e.code='DUPLICATE_PROGRAMME';throw e}return rows}
}
module.exports={createProgramService:db=>new ProgramService(db)};
