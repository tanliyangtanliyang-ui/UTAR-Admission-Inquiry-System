
'use strict';

const { cents, decimal, round } = require('./money');
const {
  readReference,
  CLASS
} = require('../academic-reference');

const CLASSIFICATION = 'academic_budget_planning';
const VERSION = 'programme-budget-v1';
class BudgetInputError extends Error { constructor(message){super(message);this.name='BudgetInputError';} }

const REQUIRED_FIELDS = [
  'mode',
  'offeringId',
  'studentCategory',
  'planningMonths',
  'monthlyLivingExpenses',
  'additionalExpenses',
  'personalBudget',
  'hypotheticalScholarship',
  'hypotheticalLoan'
];

const ALLOWED_FIELDS = [
  ...REQUIRED_FIELDS,
  'studyMode'
];

function validateInput(input) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new BudgetInputError('Budget input must be an object');
  }

  if (
    Object.keys(input).some(
      key => !ALLOWED_FIELDS.includes(key)
    ) ||
    REQUIRED_FIELDS.some(
      key => !Object.hasOwn(input, key)
    )
  ) {
    throw new BudgetInputError(
      'Missing or unsupported budget input fields'
    );
  }

  if (input.mode !== 'academic_reference') {
    throw new BudgetInputError(
      'Explicit academic_reference mode is required'
    );
  }

  if (
    typeof input.offeringId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/
      .test(input.offeringId)
  ) {
    throw new BudgetInputError('Invalid offering identifier');
  }

  if (
    !['Malaysian', 'international']
      .includes(input.studentCategory)
  ) {
    throw new BudgetInputError('Invalid student category');
  }

  if (
    Object.hasOwn(input, 'studyMode') &&
    !['full_time', 'part_time'].includes(input.studyMode)
  ) {
    throw new BudgetInputError('Invalid study mode');
  }

  if (
    !Number.isSafeInteger(input.planningMonths) ||
    input.planningMonths < 1 ||
    input.planningMonths > 240
  ) {
    throw new BudgetInputError(
      'Planning duration must be 1–240 months'
    );
  }

  try { return {
    monthly: cents(input.monthlyLivingExpenses),
    additional: cents(input.additionalExpenses),
    budget: cents(input.personalBudget),
    scholarship: cents(input.hypotheticalScholarship),
    loan: cents(input.hypotheticalLoan)
  }; } catch(error){ if(error instanceof RangeError)throw new BudgetInputError(error.message);throw error; }
}

function unavailable(reason, detail = null) {
  return {
    schemaVersion: 1,
    plannerVersion: VERSION,
    status: 'unavailable',
    classification: CLASSIFICATION,
    reason,
    detail,
    totals: null,
    officialCalculationsEnabled: false
  };
}

function calculateBudget(input, { readReference: reader = readReference, postgraduate = false } = {}) {
  const version=postgraduate?'postgraduate-total-budget-v1':VERSION;
  const unavailable=(reason,detail=null)=>({...moduleUnavailable(reason,detail),plannerVersion:version});
  const amounts = validateInput(input);

  const selectors = {
    offeringId: input.offeringId,
    studentCategory: input.studentCategory
  };

  if (input.studyMode) {
    selectors.studyMode = input.studyMode;
  }

  const reference = reader(
    'indicative_fee',
    selectors
  );

  if (
    reference.status !== 'available' ||
    reference.classification !== CLASS
  ) {
    return unavailable(
      reference.reason || 'fee_reference_unavailable',
      reference.unavailability || null
    );
  }

  if (reference.records.length !== 1) {
    return unavailable(
      'unique_fee_reference_required'
    );
  }

  const fee = reference.records[0];

  if (
    fee.classification !== CLASS ||
    fee.kind !== 'indicative_fee' ||
    fee.academicOffering?.offeringId !== input.offeringId ||
    fee.scope?.studentCategory !== input.studentCategory ||
    (
      input.studyMode &&
      fee.scope?.studyVariant !== input.studyMode
    ) ||
    fee.feeApplicability?.amountKind !==
      'indicative_total_programme_fee' ||
    fee.data?.currency !== 'MYR'
  ) {
    return unavailable('incompatible_fee_reference');
  }

  let structure=null,programmeSources=[];
  if(postgraduate){
    const p=reader('programme',{offeringId:input.offeringId});
    if(p.status!=='available'||!p.records.length||p.records.some(r=>r.academicOffering?.offeringId!==input.offeringId))return unavailable('programme_structure_unavailable');
    structure=require('./postgraduate-planning').postgraduateStructure(p.records[0]);
    if(!structure)return unavailable('supported_postgraduate_route_required');
    programmeSources=p.records[0].sources;
  }
  // Preserve the original undergraduate endpoint's public contract.
  if (
    !postgraduate && fee.academicOffering.qualificationLevel ===
      'postgraduate'
  ) {
    return unavailable(
      'postgraduate_planning_deferred'
    );
  }

  const programmeFee = cents(fee.data.amount);

  if (amounts.scholarship > programmeFee) {
    throw new BudgetInputError(
      'Hypothetical scholarship exceeds programme fee'
    );
  }

  const livingExpenses =
    amounts.monthly * BigInt(input.planningMonths);

  const grossCost =
    programmeFee +
    livingExpenses +
    amounts.additional;

  const netCost =
    grossCost - amounts.scholarship;

  const availableFunding =
    amounts.budget + amounts.loan;

  const balance =
    availableFunding - netCost;

  const shortfall =
    balance < 0n ? -balance : 0n;

  const surplus =
    balance > 0n ? balance : 0n;

  return {
    schemaVersion: 1,
    plannerVersion: version,
    ...(structure?{financialStructure:structure}:{}),
    status: 'available',
    classification: CLASSIFICATION,
    currency: 'MYR',

    programme: {
      offeringId: fee.academicOffering.offeringId,
      programmeId:
        fee.academicOffering.referenceProgrammeId,
      label: fee.academicOffering.displayLabel,
      campus: fee.academicOffering.campus,
      qualificationLevel:
        fee.academicOffering.qualificationLevel,
      deliveryVariant:
        fee.academicOffering.deliveryVariant,
      studentCategory: fee.scope.studentCategory,
      feeStudyVariant: fee.scope.studyVariant,
      intakeStatus: 'unknown'
    },

    assumptions: {
      planningMonths: input.planningMonths,
      monthlyLivingExpenses: decimal(amounts.monthly),
      additionalExpenses: decimal(amounts.additional),
      personalBudget: decimal(amounts.budget),
      hypotheticalScholarship:
        decimal(amounts.scholarship),
      hypotheticalLoan: decimal(amounts.loan)
    },

    coverage: netCost===0n?{percentage:null,barPercent:0,status:'zero_cost'}:{percentage:decimal(round(availableFunding*1000n,netCost),1),barPercent:Number(availableFunding>=netCost?1000n:round(availableFunding*1000n,netCost))/10,status:shortfall>0n?'shortfall':surplus>0n?'surplus':'exactly_funded'},

    totals: {
      indicativeProgrammeFee: decimal(programmeFee),
      livingExpenses: decimal(livingExpenses),
      additionalExpenses: decimal(amounts.additional),
      grossPlanningCost: decimal(grossCost),
      hypotheticalScholarship:
        decimal(amounts.scholarship),
      netPlanningCost: decimal(netCost),
      personalBudget: decimal(amounts.budget),
      hypotheticalLoan: decimal(amounts.loan),
      availableFunding: decimal(availableFunding),
      fundingShortfall: decimal(shortfall),
      fundingSurplus: decimal(surplus)
    },

    reference: {
      recordId: fee.id,
      versionId: fee.versionId,
      feeEffectivePeriod:
        fee.feeApplicability.feeEffectivePeriod ?? null,
      variationPercent:
        fee.data.variationPercent ?? null,
      taxNote: fee.data.taxNote ?? null,
      sources: [...new Map([...fee.sources,...programmeSources].map(s=>[s.sourceId,s])).values()],
      limitations: fee.limitations
    },

    limitations: [
      ...(structure?['Total-budget planning only; annual, semester and milestone charges are unavailable.','Published candidature is reference information; your planning duration does not confirm candidature or extension charges.','Extension, thesis/examination and international additional charges are unknown and are not treated as zero.']:[]),
      'Academic planning scenario, not an official quotation.',
      'Planning duration is a user assumption.',
      'Scholarship and loan amounts are hypothetical.',
      'Loans provide funding and do not reduce study costs.',
      'Tax and deposit inclusion are not established.',
      'Unspecified additional costs are not calculated.',
      'No individual eligibility or award is determined.'
    ],

    officialCalculationsEnabled: false,
    detailedSimulationAuthorized: false,
    eligibilityDetermination: 'not_evaluated'
  };
}

const moduleUnavailable=unavailable;
function planProgrammeBudget(input,options){return calculateBudget(input,options);}
function planPostgraduateBudget(input,options){return calculateBudget(input,{...options,postgraduate:true});}
module.exports = {
  BudgetInputError,
  planProgrammeBudget,
  planPostgraduateBudget,
  CLASSIFICATION,
  VERSION
};
