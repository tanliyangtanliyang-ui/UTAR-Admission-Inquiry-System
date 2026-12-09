const db = require('../config/db');

/**
 * ProgramDataImporter
 *
 * Allows a content administrator to update program fields in MySQL
 * and automatically logs every change with an audit trail.
 * Updated records take effect on the very next chatbot query —
 * no Rasa retraining required (TC10).
 */
class ProgramDataImporter {
  async updateProgramRecord(programId, { duration, official_source_url, checked_by, approval_status }) {
    const today = new Date().toISOString().split('T')[0];

    const [result] = await db.query(
      `UPDATE programs
       SET duration = ?, official_source_url = ?, last_checked_date = ?,
           checked_by = ?, approval_status = ?
       WHERE program_id = ?`,
      [
        duration || null,
        official_source_url,
        today,
        checked_by,
        approval_status || 'approved',
        programId
      ]
    );

    if (result.affectedRows === 0) {
      throw new Error('Program ID not found.');
    }

    // Audit trail entry
    await db.query(
      `INSERT INTO program_change_logs (program_id, changed_by, change_summary, source_used)
       VALUES (?, ?, ?, ?)`,
      [
        programId,
        checked_by,
        `Updated duration to "${duration || 'NULL'}" and status to "${approval_status || 'approved'}"`,
        official_source_url
      ]
    );

    return { updated: true, programId, last_checked_date: today };
  }
}

module.exports = new ProgramDataImporter();
