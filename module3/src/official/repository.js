'use strict';

function createOfficialRepository(reader) {
  return {
    async readPublishedFeeSchedules({ programmeKey, campusCode, intakeCode, categoryCode }) {
      if (![programmeKey, campusCode, intakeCode, categoryCode].every(value => typeof value === 'string' && /^[\w-]{1,120}$/.test(value))) return [];
      // Student views enforce publication, evidence verification and freshness. Match
      // the confirmed intake and category in the same statement as its evidence.
      const [rows] = await reader.execute(`SELECT f.version_id AS versionId, f.schedule_title AS title, f.currency_code AS currency,
        f.effective_from AS effectiveFrom, f.effective_to AS effectiveTo, f.assumptions AS limitations, f.published_at AS publishedAt,
        s.source_id AS sourceId, s.source_url AS sourceUrl, s.last_url_check AS checkedAt, s.last_factual_review AS reviewedAt
        FROM v_student_fee_schedules f JOIN v_student_programmes p ON p.version_id=f.version_id
        JOIN v_student_sources s ON s.version_id=f.version_id
        WHERE p.programme_key=? AND p.campus_code=? AND p.intake_code=? AND p.category_code=?
        ORDER BY f.version_id,s.source_id`, [programmeKey, campusCode, intakeCode, categoryCode]);
      return rows;
    },
    async readPublishedProgrammeObservation() {
      // Existing published views only represent executable fee schedules, awards
      // and stacking. No view represents a reviewed indicative programme total.
      return null;
    }
  };
}

module.exports = { createOfficialRepository };
