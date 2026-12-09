'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');

function element(tag,text,className){
 return{
  tag,text:text==null?'':String(text),className:className||'',children:[],attributes:{},
  classList:{add(value){this.owner.className=(this.owner.className+' '+value).trim()},owner:null},
  append(...children){this.children.push(...children)},
  replaceChildren(...children){this.text='';this.children=children},
  setAttribute(name,value){this.attributes[name]=value}
 };
}
function ui(){
 return{
  el(tag,text,className){const node=element(tag,text,className);node.classList.owner=node;return node},
  link(text,url){const node=element('a',text);node.href=url;return node}
 };
}
function descendants(node){return[node,...node.children.flatMap(descendants)]}
function textContent(node){return descendants(node).map(child=>child.text).join(' ')}

test('housing filters combine room type, required amenities and range ceilings',async()=>{
 const {filterHousingDirectory,housingComparisonAction}=await import('../../module1/backend/public/specialized-providers.mjs');
 const listings=[
  {id:1,room_types:['Single','Studio'],amenities:['Wi-Fi','Laundry'],distance_km:1,monthly_rent:300},
  {id:2,room_type:'Studio',amenities:['Wi-Fi','Laundry'],distance_km:2,rent_from:350,rent_to:420},
  {id:3,room_type:'Studio',amenities:['Wi-Fi'],distance_km:1,monthly_rent:200},
  {id:4,amenities:['Wi-Fi','Laundry'],distance_km:1,monthly_rent:200},
 ];
 const filters={roomType:'Studio',amenities:['Wi-Fi','Laundry'],budget:'400',distance:'2'};
 const result=filterHousingDirectory(listings,filters);
 assert.deepEqual(result.records.map(record=>record.id),[1]);
 assert.deepEqual(result.housingAlternatives.map(record=>[record.id,record.filterMatch]),[[2,'possible']]);
 assert.equal(housingComparisonAction(result.records),null);
 const widened=filterHousingDirectory(listings,{...filters,budget:'450'});
 assert.deepEqual(housingComparisonAction(widened.records).choices.map(choice=>choice.id),['1','2']);
});

test('club directory filters in the same message and preserves the selection on rerender',async()=>{
 const {renderSpecialized}=await import('../../module1/backend/public/specialized-view.mjs');
 const controls=ui(),root=controls.el('div');
 const create=controls.el;
 let change;
 controls.el=(...args)=>{
  const node=create(...args);
  if(node.tag==='select')node.addEventListener=(_event,listener)=>{change=listener};
  return node;
 };
 const records=require('../fixtures/student-clubs.json').filter(club=>club.campus==='Sungai Long');
 const message={module:'module4',data:{campus:'Sungai Long',clubDirectory:true,records}};
 renderSpecialized(root,message,controls);
 const select=descendants(root).find(node=>node.tag==='select');
 const cards=node=>descendants(node).filter(child=>child.tag==='article');
 assert.equal(cards(root).length,0);
 select.value='Course-based';
 change();
 const courseBased=records.filter(club=>club.category==='Course-based');
 assert.equal(cards(root).length,courseBased.length);
 assert.equal(descendants(root).filter(node=>node.tag==='a').length,courseBased.length+courseBased.filter(club=>club.details_url).length);
 select.value='Non-course-based';
 change();
 assert.equal(cards(root).length,records.length-courseBased.length);
 assert.equal(descendants(root).find(node=>node.tag==='select'),select);
 const rebuilt=controls.el('div');
 renderSpecialized(rebuilt,message,controls);
 assert.equal(descendants(rebuilt).find(node=>node.tag==='select').value,'Non-course-based');
 assert.equal(cards(rebuilt).length,cards(root).length);
});

test('housing comparison places the selected properties in columns with corresponding values',async()=>{
 const {renderSpecialized}=await import('../../module1/backend/public/specialized-view.mjs');
 const controls=ui(),root=controls.el('div');
 renderSpecialized(root,{module:'module4',data:{housingComparison:true,records:[
  {name:'Danish House',rent_from:185,rent_to:380,distance_km:1.6,source_url:'https://utar.edu.my/'},
  {name:'Champs Elysees',distance_km:2.4}
 ]}},controls);
 const table=descendants(root).find(node=>node.tag==='table');
 const [,head,body]=table.children;
 assert.deepEqual(head.children[0].children.map(cell=>cell.text),['Feature','Danish House','Champs Elysees']);
 const [rent,distance]=body.children.slice(1,3);
 assert.deepEqual(rent.children.slice(1).map(cell=>cell.textContent),['RM185–380','Needs confirmation']);
 assert.deepEqual(distance.children.slice(1).map(cell=>cell.textContent),['1.6 km','2.4 km']);
 assert.equal(descendants(table).find(node=>node.tag==='a').href,'https://utar.edu.my/');
 assert.equal(descendants(root).some(node=>node.tag==='article'),false);
});

test('housing comparison waits for two distinct choices and submits the selected pair',async()=>{
 const {renderHousingComparisonPicker}=await import('../../module1/backend/public/specialized-view.mjs');
 const controls=ui(),create=controls.el,submitted=[];
 controls.el=(...args)=>{
  const node=create(...args);
  node.events={};
  node.value='';
  node.addEventListener=(name,fn)=>{node.events[name]=fn};
  node.focus=()=>{};
  Object.defineProperty(node,'options',{get:()=>node.children});
  return node;
 };
 const picker=renderHousingComparisonPicker({
  label:'Compare housing options',
  choices:[{id:'1',name:'Danish House'},{id:'2',name:'JHostel'},{id:'3',name:'WeStay'}]
 },controls,action=>submitted.push(action));
 const [toggle,form]=picker.children;
 const [first,second]=descendants(form).filter(node=>node.tag==='select');
 const submit=form.children.at(-1);
 const submitForm=()=>form.events.submit({preventDefault(){}});

 assert.equal(form.hidden,true);
 toggle.events.click();
 assert.equal(form.hidden,false);
 assert.equal(first.value,'');
 assert.equal(second.value,'');
 first.value='2';
 form.events.change();
 assert.equal(submit.disabled,true);
 assert.equal(second.options.find(option=>option.value==='2').disabled,true);
 second.value='2';
 form.events.change();
 submitForm();
 assert.equal(submit.disabled,true);
 assert.deepEqual(submitted,[]);
 second.value='3';
 form.events.change();
 assert.equal(submit.disabled,false);
 submitForm();
 assert.deepEqual(submitted,[{type:'campusCompare',ids:['2','3']}]);
});

test('admission eligibility is a concise summary with expandable criteria and sources',async()=>{
 const {renderSpecialized}=await import('../../module1/backend/public/specialized-view.mjs');
 const root=element('div');
 root.classList.owner=root;
 renderSpecialized(root,{module:'module2',data:{
  answer:{text:'Long duplicated plain-text result that should not be rendered.',card:{
   type:'eligibility',status:'Meets the published requirements',
   items:[
    {label:'Foundation CGPA',ok:true,value:'3.50',source:'https://example.invalid/entry',note:null},
    {label:'English requirement',ok:null,value:null,source:'https://example.invalid/english',note:'Confirm with admissions.'}
   ]
  }},
  notice:'Retained admission guidance only.'
 }},ui());
 const nodes=descendants(root),content=textContent(root);
 assert(content.includes('Meets the published requirements'));
 assert(content.includes('1 met · 0 not met · 1 need confirmation'));
 assert(content.includes('Review assessment criteria (2)'));
 assert(content.includes('Sources (2)'));
 assert(!content.includes('Long duplicated plain-text result'));
 assert.equal(nodes.find(node=>node.className.includes('uc-admission-result')).attributes['aria-label'],'Hypothetical eligibility result');
});

test('application-step responses render as a readable ordered list',async()=>{
 const {renderSpecialized}=await import('../../module1/backend/public/specialized-view.mjs');
 const root=element('div');
 root.classList.owner=root;
 renderSpecialized(root,{module:'module2',data:{
  answer:{text:'Duplicate numbered prose.',card:{type:'steps',steps:[{no:1,text:'Submit the application.',verify:true,source:'https://example.invalid/apply'}]}}
 }},ui());
 const nodes=descendants(root),content=textContent(root);
 assert(content.includes('Application steps'));
 assert(content.includes('Submit the application.'));
 assert(content.includes('Confirm this step with admissions.'));
 assert(!content.includes('Duplicate numbered prose.'));
 assert.equal(nodes.find(node=>node.tag==='ol').children.length,1);
});

test('admission date cards distinguish commencement dates from deadlines',async()=>{
 const {renderSpecialized}=await import('../../module1/backend/public/specialized-view.mjs');
 const root=element('div');
 root.classList.owner=root;
 renderSpecialized(root,{module:'module2',data:{
  answer:{text:'Duplicate date prose.',card:{type:'dates',dates:[
   {label:'Semester commencement',kind:'commencement',close_date:'2027-01-10',days:30,source:'https://example.invalid/semester'},
   {label:'Application deadline',kind:'deadline',close_date:'2027-01-20',days:40,source:'https://example.invalid/deadline'}
  ]}}
 }},ui());
 const content=textContent(root);
 assert(content.includes('Starts on 2027-01-10 · 30 days from today'));
 assert(content.includes('Closes 2027-01-20 · 40 days remaining'));
 assert(!content.includes('Duplicate date prose.'));
});

test('an eligibility response without matching rules does not show zero counts',async()=>{
 const {renderSpecialized}=await import('../../module1/backend/public/specialized-view.mjs');
 const root=element('div');
 root.classList.owner=root;
 renderSpecialized(root,{module:'module2',data:{
  answer:{text:'No matching rule.',card:{type:'eligibility',status:'Check with admissions office',items:[]}}
 }},ui());
 const content=textContent(root);
 assert(content.includes('No matching published criteria were found.'));
 assert(!content.includes('0 met'));
});

test('compact funding renderer cleans benefits, shows full benefit details and nests conditions',async t=>{
 const fs=require('node:fs'),path=require('node:path');
 const prevDoc=globalThis.document,prevSec=globalThis.UniChatSecurity;
 globalThis.document={createElement:tag=>{const node=element(tag);node.classList.owner=node;Object.defineProperty(node,'textContent',{set(v){this.text=String(v);this.children=[];},get(){return textContent(this);}});return node;}};
 globalThis.UniChatSecurity={safeUrl:url=>typeof url==='string'&&url.startsWith('https://')?url:null};
 t.after(()=>{if(prevDoc===undefined)delete globalThis.document;else globalThis.document=prevDoc;if(prevSec===undefined)delete globalThis.UniChatSecurity;else globalThis.UniChatSecurity=prevSec;});
 const modUrl=file=>`data:text/javascript;base64,${Buffer.from(fs.readFileSync(file,'utf8')).toString('base64')}`;
 const core=modUrl(path.resolve(__dirname,'../../module3/frontend/assets/financial-core.js'));
 const refCore=modUrl(path.resolve(__dirname,'../../module3/frontend/assets/reference-core.js'));
 const renderersSrc=fs.readFileSync(path.resolve(__dirname,'../../module3/frontend/assets/renderers.js'),'utf8')
  .replace("'./financial-core.js'",JSON.stringify(core))
  .replace("'./reference-core.js'",JSON.stringify(refCore));
 const renderersUrl=`data:text/javascript;base64,${Buffer.from(renderersSrc).toString('base64')}`;
 const formsSrc=fs.readFileSync(path.resolve(__dirname,'../../module1/backend/public/financial-forms.mjs'),'utf8')
  .replace("'/module3/assets/renderers.js'",JSON.stringify(renderersUrl));
 const formsUrl=`data:text/javascript;base64,${Buffer.from(formsSrc).toString('base64')}`;
 const viewSrc=fs.readFileSync(path.resolve(__dirname,'../../module1/backend/public/financial-view.mjs'),'utf8')
  .replace("'/module3/assets/renderers.js'",JSON.stringify(renderersUrl))
  .replace("'./financial-forms.mjs'",JSON.stringify(formsUrl));
 const {renderFinancial}=await import(`data:text/javascript;base64,${Buffer.from(viewSrc).toString('base64')}`);

 const root=element('div');
 root.classList.owner=root;
 renderFinancial(root,{
  type:'official',
  resource:'information/scholarships',
  data:{
   status:'available',
   classification:'academic_reference_information',
   records:[{
    id:'current:scholarship_information:20b569007a6a2c18cc36868e',
    versionId:'364',
    availabilityCategory:'recurring_or_continuous',
    data:{
     title:'Yayasan Hartalega Scholarship',
     benefit:'- The Scholarship Programme shall support the student with the programme of study including the necessary programme fees as well as the cost of living until graduation of the student - Industrial placement and permanent employment opportunities will be given to the student within 12 months from the completion of their respective programme of study',
     conditions:['- Open to Malaysian citizen from age 17-25 years old - Academic requirements: Minimum 3As or CGPA 3.33 in STPM/Matriculation/A-Level/Foundation/Diploma The student shall obtain CGPA of at least 3.33 for 1st semester degree result Enrolled into the programme of study as first degree on full time basis at UTAR Active participation in extracurricular/sport activities - Preferred programme of study: a) Engineering (Chemical Engineering, Mechanical Engineering) b) Information Technology (Computer Engineering, Software Engineering)']
    },
    sources:[{url:'https://study.utar.edu.my/scholarships.php',collectedAt:'2026-12-04T00:00:00Z'}],
    limitations:[]
   }]
  }
 },{});
 const content=textContent(root);
 assert(content.includes('Benefits & coverage'));
 assert(content.includes('Eligibility & conditions'));
 assert(content.includes('Industrial placement and permanent employment opportunities'));
 assert(!/\s-\s+The Scholarship/.test(content));
 const lists=descendants(root).filter(n=>n.tag==='ul');
 assert(lists.length>=3);
});
