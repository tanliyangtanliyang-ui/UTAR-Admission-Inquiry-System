const db = require('../config/db');

class ProgramService {
  /**
   * Enrich raw program rows with their subjects and career prospects.
   * Fields that are NULL in the database are displayed as 'NULL' so the
   * comparison table always shows a value (as described in Assignment 2).
   */
  async enrichPrograms(programRows) {
    if (!programRows.length) return [];

    const ids = programRows.map((p) => p.program_id);
    const placeholders = ids.map(() => '?').join(',');

    const [subjects] = await db.query(
      `SELECT program_id, subject_code, subject_name, study_year
       FROM subjects WHERE program_id IN (${placeholders})`,
      ids
    );
    const [careers] = await db.query(
      `SELECT program_id, career_title
       FROM career_prospects WHERE program_id IN (${placeholders})`,
      ids
    );

    return programRows.map((p) => {
      const progSubjects = subjects
        .filter((s) => s.program_id === p.program_id)
        .map((s) => `${s.subject_code ? s.subject_code + ' ' : ''}${s.subject_name}`);
      const progCareers = careers
        .filter((c) => c.program_id === p.program_id)
        .map((c) => c.career_title);

      return {
        program_id: p.program_id,
        program_code: p.program_code,
        program_name: p.program_name,
        faculty: p.faculty_name,
        faculty_code: p.faculty_code,
        study_level: p.study_level,
        study_mode: p.study_mode || 'NULL',
        duration: p.duration || 'NULL',
        subjects: progSubjects.length ? progSubjects : ['NULL'],
        career_prospects: progCareers.length ? progCareers : ['NULL'],
        official_source_url: p.official_source_url,
        last_checked_date: p.last_checked_date
          ? new Date(p.last_checked_date).toISOString().split('T')[0]
          : 'NULL'
      };
    });
  }

  /**
   * Search approved programs by optional faculty, study_level, program_name.
   */
  async searchPrograms({ faculty, study_level, program_name }) {
    let sql = `
      SELECT p.*, f.faculty_name, f.faculty_code
      FROM programs p
      JOIN faculties f ON p.faculty_id = f.faculty_id
      WHERE p.approval_status = 'approved'
    `;
    const params = [];

    if (faculty) {
      sql += ` AND (LOWER(f.faculty_name) LIKE LOWER(?) OR LOWER(f.faculty_code) LIKE LOWER(?))`;
      params.push(`%${faculty}%`, `%${faculty}%`);
    }
    if (study_level) {
      sql += ` AND LOWER(p.study_level) = LOWER(?)`;
      params.push(study_level);
    }
    if (program_name) {
      sql += ` AND (LOWER(p.program_name) LIKE LOWER(?) OR LOWER(p.program_code) = LOWER(?))`;
      params.push(`%${program_name}%`, program_name);
    }

    sql += ` ORDER BY p.program_name ASC`;
    const [rows] = await db.query(sql, params);
    return this.enrichPrograms(rows);
  }

  /**
   * Compare programs: first by Rasa entities, then DB-text fallback
   * so newly added programs are searchable without retraining.
   */
  async comparePrograms(programNames, rawText = '') {
    const matchedMap = new Map();

    // 1. Match entities extracted by Rasa
    for (const name of programNames) {
      const results = await this.searchPrograms({ program_name: name });
      if (results.length > 0) {
        matchedMap.set(results[0].program_id, results[0]);
      }
    }

    // 2. Fallback: scan approved DB records against raw user text
    if (matchedMap.size < 2 && rawText) {
      const allApproved = await this.searchPrograms({});
      const lowerText = rawText.toLowerCase();
      for (const prog of allApproved) {
        const nameMatch = lowerText.includes(prog.program_name.toLowerCase());
        const codeRegex = new RegExp(`\\b${prog.program_code.toLowerCase()}\\b`, 'i');
        if (nameMatch || codeRegex.test(lowerText)) {
          matchedMap.set(prog.program_id, prog);
        }
      }
    }

    return Array.from(matchedMap.values());
  }
}

module.exports = new ProgramService();
