"""Curated Phase 2C observations from retained official evidence. Offline; no DB writes.

Unknowns and conflicting observations deliberately remain separate from importable rules.
Run only after collect-official-sources.js and extract-official-evidence.py.
"""
import json
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'database/staging'
CATALOGUE = json.loads((OUT / 'sources.json').read_text(encoding='utf-8'))
SOURCES = {s['source_id']: s for s in CATALOGUE['sources']}


def evidence(source, section):
    assert SOURCES[source]['url_check']['accessible']
    return {'source_id': source, 'locator': section}


def observed(identifier, source, section, **fields):
    """Map each observation field to an inspectable source section, not just a URL."""
    return {'internal_id': identifier, **fields,
            'field_evidence': {k: evidence(source, section) for k in fields},
            'independent_approval': None, 'import_ready': False}


def package(**fields):
    return {'phase': '2C', 'as_of_date': '2026-11-28',
            'status': 'partial_collection_requires_independent_review',
            'scope': {'programme_internal_id': 'utar-ise-kampar', 'requested_alias': 'IG',
                      'campus': 'Kampar', 'intake_year': 2026,
                      'student_categories': ['Malaysian', 'international']},
            'independent_approval': None, 'database_import_authorized': False,
            'publication_authorized': False, **fields}


def save(name, content):
    (OUT / name).write_text(json.dumps(content, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


programme = observed('utar-ise-kampar', 'utar-programme', 'Programme heading and Programme Details',
    official_name='Bachelor of Information Systems (Honours) (Information Systems Engineering)',
    official_code=None, requested_alias='IG', alias_officially_verified=None,
    campus='Kampar, Perak', faculty='Faculty of Information and Communication Technology',
    study_mode='Full time', duration_years=3, teaching_language='English',
    academic_level='MQF Level 6', published_total_credits=124,
    accreditation_reference='MQA/FA14998', accreditation_from='2025-01-01',
    accreditation_to='2029-12-31', professional_body='Malaysia Board of Technologists',
    former_official_name='Bachelor of Information Systems (Honours) Information Systems Engineering',
    published_duration_components=[{'kind': 'long', 'semesters': 6, 'weeks_per_semester': 17},
                                   {'kind': 'short', 'semesters': 2, 'weeks_per_semester': 10},
                                   {'kind': 'industrial training', 'semesters': 1, 'weeks_per_semester': 12}],
    applicable_2026_structure_version=None)
for k in ['academic_level', 'published_total_credits', 'accreditation_reference', 'accreditation_from', 'accreditation_to',
          'professional_body', 'former_official_name', 'published_duration_components']:
    programme['field_evidence'][k] = evidence('mqr-fa14998', 'Qualification/accreditation table, MQA/FA14998')
for k in ['official_code', 'requested_alias', 'alias_officially_verified', 'applicable_2026_structure_version']:
    programme['field_evidence'][k] = {'source_id': 'utar-programme', 'locator': 'Programme Details; IG also appears in official flyer filename',
                                    'note': 'Requested alias is user supplied; filename alone does not establish an official programme code. Structure version not established.'}
periods = []
for label, start, end in [('February', '2026-02-02', '2026-06-14'), ('June', '2026-06-15', '2026-10-25'), ('October', '2026-10-26', '2027-01-24')]:
    periods.append(observed('academic-period-' + start, 'utar-calendar-2026',
        'Undergraduate academic calendar, 2026; updated 4 August 2026; commencement caveat',
        period_label=label, academic_period_from=start, academic_period_to=end,
        record_type='university_academic_period', ig_intake_confirmed=None, ig_commencement_date=None, ig_availability=None,
        student_category_restrictions=None, financial_period=None))
save('academic.json', package(programme=programme, confirmed_ig_2026_intakes=[],
    university_academic_periods=periods,
    registration_observations=[
        observed('registration-2022-2027', 'utar-dqa-accreditation', 'Approvals table: MQA/FA14998 / Information Systems Engineering',
                 reference='R3/481/6/0773', effective_from='2022-03-19', effective_to='2027-03-18'),
        observed('registration-2027-2032', 'utar-dqa-accreditation', 'Approvals table: MQA/FA14998 / Information Systems Engineering',
                 reference='R4/0611/6/0115', effective_from='2027-03-19', effective_to='2032-03-18')],
    unresolved_observations=[
        observed('programme-intake-labels', 'utar-programme', 'Intake field', labels=['February', 'June', 'November'], effective_year=None),
        observed('calendar-intake-caveat', 'utar-calendar-2026', 'Note below Undergraduate calendar',
                 note='New intake commencement dates may differ; general academic periods do not confirm IG admission dates.'),
        observed('current-admission-page', 'utar-intake-commencement', 'Intake/commencement table',
                 displayed_year=2027, note='Current page cannot establish 2026 IG commencement dates.')]))

fee_estimates = []
for category, amount in [('Malaysian', '58450.00'), ('international', '81950.00')]:
    fee_estimates.append(observed('current-programme-estimate-' + category.lower(), 'utar-programme',
        'Estimated Total Fees and footnotes', student_category=category, currency='MYR',
        amount=amount, value_kind='published_programme_estimate', variation_percent='10.00',
        effective_from=None, effective_to=None, confirmed_2026_intake_ids=[],
        tax_note='International estimate excludes 6% SST.' if category == 'international' else None,
        extraction_note='International RM81,950 is split by an empty inline history element in HTML.' if category == 'international' else None))
group_range = observed('international-2026-group-range', 'utar-international-fees',
    'PDF physical page 1, Computing, IT and Mathematics merged fee cells including Information Systems Engineering; page 2 footnote',
    student_category='international', currency='MYR', effective_period_text='2026 February Intake Onwards',
    value_kind='published_multi_programme_range', individual_ig_amount=None,
    tuition_min_amount='61122.00', tuition_max_amount='63183.00', other_fees_amount='14340.00',
    total_min_amount='75500.00', total_max_amount='77550.00',
    excludes=['student visa application fees', '6% SST'],
    note='Merged cells cover multiple programmes. Range endpoints must not be assigned to IG. Published totals must not be reconstructed from unrelated line items.')
charges = []
for code, label, amount, frequency, refundable in [
    ('registration', 'Registration Fee', '954.00', 'once upon entering a programme', None),
    ('administration-i', 'Administrative Fee (I)', '4770.00', 'once upon entering a programme', None),
    ('administration-ii', 'Administrative Fees (II)', '4240.00', 'upon registration of a programme', None),
    ('caution', 'Caution Money (Refundable)', '500.00', 'upon registration of a programme', True),
    ('resource', 'Resource Centre Fee', '721.00', 'upon registration and in subsequent year', None),
    ('examination', 'Examination & Facility Fee', '552.00', 'upon registration and in subsequent year', None),
    ('activity', 'Activity & Services Fee', '297.00', 'upon registration and in subsequent year', None)]:
    charges.append(observed('international-other-' + code, 'utar-international-fees',
        'PDF physical page 2, Other Fees, Foundation/Undergraduate column and Payable column',
        fee_name=label, student_category='international', scope='general foundation/undergraduate; not a semester-specific IG quotation',
        currency='MYR', amount=amount, published_frequency=frequency, refundable=refundable,
        tax_basis_text='Fees (RM) (Inclusive of 6% SST)',
        confirmed_2026_ig_schedule_id=None, can_add_to_published_programme_total=False))
save('fees.json', package(programme_estimate_observations=fee_estimates,
    international_2026_group_observation=group_range, international_general_other_fees=charges,
    credit_transfer_charge=observed('advanced-standing-charge', 'utar-credit-transfer',
        'Processing Charges / approved course billing paragraph', currency='MYR', amount='100.00',
        published_unit='per approved credit-transfer course under Advanced Standing',
        charge_timing='At admission; reflected in student bill', tuition_reduction_rule=None),
    missing_rules={'malaysian_2026_tuition_breakdown': None, 'international_exact_ig_tuition': None,
                   'per_credit_rate': None, 'course_rates': None, 'semester_rates': None,
                   'rounding_rule': None, 'exemption_tuition_adjustment': None},
    calculation_support={'published_programme_estimate_display': 'possible with undated/effective-scope caveat and independent review',
                         '2026_international_multi_programme_range_display': 'possible as group range only',
                         'personalized_course_or_semester_estimate': 'unsupported',
                         'rate_derived_by_dividing_by_124_credits': 'prohibited; not an official fee rule',
                         'tax_calculation': 'blocked pending reconciliation of aggregate exclusion and other-fees inclusive heading'}))

lines = (ROOT / SOURCES['utar-programme-structure']['extracted_text_file']).read_text(encoding='utf-8').splitlines()
first = lines.index('YEAR 1')
last = next(i for i in range(first, len(lines)) if lines[i].startswith('Please note that this is an indicative'))
rows = lines[first:last]
# Preserve published grouping rather than guessing official course codes or semester assignments.
sections = []
choice_start = rows.index('MPU 1*')
heading = None
choice_headers = {'MPU 1*', 'MPU 1**', 'OPTION 1', 'OPTION 2', 'LIBERAL-ARTS ELECTIVE',
                  'CORE ELECTIVE', 'CO-CURRICULUM', 'NATIONAL LANGUAGE / OTHER LANGUAGE'}
for index, line in enumerate(rows):
    is_heading = line in ['YEAR 1', 'YEAR 2', 'YEAR 3'] if index < choice_start else line in choice_headers
    if is_heading:
        heading = line
        sections.append({'published_heading': line, 'published_entries': []})
    elif sections:
        sections[-1]['published_entries'].append(line)
course_groups = []
for i, section in enumerate(sections, 1):
    course_groups.append(observed(f'public-structure-group-{i:02}', 'utar-programme-structure',
        'Programme Structure / ' + section['published_heading'],
        **section, course_code=None, published_credit_hours=None, semester_number=None,
        applies_to_2026_intake=None,
        note='Literal source entries include elective placeholders, choice instructions and category restrictions; they are not all individual courses.'))
course_names = []
course_memberships = {}
placeholders = {'LIBERAL ARTS ELECTIVE', 'CORE ELECTIVE', 'OPTION 1', 'OPTION 2', 'MPU1*', 'MPU1**',
                'NATIONAL LANGUAGE / OTHER LANGUAGE', 'CO-CURRICULUM'}
for group in course_groups:
    for name in group['published_entries']:
        if name.startswith('(') or name in placeholders:
            continue
        if name not in course_names:
            course_names.append(name)
        course_memberships.setdefault(name, []).append(group['published_heading'])
course_records = [observed(f'public-course-{i:03}', 'utar-programme-structure', 'Indicative Programme Structure / published course lists',
    course_name=name, course_code=None, published_credit_hours=None, semester_number=None,
    compulsory_or_elective_status='published_choice_option' if any(g in choice_headers for g in course_memberships[name]) else None,
    published_groups=course_memberships[name], verified_2026_structure_id=None)
    for i, name in enumerate(course_names, 1)]
policies = [
    observed('credit-policy-r20', 'utar-credit-policy-r20', 'PDF physical pages 1–5, section 1 Credit Transfer; effective 5 June 2025',
        policy_reference='POL-DACE-001 R20', effective_from='2025-06-05',
        external_transfer='Credit value without grade transfer', internal_transfer='Credit value with grade transfer',
        general_vertical_diploma_to_degree_max_percent='50.00',
        general_vertical_grade_bands=[{'transfer_percent_up_to': '30.00', 'minimum_grade': 'C', 'english_minimum_grade': 'B'},
                                      {'transfer_percent_from_exclusive': '30.00', 'transfer_percent_up_to': '50.00', 'minimum_grade': 'B'}],
        curriculum_similarity_min_percent='80.00', source_credit_requirement='At least the UTAR course credit value',
        approval_conditions=['Accredited source programme', 'Faculty assessment and approval', 'Apply in first trimester; late cases subject to approval'],
        professional_programme_limits='Separate restrictions apply; do not infer that EAC engineering rules apply to IG from its name.',
        horizontal_transfer='Normally requires at least one long trimester residency; conditions and faculty decisions apply.',
        fee_reduction_amount=None, fee_reduction_automatic=None),
    observed('course-exemption-distinct', 'utar-credit-policy-r20', 'PDF physical page 6, section 2 Course Exemption',
        academic_credit_awarded=False, replacement_course_required=True,
        tuition_reduction_amount=None, tuition_reduction_automatic=None,
        note='Course exemption is distinct from credit transfer. Academic approval alone does not establish a financial reduction.')]
save('courses-and-exemptions.json', package(course_groups=course_groups, courses=course_records,
    academic_policies=policies,
    structure_conflicts=[observed('web-vs-may2025-flyer', 'utar-ig-flyer', 'PDF physical page 2, Year 1/2/3 lists; compare utar-programme-structure',
        differences=['Operating Systems: web Year 1 versus flyer Year 2',
                     'Mini Project and proposal-writing course: web Year 2 versus flyer Year 3',
                     'IT Professional Ethics: web Year 3 versus flyer Year 1',
                     'Entrepreneurship course naming and option lists differ'], selected_2026_version=None)]))

awards = []


def award(identifier, source, name, applicability, **fields):
    defaults = dict(official_name=name, provider=None, administrator='UTAR / Department of Scholarships and Financial Aid',
        programme_applicability=applicability, eligible_student_categories=None,
        qualifications=None, conditions=[], benefits=None, opening_date=None, deadline=None,
        application_window_status_as_of_collection='unknown', award_duration=None, renewal_conditions=None,
        stacking_restrictions=None, application_information_url=SOURCES[source]['url_check']['final_url'],
        direct_application_url=None)
    defaults.update(fields)
    result = observed(identifier, source, 'Named award / Eligibility, Coverage, Application and footnotes (image: full poster)', **defaults)
    awards.append(result)
    return result


top = award('top-achievers', 'utar-top-achievers-current', 'UTAR Scholarship for Top Achievers (Undergraduate)', 'confirmed_programme_inclusion',
    qualifications=[{'qualification': q, 'grade': 'A', 'number_of_grades': n, 'tuition_waiver_percent': pct}
                    for q, bands in [('STPM', [(3, '100.00'), (2, '50.00'), (1, '25.00')]),
                                     ('A-Level', [(3, '100.00'), (2, '50.00'), (1, '25.00')]),
                                     ('UEC', [(8, '100.00'), (7, '50.00'), (6, '25.00'), (5, '20.00'), (4, '10.00')])]
                    for n, pct in bands] + [
        {'qualification': 'Foundation/Matriculation/Diploma', 'cgpa_min': '3.9000', 'tuition_waiver_percent': '100.00'},
        {'qualification': 'Foundation/Matriculation/Diploma', 'cgpa_min': '3.8000', 'cgpa_max': '3.8999', 'tuition_waiver_percent': '50.00',
         'source_text': '≥ CGPA 3.8000-3.8999', 'interpretation_requires_review': True}],
    conditions=['Excludes MK FMHS programmes; IG is not in that exclusion', 'Actual examination results in one sitting',
                'Straight passes in all courses', 'No regain policy', 'Community service encouraged from January 2023; not stated as compulsory'],
    benefits={'coverage': 'tuition fee waiver', 'percentage_depends_on_qualification': True},
    deadline='Upon admission; no calendar deadline stated',
    application_window_status_as_of_collection='admission_dependent',
    application_method='Automatic based on academic results for the in-scope undergraduate programme; no application required',
    renewal_conditions=['Straight passes in all courses', 'No regain policy; numerical renewal CGPA not stated here'],
    nationality_applicability={'Malaysian': 'potential; exact award nationality rule requires review', 'international': 'unknown'})
top['new_student_only'] = True
top['field_evidence']['new_student_only'] = evidence('utar-scholarship-faq', 'PDF physical page 2, new student / subsequent high CGPA question')
top['effective_period_text'] = 'October 2024 Intake Onwards'
top['field_evidence']['effective_period_text'] = evidence('utar-scholarship-catalogue', 'Undergraduate table, Top Achievers row')
for kind in ['Sports', 'Talent']:
    award(kind.lower() + '-scholarship', 'utar-sports-talent', 'UTAR ' + kind + ' Scholarship', 'confirmed_programme_inclusion',
        eligible_student_categories=['Malaysian'], conditions=['Full-time foundation or bachelor admitted/active; not on suspension or leave',
            'State/national sporting representation' if kind == 'Sports' else 'State/national Music, Theatre, Art, Writing or other talent accepted by University',
            'University selection and approval'], benefits={'coverage': 'full or partial tuition fee waiver', 'guaranteed_percent': None},
        opening_date='2026-10-05', deadline='2026-11-15', application_window_status_as_of_collection='closed',
        renewal_conditions=['CGPA at least 2.5000 every trimester'])
award('dunkin-unity', 'utar-dunkin', "Dunkin'-UTAR Unity Scholarship", 'confirmed_programme_inclusion',
    eligible_student_categories=['Malaysian'], conditions=['Orang Asli', 'Full-time admitted/active foundation or bachelor excluding specified health/MBBS programmes',
    'Household monthly income not exceeding RM5,000', 'University selection'], household_monthly_income_max_amount='5000.00', currency='MYR',
    benefits={'coverage': 'full or partial tuition fee waiver', 'guaranteed_percent': None}, opening_date='2026-10-05', deadline='2026-11-15',
    application_window_status_as_of_collection='closed')
award('sin-chew', 'utar-sin-chew', 'Sin Chew Daily Education Fund', 'potential',
    qualifications=['STPM/A-Level 3 As', 'UEC 8 As', 'CPU at least 95% in all subjects (minimum 6)', 'South Australian Matriculation As in all subjects (minimum 5)'],
    conditions=['Below 26 on 1 January of application year', 'Extracurricular/sport achievement', 'Admitted to UTAR'],
    stacking_restrictions=['Not receiving other financial aid/awards and not bonded'],
    deadline='Two weeks after release of SPM/STPM results; actual 2026 closing date not established')
award('star-fund', 'utar-star-fund', 'The Star Education Fund Scholarship', 'potential',
    eligible_student_categories=['Malaysian'], qualifications=['Reasonably good academic results; no numeric minimum stated'],
    conditions=['Not more than 25 years old for in-scope undergraduate applicants', 'Extracurricular and sports achievement'],
    stacking_restrictions=['Not bonded to or receiving financial aid/awards from other organisations'],
    deadline='Two weeks after release of SPM/STPM results; actual 2026 closing date not established')
award('lim-goh-tong', 'utar-lim-goh-tong', 'Tan Sri (Dr) Lim Goh Tong-UTAR Scholarship Fund', 'confirmed_programme_inclusion',
    eligible_student_categories=['Malaysian'], qualifications=['STPM/A-Level 4 As', 'UEC 8 As', 'CPU at least 95% in all subjects (minimum 6)',
    'South Australian Matriculation As in all subjects (minimum 5)', 'UTAR Foundation CGPA at least 3.8000', 'TAR UMT Diploma/equivalent CGPA at least 3.8000'],
    conditions=['Admitted full-time bachelor; excludes MK FMHS programmes'],
    benefits={'coverage': 'tuition', 'maximum_percent': '100.00', 'guaranteed_percent': None},
    opening_date='2026-06-08', deadline='2026-07-05', application_window_status_as_of_collection='closed',
    award_effective_note='Successful award takes effect in following trimester')
uec = award('uec-scholarship', 'utar-uec-poster', 'UTAR UEC Scholarship', 'confirmed_programme_inclusion',
    eligible_student_categories=['Malaysian'], qualifications=['UEC minimum 5 Bs in relevant subjects'],
    conditions=['Bachelor excluding MK FMHS', 'Good personality, leadership and extracurricular achievement',
                'Lower family income given priority; no hard threshold stated', 'Headmaster/principal recommendation'],
    stacking_restrictions=['Not bonded to or receiving financial aid/awards from other organisations'])
uec['deadline'] = '2026-11-15'
uec['application_window_status_as_of_collection'] = 'closed'
uec['new_intake_only'] = True
for key in ['deadline', 'application_window_status_as_of_collection']:
    uec['field_evidence'][key] = evidence('utar-scholarship-catalogue', 'Undergraduate table / UEC row')
uec['field_evidence']['new_intake_only'] = evidence('utar-scholarship-faq', 'PDF physical page 2 / UEC new intake question')
award('osk-emergency', 'utar-osk-bursary-2026', 'OSK Foundation Emergency Assistance Bursary', 'confirmed_programme_inclusion',
    provider='OSK Foundation and UTAR', conditions=['Active full-time foundation/degree student',
    'Unexpected financial hardship: disasters, medical emergencies, accommodation, lost family income or essential study equipment',
    'Faculty recommendation, supporting documents, possible interview, committee decision and available funds'],
    benefits={'coverage': 'case-by-case emergency assistance; not an automatic tuition waiver', 'amount': None},
    deadline='Applications throughout the year', application_window_status_as_of_collection='ongoing',
    eligible_student_categories=['Malaysian'])
awards[-1]['field_evidence']['eligible_student_categories'] = evidence('utar-osk-bursary', 'Eligibility / Malaysian citizen')
award('heng-hua-kian', 'utar-heng-hua-kian', 'Heng Hua Kian-UTAR Care Scholarships', 'potential',
    eligible_student_categories=['Malaysian'], conditions=['Business Administration students given priority; other programme applicability requires confirmation',
    'B40, OKU, orphan and single-parent circumstances prioritised'], benefits={'currency': 'MYR', 'maximum_amount': '48000.00',
    'guaranteed_amount': None, 'basis': 'per awardee subject to available funding; allocation/duration not established'},
    renewal_conditions=['CGPA at least 2.6700 every trimester'], application_window_status_as_of_collection='closed_per_catalogue',
    deadline='Poster: weeks 1–4 / case-by-case; current catalogue lists Closed')
awards[-1]['field_evidence']['application_window_status_as_of_collection'] = evidence('utar-scholarship-catalogue', 'Undergraduate table / Heng Hua Kian row')
award('muhibbah', 'utar-muhibbah', 'Muhibbah Students Programme (MSP)', 'potential', provider='UTAR and The Silent Foundation',
    eligible_student_categories=['Malaysian'], conditions=['Bumiputera registered UTAR student',
    'Social/interfaith activities or willingness to participate; committee consideration'],
    benefits={'coverage': 'tuition', 'currency': 'MYR', 'maximum_amount': '15000.00', 'period': 'per annum',
    'guaranteed_amount': None, 'note': 'Subject to funds and committee decision'}, application_window_status_as_of_collection='closed_per_catalogue')
awards[-1]['field_evidence']['application_window_status_as_of_collection'] = evidence('utar-scholarship-catalogue', 'Undergraduate table / MSP row')
sibling = award('malaysian-sibling-parent-grant', 'utar-sibling-faq-2026', 'UTAR Sibling/Parent Study Grant', 'confirmed_programme_inclusion',
    eligible_student_categories=['Malaysian'], conditions=['Foundation or bachelor; qualifying sibling or already-graduated parent relationship',
    'Apply in weeks 1–4 of each trimester; not in final trimester'], benefits={'currency': 'MYR', 'amount': '1000.00',
    'coverage': 'tuition deduction in next trimester', 'cash_payment': False, 'recurrence': None},
    stacking_restrictions=['Internal scholarship holders may apply except recipients of 100% tuition waiver; approval still required'],
    deadline='Weeks 1–4 of trimester, excluding final trimester', application_window_status_as_of_collection='trimester_dependent',
    application_method='Student portal')
award('international-family-rebate', 'utar-international-rebate-poster', 'International Students Sibling/Parent Alumni Fee Rebate', 'confirmed_programme_inclusion',
    eligible_student_categories=['international'], conditions=['First-time new full-time foundation or bachelor student',
    'First trimester fees paid; full offer accepted', 'Excludes returning/withdrawn/repeating programme and recruitment-representative-introduced students',
    'Qualifying sibling or parent alumni relationship'], benefits={'currency': 'MYR', 'amount': '1000.00', 'coverage': 'tuition rebate',
    'cash_payment': False}, stacking_restrictions=['Only one of the specified family rebates; nontransferable; subject to University discretion'],
    deadline='Before week 4 of first trimester via student portal', application_window_status_as_of_collection='trimester_dependent',
    effective_period_text='May/June 2023 onwards; continued applicability to each 2026 cohort requires review')
for identifier, source, name, restriction in [
    ('prihatin-june', 'utar-prihatin-june-2026', 'UTAR Prihatin Grant — June 2026', 'IG absent from explicitly selected programme list'),
    ('prihatin-october', 'utar-prihatin-october-2026', 'UTAR Prihatin Grant — October 2026', 'IG absent from explicitly selected programme list'),
    ('datuk-sim', 'utar-datuk-sim', 'Datuk Sim Mow Yu-UTAR Scholarship Fund', 'Faculty of Chinese Studies programmes only'),
    ('he-group', 'utar-he-group', 'HE Group-UTAR Scholarship', 'Selected engineering, accounting and finance programme list excludes IG')]:
    award(identifier, source, name, 'confirmed_non_applicability', exclusion_reason=restriction)
award('ng-chin-kiat', 'utar-ng-chin-kiat-poster', 'Ng Chin Kiat SMJ Scholarship', 'unknown',
    conditions=['Poster restricts to new first-year business/management students and named Foon Yew school graduates'],
    note='IG is an FICT information systems programme. Do not interpret the business/management restriction as including IG without DSFA confirmation.',
    application_window_status_as_of_collection='closed_per_catalogue', deadline='2026-11-15')
for key in ['deadline', 'application_window_status_as_of_collection']:
    awards[-1]['field_evidence'][key] = evidence('utar-scholarship-catalogue', 'Undergraduate table / Ng Chin Kiat row')

# Preserve application targets actually linked by official pages. A link observation
# does not assert that the third-party form remains open or was access-checked.
for item in awards:
    source_id = item['field_evidence']['official_name']['source_id']
    links = SOURCES[source_id].get('discovered_links', [])
    targets = [link for link in links if link['kind'] == 'link' and
               ('click here to apply' in link['label'].lower() or
                (item['internal_id'] in ['sports-scholarship', 'talent-scholarship'] and
                 link['label'] == item['official_name']))]
    if targets:
        item['direct_application_url'] = targets[0]['url']
        item['application_destination_access_checked'] = None
        item['field_evidence']['direct_application_url'] = evidence(source_id, 'Application link href: ' + targets[0]['label'])
        item['field_evidence']['application_destination_access_checked'] = evidence(source_id, 'Official outbound link retained; target not independently accessed')
    providers = {'top-achievers': 'UTAR', 'sports-scholarship': 'UTAR', 'talent-scholarship': 'UTAR',
                 'dunkin-unity': "Dunkin’ and UTAR", 'sin-chew': 'Sin Chew Daily Education Fund',
                 'star-fund': 'The Star Education Fund', 'lim-goh-tong': 'Tan Sri (Dr) Lim Goh Tong-UTAR Scholarship Fund (Resorts World Bhd donation)',
                 'uec-scholarship': 'UTAR', 'heng-hua-kian': 'Heng Hua Kian-UTAR Care Scholarships',
                 'malaysian-sibling-parent-grant': 'UTAR', 'international-family-rebate': 'UTAR',
                 'prihatin-june': 'UTAR', 'prihatin-october': 'UTAR', 'datuk-sim': 'Datuk Sim Mow Yu-UTAR Scholarship Fund',
                 'he-group': 'HE Group and UTAR', 'ng-chin-kiat': 'Ng Chin Kiat SMJ Scholarship'}
    if item['internal_id'] in providers:
        item['provider'] = providers[item['internal_id']]
save('scholarships.json', package(awards=awards,
    general_stacking_policy=observed('general-one-scholarship', 'utar-scholarship-faq', 'PDF physical page 1 / multiple scholarships and appeal questions',
        default='One scholarship at any one time',
        appeal='Different coverage packages may be appealed; Scholarship Committee decision final',
        automatic_stacking_permission=False,
        note='A possible appeal is not a pre-approved stacking set; grant-specific provisions require separate review.'),
    matching_limitations=['Programme inclusion is not full applicant eligibility or current award availability.',
        'Unknown nationality, coverage, duration or stacking rules must yield unknown/review, not eligible/unrestricted.',
        'Closed 2026 windows are historical observations, not open application recommendations.',
        'Up-to amounts and full-or-partial awards do not establish guaranteed reductions.',
        'Direct application URLs are included only when linked from retained official evidence; access/open status of external form targets remains unknown.'],
    outside_scope=['ACCA scholarships', 'Nursing/MBBS/health-science-only awards', 'Foundation-only teacher schemes',
                   'Loans and external awards not managed by UTAR', 'Postgraduate alumni rebate']))

issues = []


def issue(code, severity, group, description, sources, resolution):
    issues.append({'internal_id': code, 'severity': severity, 'group': group, 'description': description,
                   'evidence': [evidence(s, loc) for s, loc in sources], 'required_resolution': resolution,
                   'resolved': False})


issue('intake-unconfirmed', 'blocking', 'academic', 'No retained source confirms IG availability, new-student commencement dates and categories for each 2026 intake. Calendar labels October differ from undated programme November.',
      [('utar-programme', 'Intake'), ('utar-calendar-2026', 'Undergraduate calendar and commencement caveat'), ('utar-intake-commencement', 'Current 2027 table')],
      'Obtain historical 2026 IG intake/offer schedule from UTAR Admissions or FICT; do not repurpose 2027 dates.')
issue('fee-effective-scope', 'blocking', 'fees', 'Current programme estimates are undated; 2026 international PDF contains a multi-programme range with different totals. No equivalent exact Malaysian 2026 breakdown collected.',
      [('utar-programme', 'Estimated Total Fees'), ('utar-international-fees', 'PDF pages 1–2')],
      'Obtain intake-specific 2026 IG schedules separately for Malaysian and international students; reconcile estimates and dates.')
issue('tax-and-reconciliation', 'blocking', 'fees', 'Aggregate international fee table excludes 6% SST while other-fee detail is headed inclusive of 6% SST. Published totals/ranges do not establish a reconciliation formula.',
      [('utar-international-fees', 'PDF page 2 / footnote and Other Fees heading')],
      'UTAR Finance must confirm taxable bases, included line items, rounding and whether any deposit is included. Do not double count.')
issue('course-structure-version', 'blocking', 'courses', 'Indicative web list differs from May 2025 flyer; neither establishes an IG 2026 course code/credit/semester plan.',
      [('utar-programme-structure', 'Programme Structure and indicative disclaimer'), ('utar-ig-flyer', 'PDF page 2')],
      'Obtain official 2026 cohort-specific study plan with course codes, credits, semesters, electives and category-specific MPU requirements.')
issue('course-fee-rates', 'blocking', 'fees', 'No official per-course, per-credit or semester pricing or rounding rule collected.',
      [('utar-programme', 'Estimated Total Fees'), ('utar-international-fees', 'PDF pages 1–2')],
      'Obtain published IG billing rules. Never divide total fees by 124 credits to fabricate a rate.')
issue('exemption-financial-effect', 'blocking', 'exemptions', 'Academic transfer and course exemption rules do not establish tuition reduction; course exemption awards no credits and requires replacement.',
      [('utar-credit-policy-r20', 'PDF pages 1–6'), ('utar-credit-transfer', 'Advanced Standing processing charge')],
      'Obtain official financial treatment of approved transfers, exemptions and replacement courses, including charges and applicable cohorts.')
issue('award-partial-criteria', 'review_required', 'scholarships', 'Several awards omit exact coverage, duration, nationality, renewal conditions or direct application destinations; relative deadlines lack absolute 2026 dates.',
      [('utar-top-achievers-current', 'Undergraduate table'), ('utar-sin-chew', 'Eligibility/Coverage'), ('utar-star-fund', 'Eligibility/Coverage')],
      'Independent DSFA review of each candidate award; preserve unknowns, historical closed windows and discretionary decisions.')
issue('stacking-review', 'review_required', 'scholarships', 'General one-scholarship policy, possible appeals and specific family grants do not establish universal permitted combinations.',
      [('utar-scholarship-faq', 'PDF page 1'), ('utar-sibling-faq-2026', 'FAQ grant eligibility / scholarship question')],
      'Reviewer must confirm allowed combinations and coverage order before creating explicit stacking sets.')
issue('registration-date-scope', 'review_required', 'academic', 'Current programme page displays R4 registration; DQA dates it from March 2027. Faculty/structure use R3/0611 while older schedules use R3/481.',
      [('utar-dqa-accreditation', 'MQA/FA14998 approval table'), ('utar-programme', 'Registration heading'), ('utar-programme-structure', 'Registration heading')],
      'Use reference history and MQA/FA14998; reviewer must confirm 2026 registration representation and IG alias.')
schema = [
    {'schema_location': 'fee_rules.rate_amount / calculation_basis', 'mismatch': 'An exact rate cannot represent a published multi-programme range.',
     'minimal_proposal': 'Keep range observations outside executable fee rules; only consider optional range metadata if future approved display requires it.'},
    {'schema_location': 'fee_rules.charge_frequency', 'mismatch': 'Allowed each_selected_course/each_semester/once_per_programme cannot express annual recurring published other fees.',
     'minimal_proposal': 'Subject to approval, add annual frequency with explicit academic-year allocation semantics; do not substitute semester.'},
    {'schema_location': 'courses.course_code NOT NULL UNIQUE', 'mismatch': 'Public names lack official course codes.',
     'minimal_proposal': 'Leave those rows in staging until codes are provided; never use internal IDs as official course codes.'},
    {'schema_location': 'fee categories / refundable caution money', 'mismatch': 'Deposit/refund treatment is not explicitly structured in the current fee model.',
     'minimal_proposal': 'Before importing deposits, approve a minimal refundable-deposit flag or explicit category treatment; do not model refund as a scholarship.'},
    {'schema_location': 'scholarship_benefits', 'mismatch': 'Up-to caps and discretionary full/partial awards are not guaranteed fixed reductions.',
     'minimal_proposal': 'Use existing cap/unknown fields where valid; do not populate exact award values until approved.'}]
save('quality.json', package(completeness=[
    {'group': 'programme identity/accreditation', 'classification': 'Partially complete', 'reason': 'Core identity and 124 credits collected; IG alias and 2026 structure version unconfirmed.'},
    {'group': 'confirmed IG 2026 intakes', 'classification': 'Unavailable', 'reason': 'University calendar available, programme-specific new-cohort dates/categories unconfirmed.'},
    {'group': 'Malaysian fees', 'classification': 'Partially complete', 'reason': 'Current programme estimate collected; intake-specific 2026 tuition/mandatory breakdown missing.'},
    {'group': 'international fees', 'classification': 'Conflicting', 'reason': '2026 grouped ranges, undated current estimate and tax-basis ambiguity require reconciliation.'},
    {'group': 'course structure', 'classification': 'Conflicting', 'reason': 'Web/flyer year allocation differs; codes, credits and semester plan unavailable.'},
    {'group': 'academic transfer/exemption policy', 'classification': 'Complete and ready for independent review', 'reason': 'R20 policy retained; IG-specific professional applicability remains a review question.'},
    {'group': 'financial exemption treatment', 'classification': 'Unavailable', 'reason': 'Only processing charge published; no established tuition-adjustment rule.'},
    {'group': 'scholarships/grants', 'classification': 'Partially complete', 'reason': 'Eligibility/benefit/deadline observations retained, with unknown and excluded candidates distinguished.'},
    {'group': 'source preservation and mappings', 'classification': 'Complete and ready for independent review', 'reason': 'Retained bytes, extraction where possible, SHA-256, timestamps and field locators; no independent approval.'},
    {'group': 'unrelated programmes/external loans/postgraduate awards', 'classification': 'Outside scope', 'reason': 'Only exclusion metadata retained where needed.'}],
    issues=issues, schema_mapping_findings=schema,
    supported_granularity='Published programme-level indicative estimates only, with scope/date caveats. No individualized course/semester calculation.',
    phase_2c_complete=False, phase_2d_readiness='Evidence review can begin after authorization; full import/publication and course-level calculation remain blocked.',
    required_official_followup=['2026 IG cohort intake/structure confirmation from Admissions/FICT',
        'Malaysian and international IG 2026 itemized fees, billing/tax/rounding and exemption financial rules from Finance',
        'DSFA confirmation of incomplete award eligibility, coverage, renewal and stacking rules']))

# Enrich collection provenance without changing actual source bytes or implying human approval.
metadata = {
    'utar-international-fees': ('Undergraduate Programme Fees for International Students (2026 February Intake Onwards)', '2025-11', '2026 February Intake Onwards'),
    'utar-credit-policy-r20': ('Credit Transfer and Course Exemption Policy POL-DACE-001 R20', None, 'Effective 5 June 2025'),
    'utar-scholarship-faq': ('UTAR Scholarships Frequently Asked Questions', None, None),
    'utar-ig-flyer': ('Information Systems Engineering promotional flyer', '2025-05', None),
    'utar-calendar-2026': (None, '2026-08-04', 'Academic calendar 2026; updated 4 August 2026'),
    'utar-orientation-june-2026': ('UTAR Orientation Handbook June 2026', None, 'June 2026 orientation'),
    'utar-osk-bursary-2026': ('OSK Foundation Emergency Assistance Bursary 2026', None, '2026 poster'),
}
used_sources = set()


def collect_refs(value):
    if isinstance(value, dict):
        if 'source_id' in value and 'locator' in value:
            used_sources.add(value['source_id'])
        for child in value.values():
            collect_refs(child)
    elif isinstance(value, list):
        for child in value:
            collect_refs(child)


for filename in ['academic.json', 'fees.json', 'courses-and-exemptions.json', 'scholarships.json', 'quality.json']:
    collect_refs(json.loads((OUT / filename).read_text(encoding='utf-8')))
for source in CATALOGUE['sources']:
    source['source_authority'] = 'Malaysian Qualifications Agency (MQR)' if 'mqa.gov.my' in urlparse(source['requested_url']).hostname else 'Universiti Tunku Abdul Rahman (UTAR)'
    source['used_in_staging'] = source['source_id'] in used_sources
    source['factual_review'] = 'automated_collection_and_curated_extraction_only; not_independently_approved'
    source['independent_approval'] = None
    if source['source_id'] in metadata:
        title, published, effective = metadata[source['source_id']]
        if title:
            source['document_title'] = title
        source['published_on'] = published
        source['published_date_precision'] = 'month' if published and len(published) == 7 else ('day' if published else None)
        source['effective_period'] = effective
        if source['source_id'] == 'utar-calendar-2026':
            source['last_updated_on'] = published
            source['published_on'] = None
            source['published_date_precision'] = None
    if (source.get('evidence_file') or '').endswith(('.png', '.jpg', '.jpeg')):
        source['extraction_method'] = 'visual inspection of retained official image; human review pending'
        source.setdefault('document_title', source['source_id'].replace('-', ' '))
    if source['source_id'] in ['utar-osk-bursary-2026', 'utar-datuk-sim']:
        source['visual_inspection'] = {'physical_pages': [1], 'method': 'Rendered image inspection; human review pending'}
    if source['source_id'] == 'utar-orientation-june-2026':
        source['visual_inspection'] = {'physical_pages': [1, 39, 51],
                                     'method': 'Selected pages and contact sheet inspected; background source, not a verified IG fee schedule'}
    if not source.get('document_title'):
        source['document_title'] = source['source_id'].replace('-', ' ')
        source['title_note'] = 'Descriptive collection label; inspect retained content for printed title.'
    source['extraction_notes'] = 'HTML/PDF text derivatives are navigation aids; original bytes prevail. Publication/effective dates left null unless explicit. Collection does not confer independent factual approval.'
save('sources.json', CATALOGUE)
print(f'Prepared 6 staging groups: {len(course_records)} provisional course names, {len(awards)} award/grant observations, {len(issues)} unresolved issues. No database access.')
