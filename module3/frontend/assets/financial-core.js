export function createRequestSlot(onCancel = () => {}) {
  let generation = 0;
  let controller;
  return {
    cancel() {
      generation++;
      controller?.abort();
      onCancel();
    },
    start() {
      this.cancel();
      controller = new AbortController();
      const version = generation;
      return { signal: controller.signal, current: () => generation === version && !controller.signal.aborted };
    }
  };
}

export function money(value) {
  return typeof value === 'string' && /^\d+\.\d{2}$/.test(value)
    ? 'RM' + value.replace(/\B(?=(\d{3})+\.)/g, ',') : 'Unavailable';
}

export function safeSourceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function buildFacts(form, programmeId, studentCategory) {
  const facts = { programmeId, studentCategory };
  for (const key of ['qualification', 'intakeId', 'applicationDate']) {
    if (form.get(key)) facts[key] = form.get(key);
  }
  if (form.get('admitted')) facts.admitted = form.get('admitted') === 'true';
  const gradeCount = form.get('gradeACount');
  if (['STPM', 'A-Level', 'UEC'].includes(facts.qualification) && gradeCount !== null && gradeCount !== '') facts.gradeACount = Number(gradeCount);
  if (facts.qualification === 'Foundation' && form.get('cgpa')) facts.cgpa = form.get('cgpa');
  return facts;
}

export function buildEstimate(form, courses, electiveGroups, studentCategory, capability) {
  const programmeId = form.get('programmeId');
  if (!capability?.simulationAvailable || capability.programmeId !== programmeId) throw new Error('This programme is outside the current prototype scope.');
  const scope = form.get('scope');
  if (!['courses', 'trimester', 'programme'].includes(scope)) throw new Error('Select an estimation scope.');
  const request = { programmeId, studentCategory, scope, variantId:capability.variantId, modelVersion:capability.modelVersion };
  if (scope === 'trimester' || (scope === 'courses' && form.get('term'))) request.term = Number(form.get('term'));
  if (scope === 'courses') {
    request.courseCodes = form.getAll('courseCodes');
    if (!request.courseCodes.length || request.courseCodes.some(code => !courses.some(course => course.courseCode === code))) throw new Error('Select at least one supported course.');
  } else {
    request.electives = {};
    for (const group of electiveGroups) {
      const chosen = form.getAll('elective-' + group.id);
      if (chosen.length !== group.requiredChoicesInModel || chosen.some(code => !group.courseCodes.includes(code))) throw new Error('Choose exactly ' + group.requiredChoicesInModel + ' course(s) for ' + group.id + '.');
      request.electives[group.id] = chosen;
    }
  }
  const selected = new Set(scope === 'courses' ? request.courseCodes : courses.map(course => course.courseCode));
  request.transfers = [];
  request.exemptions = [];
  for (const course of courses) {
    const creditValue = form.get('transfer-' + course.courseCode);
    const replacement = form.get('replacement-' + course.courseCode);
    if ((!creditValue || creditValue === '0') && !replacement) continue;
    if (!selected.has(course.courseCode)) throw new Error('Adjustments require a selected course.');
    if (Number(creditValue) > 0) request.transfers.push({ courseCode: course.courseCode, approved: true, approvedCredits: Number(creditValue) });
    if (replacement) request.exemptions.push({ courseCode: course.courseCode, approved: true, replacementCode: replacement });
  }
  request.includePeriodCharges = form.get('includePeriodCharges') === 'on';
  request.includeDeposit = form.get('includeDeposit') === 'on';
  request.includeTax = studentCategory === 'international' && form.get('includeTax') === 'on';
  return request;
}
