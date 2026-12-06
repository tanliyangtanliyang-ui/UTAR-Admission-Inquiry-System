// Deterministic Phase 4 scenarios captured before registry refactoring.
const facts={qualification:'STPM',gradeACount:4,intakeId:'simulation-cohort',admitted:true,applicationDate:'2026-12-05'};
const base={mode:'simulation',programmeId:'utar-ise-kampar',studentCategory:'Malaysian',scope:'programme'};
const scenarios=[
 ['MY programme',{}],['INT programme',{studentCategory:'international'}],
 ['MY course',{scope:'courses',courseCodes:['UCCA3053']}],['INT course tax',{studentCategory:'international',scope:'courses',courseCodes:['UCCA3053'],includeTax:true}],
 ['MY term',{scope:'trimester',term:1}],['INT term',{studentCategory:'international',scope:'trimester',term:2}],
 ['Alternate elective',{electives:{option2:['UCCD3084']}}],
 ['Partial transfer',{scope:'trimester',term:1,transfers:[{courseCode:'UCCD1004',approved:true,approvedCredits:2}]}],
 ['Full course transfer',{scope:'courses',courseCodes:['UCCA3053'],transfers:[{courseCode:'UCCA3053',approved:true,approvedCredits:3}]}],
 ['Twelve credits',{scope:'courses',courseCodes:['UCCD1004','UCCD1024','UCCN1004'],transfers:['UCCD1004','UCCD1024','UCCN1004'].map(courseCode=>({courseCode,approved:true,approvedCredits:4}))}],
 ['Exemption',{scope:'courses',courseCodes:['UCCA3053'],exemptions:[{courseCode:'UCCA3053',replacementCode:'UCCD2063',approved:true}]}],
 ['No optional charges',{includePeriodCharges:false,includeDeposit:false}],['No deposit',{includeDeposit:false}],['INT programme tax',{studentCategory:'international',includeTax:true}],
 ...['sim-merit','sim-fixed','sim-discretionary'].map(id=>[id,{scholarships:{facts,awardIds:[id]}}]),
 ['Permitted pair',{scholarships:{facts,awardIds:['sim-tuition-partner','sim-resource-partner']}}],
 ['Prohibited pair',{scholarships:{facts,awardIds:['sim-merit','sim-fixed']}}],['Missing facts',{scholarships:{facts:{},awardIds:['sim-merit']}}],
 ['CGPA boundary',{scholarships:{facts:{...facts,qualification:'Foundation',cgpa:'3.5500'},awardIds:['sim-merit']}}],
 ['Below boundary',{scholarships:{facts:{...facts,qualification:'Foundation',cgpa:'3.5499'},awardIds:['sim-merit']}}],
 ['INT merit',{studentCategory:'international',scholarships:{facts:{...facts,qualification:'A-Level',gradeACount:3},awardIds:['sim-international-merit']}}],
 ['Automatic comparisons',{scholarships:{facts}}]
].map(([name,patch])=>[name,{...base,...patch}]);
const invalid=[['unknown course',{scope:'courses',courseCodes:['OTHER1000']}],['period ten',{scope:'trimester',term:10}],['missing period',{scope:'trimester'}],['duplicate course',{scope:'courses',courseCodes:['UCCA3053','UCCA3053']}],['MY tax',{includeTax:true}],['unsupported CS',{programmeId:'utar-cs-kampar'}],['no approval',{transfers:[{courseCode:'UCCD1004',approvedCredits:2,approved:false}]}],['conflict',{transfers:[{courseCode:'UCCA3053',approvedCredits:2,approved:true}],exemptions:[{courseCode:'UCCA3053',replacementCode:'UCCD2063',approved:true}]}],['elective count',{electives:{option2:[]}}],['category facts',{scholarships:{facts:{studentCategory:'international'}}}]].map(([name,patch])=>[name,{...base,...patch}]);
module.exports={scenarios,invalid,facts,base};
