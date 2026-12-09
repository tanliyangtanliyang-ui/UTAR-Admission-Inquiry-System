'use strict';

function createOfficialRepository(reader) {
  return {
    async readPublishedInformation(params) {
      if (!['programme','indicative_fee','fee_group','scholarship_information','financial_assistance'].includes(params.kind)) return [];
      const where=['v.resource_kind=?'],values=[params.kind];
      for (const [key,column] of Object.entries({programmeId:'v.programme_key',studentCategory:'v.category_code',studyVariant:'v.study_variant',intakeId:'v.intake_code'})) if (params[key]!==undefined) {
        if(typeof params[key]!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/.test(params[key]))return [];
        where.push(column+'=?');values.push(params[key]);
      }
      const [rows]=await reader.execute(`SELECT v.record_key AS id,v.version_id AS versionId,v.resource_kind AS kind,
        v.programme_key AS programmeId,v.category_code AS studentCategory,v.study_variant AS studyVariant,
        v.intake_scope AS intakeStatus,v.intake_code AS intakeId,v.payload,v.limitations,
        v.created_by AS authorId,v.contributor_ids AS contributorIds,v.reviewer_id AS reviewerId,
        v.decided_at AS reviewedAt,v.published_at AS publishedAt,v.publication_from AS visibleFrom,v.publication_to AS visibleTo,
        s.source_id AS sourceId,s.source_url AS url,s.source_title AS title,s.collected_at AS collectedAt,
        s.last_url_check AS checkedAt,s.last_factual_review AS factualReviewedAt,s.valid_until AS validUntil,
        s.url_max_age_hours AS maxCheckAgeHours,s.factual_max_age_days AS maxReviewAgeDays
        FROM v_student_information v JOIN v_student_information_sources s ON s.version_id=v.version_id
        WHERE ${where.join(' AND ')} ORDER BY v.record_key,v.version_id,s.source_id LIMIT 1001`,values);
      if(rows.length>1000)return [];
      const json=v=>typeof v==='string'?JSON.parse(v):v;
      const utc=v=>v instanceof Date?v.toISOString():typeof v==='string'&&!/(?:Z|[+-]\d\d:\d\d)$/.test(v)?v.replace(' ','T')+'Z':v;
      const records=new Map();
      for(const r of rows){
        const key=[r.versionId,r.programmeId,r.studentCategory,r.studyVariant,r.intakeId].join('|');let item=records.get(key);
        if(!item){item={id:r.id,versionId:String(r.versionId),kind:r.kind,classification:'published_official_information',scope:{programmeId:r.programmeId,studentCategory:r.studentCategory,studyVariant:r.studyVariant,intakeStatus:r.intakeStatus,intakeId:r.intakeId},payload:json(r.payload),limitations:json(r.limitations),publication:{status:'published',decision:'approved',authorId:String(r.authorId),reviewerId:String(r.reviewerId),contributorIds:json(r.contributorIds).map(String),reviewedAt:utc(r.reviewedAt),publishedAt:utc(r.publishedAt),from:r.visibleFrom,to:r.visibleTo},evidence:[]};records.set(key,item);}
        const e={sourceId:String(r.sourceId),url:r.url,title:r.title,collectedAt:utc(r.collectedAt),checkedAt:utc(r.checkedAt),reviewedAt:utc(r.factualReviewedAt),validUntil:utc(r.validUntil),approved:true,accessible:true,freshnessEnabled:true,maxCheckAgeHours:Number(r.maxCheckAgeHours),maxReviewAgeDays:Number(r.maxReviewAgeDays),effectivePeriod:null};
        if(!item.evidence.some(x=>x.sourceId===e.sourceId))item.evidence.push(e);
      }
      return [...records.values()];
    },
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
