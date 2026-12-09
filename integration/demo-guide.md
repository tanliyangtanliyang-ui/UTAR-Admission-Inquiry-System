# UniChat demonstration guide

Academic prototype.40 primary questions:24 continuous journey,11 special-feature demonstrations,5 backup variations. Guided inputs/actions are not additional primary questions. No assistant switching. Reset only before independent PartB/C scenarios. No real personal details.

## Part A — Main integrated student journey

|ID|Student question|Owner / feature|Previous context|Guided inputs or controls|Expected outcome / evidence|Verified status|
|---|---|---|---|---|---|---|
|A01|Hi UniChat!|module1 / Greeting|Fresh conversation|None|Short welcome; no manual assistant selection. / orchestrator|PASS — actual-provider script|
|A02|I enjoy programming and building software. What programmes could I explore?|module1 / Interest exploration|A01|None|Programming-related offering shortlist; title-based recommendation limitation. / catalogue|PASS — actual-provider script|
|A03|I prefer a Bachelor degree in Kampar, not hardware.|module1 / Filtering|A02|None|CS and ISE options in Kampar; exclude hardware; retain programming interest. / catalogue|PASS — actual-provider script|
|A04|Why did you recommend these programmes?|module1 / Explanation|A03|None|Explain stored interests and restrictions; no fabricated curriculum/career claims. / catalogue|PASS — actual-provider script|
|A05|Remove my campus restriction.|module1 / Preference removal|A04|None|Remove campus only; retain other preferences. / orchestrator|PASS — actual-provider script|
|A06|Compare Bachelor Computer Science and conventional Bachelor Software Engineering.|module1 / Exact comparison|A05|Resolve any offering choices using Bachelor/conventional|CS Kampar versus conventional SE Sungai Long; no2u2i substitution. / catalogue|PASS — actual-provider script|
|A07|Show the sources for the programmes we compared.|module1 / Comparison sources|A06|Open source disclosure|Source links for both exact offerings; not fresh verification. / catalogue|PASS — actual-provider script|
|A08|How much would both cost for Malaysian students?|module3 / Contextual fee comparison|A06–07|None|CS58500; conventional SE56900;1600 difference; indicative totals with differing applicability. / financial-reference|PASS — actual-provider script|
|A09|Show Bachelor Computer Science in Kampar.|module1 / Programme focus|A08|None|Exact CS Bachelor Kampar focus. / catalogue|PASS — actual-provider script|
|A10|What are its entry requirements with a Foundation qualification?|module2 / Hypothetical eligibility|A09|Malaysian; pause at CGPA forA11; then3.50; mathematicsYes; English mediumYes|Guided Foundation CS/SE-group result Meets with English-pass caveat; never official admission. / admission-rules|PASS — actual-provider script|
|A11|Could you explain what you need me to answer at this step?|module2 / Clarification recovery|A10 pending CGPA|Then finishA10 with synthetic inputs|Re-present current question; preserve earlier profile. / admission-rules|PASS — actual-provider script|
|A12|How do I apply for that programme?|module2 / Application procedure|CompletedA10|None|Seven retained application steps, source links and current-terms limitation. / admission-rules|PASS — actual-provider script|
|A13|Which documents should I prepare for my Foundation application?|module2 / Documents|A12|No uploads|Relevant Malaysian/Foundation checklist and source. / admission-rules|PASS — actual-provider script|
|A14|Can I afford Computer Science as a Malaysian with RM80,000 available? RM800 per month for 36 months; no additional expenses, scholarship or loan.|module3 / Study budget|A13|Review6 assumptions; if zeros asked select No additional expenses, scholarship or loan|Review before calculation; total87300, funding80000, shortfall7300 after confirmation. / budget-planner|PASS — actual-provider script|
|A15|Okay I understand|module3 / Confirmation safeguard|PendingA14 review|Confirm these planning assumptions only after checking the review|Acknowledgement does not calculate; explicit control produces87300/7300. / budget-planner|PASS — actual-provider script|
|A16|Change my personal budget to RM90,000 and keep the other assumptions unchanged.|module3 / Funding adjustment|ConfirmedA14–15|Fresh explicit confirmation; then Cancel plan beforeA17|Total87300 unchanged;2700 surplus. / budget-planner|PASS — actual-provider script|
|A17|Explain the UTAR Scholarship for Top Achievers for undergraduate students, including conditions and exceptions.|module3 / Named scholarship|Cancel personal plan afterA16|Open Requirements/Benefits/Sources as needed|Named scheme, separate general/health/MBBS matrices; no individual entitlement. / financial-reference|PASS — actual-provider script|
|A18|Tell me about PTPTN education financing.|module3 / Education financing|A17|Open conditions/source|Loan/referral; not tuition discount or guaranteed financing. / financial-reference|PASS — actual-provider script|
|A19|Find accommodation near Kampar campus with rent up to RM400 per month and distance within 2 km.|module4 / Housing ranges|A18|Open Possible matches|3 definite Danish/JHostel/WeStay;1 possible Westlake350–425; no vacancy guarantee. / campus-seed|PASS — actual-provider script|
|A20|Compare JHostel and WeStay.|module4 / Housing comparison|A19|Open Compare housing options, select JHostel and WeStay, then select Compare selected options|Compare retained JHostel and WeStay records. / campus-seed|PASS — control-led workflow|
|A21|Show the library facilities at Kampar.|module4 / Facilities|A20|Open details/source|Main Library and Reading Corner; no invented opening times. / campus-seed|PASS — actual-provider script|
|A22|Now show the Kampar campus shuttle information.|module4 / Transportation|A21|Open source|Campus bus shuttle reference; timetable unverified; library filter cleared. / campus-seed|PASS — actual-provider script|
|A23|Show a fictional application status demonstration.|module5 / Status/support|A22|Status meanings; Verify fictional applicantA; Show fictional status; Simulate support escalation; Admission contacts via a new public contact request if needed|Retained definitions; ApplicantA Under Review; simulated queue; no email/officer connection. / fictional-support|PASS — actual-provider script|
|A24|Thanks, that is all for today. Goodbye.|module1 / Closing/privacy|A23|Then Reset conversation and reload for privacy check|Farewell; private academic/financial/applicant rows cleared; reset/reload fresh; storage empty. / orchestrator|PASS — actual-provider script|

## Part B — Special features

|ID|Student question|Owner / feature|Previous context|Guided inputs or controls|Expected outcome / evidence|Verified status|
|---|---|---|---|---|---|---|
|B01|Replace mathematics with artificial intelligence and change Bachelor to Master. Keep Kampar.|module1 / Compound preferences|Reset; first set Mathematics/Bachelor/Kampar|Ask Summarise my preferences afterward|AI,Master,Kampar applied together. / orchestrator|PASS — actual-provider script|
|B02|Actually, change my earlier citizenship answer to international.|module2 / Earlier-answer correction|Reset; start Foundation CS assessment; Malaysian; pause atCGPA|Start a fresh assessment; choose International|No silent edit; explicit fresh assessment begins citizenship step. / admission-rules|PASS — actual-provider script|
|B03|Plan the full-time Master of Business Administration (Corporate Management) in Kampar for a Malaysian student: RM40,000 personal budget; RM800 per month for 18 months; no additional expenses, scholarship or loan.|module3 / Postgraduate budget|Reset|Complete6 assumptions; confirm|27340 retained fee+14400 living=41740;1740 shortfall. / budget-planner|PASS — actual-provider script|
|B04|Estimate Malaysian ISE course UCCA3053 only.|module3 / Course calculator|Reset|Explicit academic consent; Customize estimate: selected courseUCCA3053; period charges/deposit/tax off|1373.23 tuition/liability/cash. / ise-model|PASS — control-led workflow|
|B05|What are ISE Year1 Trimester1 course fees for Malaysian students?|module3 / Trimester calculator|New financial session or current ISE; select trimester1|Explicit consent; default courses; period charges/deposit on; no awards/tax|Tuition5492.91+710 charges=6202.91 liability;300 deposit;6502.91 cash. / ise-model|PASS — actual-provider script|
|B06|Model a two-credit transfer for UCCD1004 in that trimester.|module3 / Hypothetical transfer|B05 baseline|Customize: trimester1; transferUCCD1004=2; hypothetical approval on; other adjustments none|Tuition4577.42;100 processing;5387.42 liability;5687.42 cash. / ise-model|PASS — control-led workflow|
|B07|Model an exemption of UCCA3053 with UCCD2063 as its replacement.|module3 / Exemption/replacement|Consented ISE session|Customize: selected courseUCCA3053; replacementUCCD2063; hypothetical approval; charges/deposit off; clear transfer|1373.23; replacement billed; exemption gives no discount. / ise-model|PASS — control-led workflow|
|B08|Show the full ISE programme cost and compare a graphics elective scenario.|module3 / Programme/electives/timeline|Consented ISE session|Customize: full programme; default electives; clear adjustments; charges/deposit on; no awards/tax. Show timeline. Then Option2 UCCA3224→UCCD3084|Default58450.08 liability/58750.08 cash;9 periods. Graphics adds25:58475.08/58775.08. Not official instalments. / ise-model|PASS — control-led workflow|
|B09|Compare the fictional awards for my Malaysian ISE Trimester1 scenario.|module3 / Fictional award comparison|Consented ISE; restore unadjusted trimester1|Facts: STPM4As; admittedYes; simulation-cohort;2026-12-05. Compare scholarships; select only authorized combinations|Merit discount2000→4202.91/4502.91; Fixed1000→5202.91/5502.91; partner pair649.29→5553.62/5853.62; discretionary unresolved; forbidden stacks rejected. / award-fixtures|PASS — control-led workflow|
|B10|Which student clubs are retained for Kampar?|module4 / Student clubs|Reset|Use the category dropdown to select Course-based and General interest in the same message, then open a club source|Engineering Society and Japanese Culture Club in their respective categories. / UTAR Department of Student Affairs directories|Updated category workflow|
|B11|Demonstrate fictional applicant B and a local support escalation.|module5 / Fictional applicant isolation|Reset|Verify fictional applicant B; Show fictional status; Simulate support escalation|Additional Documents Required; local simulated queue; no ApplicantA/private data reuse. / fictional-support|PASS — actual-provider script|

## Part C — Backup variations

|ID|Student question|Owner / feature|Previous context|Guided inputs or controls|Expected outcome / evidence|Verified status|
|---|---|---|---|---|---|---|
|C01|Show me bachlor Computer Sciense in Kampar.|module1 / Spelling variation|Reset|None|Resolve CS Bachelor or narrow clarification; no silent different degree. / catalogue|PASS — actual-provider script|
|C02|Are there bursaries or financial aid routes I can explore?|module3 / Funding paraphrase|Reset|Browse general references or respond to level/category choices|Funding reference discovery; no guaranteed eligibility/current opening. / financial-reference|PASS — actual-provider script|
|C03|I have a Foundation qualification. Can I qualify for Computer Science?|module2 / Admissions paraphrase|Reset|Malaysian;3.50; mathematicsYes; English mediumYes|Admissions assessment, not Foundation programme discovery; synthetic result. / admission-rules|PASS — actual-provider script|
|C04|Kampar housing: maximum RM350 monthly, within2 km.|module4 / Housing paraphrase|Reset|None|2 definite JHostel/WeStay;2 possible Danish/Westlake;unknown not zero. / campus-seed|PASS — actual-provider script|
|C05|My application says Under Review. What does that mean?|module5 / Status meaning variation|Reset; no identifiers|None|Definition and qualified next steps without record lookup/deadline promise. / fictional-support|PASS — actual-provider script|

## Evidence and limits

- Catalogue: module3/data/reference/academic-catalogue.json and financial-reference.json;138 offerings,128 identities. No verified complete curricula/career records.
- Admissions: module2/runtime uses retained rules, no private database. Hypothetical assessment only; dates unavailable; old citizenship edits need an explicit fresh assessment.
- Finance: programme-budget formula fee+living×months+additional−hypothetical scholarship. Funding=personal budget+loan. ISE ig-hybrid-v1 uses exact tuition-pool/124 per-credit ratios and per-line half-up rounding. Awards are fictional fixtures.
- Campus: screened module4 records; rents/distances retained, not present vacancies. Whole-range inclusive ceilings determine definite/possible/unknown results.
- Support:2 fictional applicants and local queue only. No email/live officer.
- Four official pages were inaccessible on2026-12-09 through the available web tool. No new current fact was invented; retained source dates are not current verification.
- Original proposals/formal requirements were not located in delivered sources; scope reflects implemented features, not assumed requirements.
- Successful scripted demonstration is not independent or final manual acceptance. Complete WCAG/native zoom/mobile testing and production readiness are not claimed.

## Live observations and presenter recovery

Use explicit unused amounts (no additional expenses, scholarship or loan), review all6 assumptions and click the current confirmation. A longer acknowledgement can return a generic reply but cannot authorize calculation. To compare housing, click Compare housing options from the result, choose two options and click Compare selected options. If natural text expires that control, retrieve the listing again. A change of private specialist task clears its session; returning requires new private inputs and consent.

## Verification status

Final actual-provider workflow script:40 PASS,0 PARTIAL/FAIL/BLOCKED. This comprises34 typed-prompt paths and6 control-led workflows (A20,B04,B06,B07,B08,B09); the wording of these6 goals was not separately scored as a typed request. Use their listed controls. Initial run34/40; failures and corrections are preserved in the local ignored verification receipt. Six targeted guard tests passed. Actual browser verification covered the continuous main journey, admissions correction, named scholarship replay, course/transfer forms, housing comparison control, privacy clearing and reset/reload. The40-case script is not40 independent browser observations. All results are scripted development verification, not human acceptance.
