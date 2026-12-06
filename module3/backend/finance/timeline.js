'use strict';
const {cents,decimal}=require('./money');
// Aggregate one authoritative programme result; never estimate periods separately.
function buildTimeline(estimate,model){
 if(estimate.scope!=='programme')return {status:'unavailable',reason:'full_programme_estimate_required'};
 if(estimate.modelVersion!==model.modelVersion||(estimate.financialIdentity&&estimate.financialIdentity.programmeId!==model.programme.id)||new Set(model.terms.map(t=>t.term)).size!==model.terms.length)throw new Error('Timeline model identity or periods do not match');
 const fields={tuition:'tuition',mandatory_other:'mandatoryOther',processing:'processing',tax:'tax',refundable_deposit:'refundableDeposit'};
 const periods=new Map(model.terms.map(t=>[t.term,{term:t.term,year:t.modelledYear,trimesterInYear:t.trimesterInYear,amounts:Object.fromEntries(Object.values(fields).map(k=>[k,0n])),lines:[]} ]));
 for(const line of estimate.lines){const period=periods.get(line.term),field=fields[line.category];if(!period||!field)throw new Error('Timeline contains an unsupported period or charge');period.amounts[field]+=cents(line.amount);period.lines.push(line);}
 const award=estimate.scholarships,resolved=!award||award.status==='estimated',discounts=new Map([...periods.keys()].map(t=>[t,0n]));
 if(resolved&&award)for(const benefit of award.awards)for(const allocation of benefit.allocations){if(!discounts.has(allocation.term))throw new Error('Timeline allocation period is invalid');discounts.set(allocation.term,discounts.get(allocation.term)+cents(allocation.discount));}
 for(const field of Object.values(fields)){const total=[...periods.values()].reduce((n,p)=>n+p.amounts[field],0n);if(total!==cents(estimate.totals[field]))throw new Error('Timeline does not reconcile '+field);}
 const totalDiscount=resolved?[...discounts.values()].reduce((a,b)=>a+b,0n):null;
 if(resolved&&award&&totalDiscount!==cents(award.discount))throw new Error('Timeline reduction does not reconcile');
 let grossCumulative=0n,netCumulative=0n,cashCumulative=0n;
 const rows=[...periods.values()].map(p=>{
  const a=p.amounts,gross=a.tuition+a.mandatoryOther+a.processing+a.tax,reduction=resolved?discounts.get(p.term):null,net=resolved?gross-reduction:null;
  if(resolved&&net<0n)throw new Error('Timeline contains a negative liability');grossCumulative+=gross;if(resolved){netCumulative+=net;cashCumulative+=net+a.refundableDeposit;}
  return {term:p.term,year:p.year,trimesterInYear:p.trimesterInYear,...Object.fromEntries(Object.entries(a).map(([k,v])=>[k,decimal(v)])),grossEducationalLiability:decimal(gross),grossCashRequired:decimal(gross+a.refundableDeposit),scholarshipReduction:resolved?decimal(reduction):null,netEducationalLiability:resolved?decimal(net):null,cashRequired:resolved?decimal(net+a.refundableDeposit):null,cumulativeGrossLiability:decimal(grossCumulative),cumulativeNetLiability:resolved?decimal(netCumulative):null,cumulativeCashRequired:resolved?decimal(cashCumulative):null};
 });
 const net=resolved?grossCumulative-totalDiscount:null,deposit=cents(estimate.totals.refundableDeposit);
 if(grossCumulative!==cents(estimate.totals.educationalLiability)||grossCumulative+deposit!==cents(estimate.totals.cashRequired))throw new Error('Timeline gross totals do not reconcile');
 if(resolved&&award&&(net!==cents(award.educationalLiability)||net+deposit!==cents(award.cashRequired)))throw new Error('Timeline net totals do not reconcile');
 return {status:'available',label:'Modelled costs by trimester',classification:'synthetic_simulation',modelVersion:estimate.modelVersion,financialIdentity:estimate.financialIdentity,officialPaymentSchedule:false,actualInvoiceDatesAvailable:false,resultStatus:resolved?'resolved':'scholarship_unresolved',reason:resolved?null:award.reason,periods:rows,totals:{grossEducationalLiability:decimal(grossCumulative),scholarshipReduction:resolved?decimal(totalDiscount):null,netEducationalLiability:resolved?decimal(net):null,refundableDeposit:decimal(deposit),cashRequired:resolved?decimal(net+deposit):null,grossCashRequired:decimal(grossCumulative+deposit)}};
}
module.exports={buildTimeline};
