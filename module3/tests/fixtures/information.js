'use strict';
// FICTIONAL ENGINEERING FIXTURES. No actual university amounts, reviewers,
// accounts, candidate files, publication operations or database connections.
function informationFixtures(now=Date.now()) {
  const iso=delta=>new Date(now+delta).toISOString();
  const date=delta=>iso(delta).slice(0,10);
  const programmes=[['utar-ise-kampar','Information Systems Engineering','Kampar',['IG','ISE'],'12345.67'],['utar-se-sungai-long','Software Engineering','Sungai Long',['Bachelor of Science (Honours) Software Engineering'],'15000.01'],['utar-cs-kampar','Computer Science','Kampar',[],'17000.02']];
  const rows=[];
  function record(kind,id,programmeId,studentCategory,payload,variant='full_time') {
    return {classification:'engineering_test_fixture',id,versionId:id+'-v1',kind,scope:{programmeId,studentCategory,studyVariant:variant,intakeStatus:programmeId==='utar-cs-kampar'?'confirmed':'unknown',intakeId:programmeId==='utar-cs-kampar'?'fixture-2026-june':null},payload,
      publication:{status:'published',decision:'approved',authorId:'fixture-contributor',reviewerId:'fixture-independent-role',contributorIds:['fixture-contributor'],publishedAt:iso(-30000),reviewedAt:iso(-60000),from:date(-86400000),to:date(86400000*30)},
      limitations:['FICTIONAL ENGINEERING FIXTURE — not UTAR financial information.','Fixture-only applicability and publication witnesses; no actual human approval.'],
      evidence:[{sourceId:'fixture-source',url:'https://official.example.invalid/engineering-fixture',title:'Fictional engineering source',collectedAt:iso(-120000),checkedAt:iso(-30000),reviewedAt:iso(-90000),validUntil:iso(86400000),approved:true,accessible:true,freshnessEnabled:true,maxCheckAgeHours:24,maxReviewAgeDays:7,effectivePeriod:'Engineering test scenario only'}]};
  }
  for(const [id,name,campus,aliases,amount] of programmes)for(const category of ['Malaysian','international']) {
    rows.push(record('programme','fixture-programme-'+id,id,category,{title:'Engineering fixture · '+name,name,campus,aliases,faculty:'Fictional faculty',duration:'Three fictional years',credits:null,mqaReference:null,studyVariants:[{id:'full_time',label:'Full time'}],intakes:id==='utar-cs-kampar'?[{id:'fixture-2026-june',label:'June 2026',startsOn:'2026-06-15'}]:[]}));
    rows.push(record('indicative_fee','fixture-fee-'+id+'-'+category,id,category,{title:'Engineering fixture · Indicative fees',amount:category==='Malaysian'?amount:'22000.03',currency:'MYR',variationPercent:'10.00',taxNote:'Fictional tax disclosure only; no tax calculated.'}));
    rows.push(record('financial_assistance','fixture-loan',id,category,{title:'Engineering fixture · Study loan',routeType:'loan',description:'A fictional funding referral. No amount guaranteed.',conditions:['Provider assessment required.']}));
    rows.push(record('financial_assistance','fixture-withdrawal',id,category,{title:'Engineering fixture · Savings withdrawal',routeType:'savings_withdrawal',description:'Use of fictional member savings, not a scholarship.',conditions:[]}));
    rows.push(record('scholarship_information','fixture-merit',id,category,{title:'Engineering fixture · Merit award',sponsor:'Fictional sponsor',conditions:['A qualification condition requires review.'],benefit:null,durationNote:null,renewal:null,deadline:null,availability:'Conditions incomplete; award not guaranteed',stacking:'No assumed stacking'}));
    rows.push(record('scholarship_information','fixture-closed',id,category,{title:'Engineering fixture · Closed award',sponsor:'Fictional sponsor',conditions:[],benefit:'Fictional tuition-only benefit; not applied',durationNote:null,renewal:null,deadline:'Closed in this engineering scenario',availability:'closed',stacking:null}));
    if(category==='international')rows.push(record('fee_group','fixture-computing-group',id,category,{title:'Engineering fixture · Shared computing fee range',currency:'MYR',programmeIds:programmes.map(p=>p[0]),tuition:{minimum:'18000.00',maximum:'19000.00'},otherFees:{minimum:'2000.00',maximum:'2000.00'},totalFees:{minimum:'20100.00',maximum:'21200.00'},taxNote:'Fictional range; components deliberately not reconciled.'}));
  }
  rows.push(record('programme','fixture-ise-part-time','utar-ise-kampar','Malaysian',{title:'Engineering fixture · ISE part time',name:'Information Systems Engineering',campus:'Kampar',aliases:['IG'],faculty:null,duration:'Fictional part-time duration',credits:null,mqaReference:null,studyVariants:[{id:'part_time',label:'Part time'}],intakes:[]},'part_time'));
  rows.push(record('indicative_fee','fixture-ise-part-time-fee','utar-ise-kampar','Malaysian',{title:'Engineering fixture · Part-time indicative fees',amount:'14000.04',currency:'MYR',variationPercent:null,taxNote:null},'part_time'));
  return rows;
}
function createFixtureReader(options={}) {
  if(Object.keys(options).some(k=>!['records'].includes(k)))throw new Error('Memory fixtures cannot target a database or publish records.');
  const records=options.records||informationFixtures();
  return Object.freeze({engineeringFixtures:true,storage:'memory',async readPublishedInformation({kind}){return structuredClone(records.filter(r=>r.kind===kind));}});
}
module.exports={informationFixtures,createFixtureReader};
