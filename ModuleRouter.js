const programService = require('./ProgramService');

/**
 * The four related admission modules that this chatbot can hand off to.
 * Each maps to a specific intent detected by Rasa.
 */
const RELATED_MODULES = {
  ask_admission_requirements: {
    moduleName: 'Admission Requirements & Application Procedure Module',
    message:
      'Questions about entry requirements and application procedures are handled by our Admission Requirements & Application Procedure Module.',
    url: 'https://study.utar.edu.my/ebrochure.php'
  },
  ask_fees_scholarships: {
    moduleName: 'Tuition Fees & Scholarship Information Module',
    message:
      'Detailed tuition fees, financial aid, and scholarship information are handled by our Tuition Fees & Scholarship Information Module.',
    url: 'https://study.utar.edu.my/financial-aid.php'
  },
  ask_campus_facilities: {
    moduleName: 'Campus Facilities & Student Life Module',
    message:
      'Campus facilities, accommodation, and student life enquiries are handled by our Campus Facilities & Student Life Module.',
    url: 'https://study.utar.edu.my/living-kampar.php'
  },
  ask_application_status_support: {
    moduleName: 'Admission Status Tracking & Contact Support Module',
    message:
      'For application status tracking or to speak directly with an admission officer, please use our Admission Status Tracking & Contact Support Module.',
    url: 'https://study.utar.edu.my/programs.php'
  }
};

const QUERY_STOPWORDS = new Set([
  'a', 'an', 'the', 'show', 'search', 'find', 'list', 'display', 'tell', 'give',
  'get', 'see', 'view', 'browse', 'check', 'compare', 'contrast', 'difference',
  'differences', 'between', 'vs', 'versus', 'and', 'or', 'with', 'to', 'for',
  'about', 'of', 'in', 'at', 'on', 'from', 'by', 'is', 'are', 'was', 'do', 'does',
  'did', 'can', 'could', 'would', 'will', 'you', 'me', 'i', 'we', 'my', 'have',
  'has', 'offer', 'offers', 'offered', 'available', 'any', 'all', 'some', 'what',
  'which', 'how', 'long', 'many', 'years', 'program', 'programs', 'programme',
  'programmes', 'course', 'courses', 'degree', 'degrees', 'details', 'detail',
  'info', 'information', 'subjects', 'subject', 'modules', 'career', 'careers',
  'prospects', 'duration', 'mode', 'study', 'bachelor', 'master', 'masters',
  'diploma', 'phd', 'honours', 'hons', 'utar', 'please'
]);

const DOMAIN_KEYWORDS_RE =
  /\b(program|programs|programme|programmes|course|courses|degree|degrees|diploma|bachelor|master|masters|phd|foundation|utar|faculty|faculties|major|subject|subjects|module|modules|career|careers|duration|study|studies|offer|offers|offered)\b/i;

const BROWSE_ALL_RE =
  /\b(all|list|display|browse|show|what|offer|offers|offered|available|utar)\b/i;

const PROGRAM_NOUN_RE =
  /\b(program|programs|programme|programmes|course|courses|degree|degrees)\b/i;

/**
 * Extract non-stopword content words from raw user text so an unmatched
 * query never falls through to an unfiltered "return all 127 programs" query.
 */
function extractResidualQuery(rawText) {
  if (!rawText) return '';
  const words = rawText
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, ''))
    .filter((w) => w && !QUERY_STOPWORDS.has(w.toLowerCase()));
  return words.join(' ').trim();
}

/**
 * Expand a partial NLU program_name entity backwards over contiguous non-stopword
 * modifiers (e.g. "Engineering" in "Show Aerospace Engineering" -> "Aerospace Engineering")
 * so unseen programs do not falsely match partial substrings in SQL LIKE queries.
 */
function expandProgramName(rawText, entity) {
  if (!rawText || typeof entity.start !== 'number' || typeof entity.end !== 'number') {
    return entity.value;
  }
  const prefix = rawText.slice(0, entity.start).trimEnd();
  const prefixWords = prefix.split(/\s+/).filter(Boolean);
  const modifiers = [];
  for (let i = prefixWords.length - 1; i >= 0; i--) {
    const cleaned = prefixWords[i].replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
    if (!cleaned || QUERY_STOPWORDS.has(cleaned.toLowerCase())) break;
    modifiers.unshift(cleaned);
  }
  return modifiers.length ? `${modifiers.join(' ')} ${entity.value}` : entity.value;
}

/**
 * Merge overlapping entity spans (e.g. when both DIETClassifier and
 * RegexEntityExtractor match), preferring the longest span so full
 * programme/faculty names win over partial single-word matches.
 */
function dedupeEntities(entities) {
  const sorted = [...entities].sort((a, b) => {
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.extractor === 'RegexEntityExtractor' ? -1 : 1;
  });

  const kept = [];
  for (const ent of sorted) {
    const overlaps = kept.some(
      (k) => !(ent.end <= k.start || ent.start >= k.end)
    );
    if (!overlaps) kept.push(ent);
  }
  return kept.sort((a, b) => a.start - b.start);
}

const OUT_OF_SCOPE_REPLY =
  "I'm UniChat, your UTAR Admission Assistant, so I can only help with UTAR programmes, programme comparisons, entry requirements, fees/scholarships, campus facilities, and application support. Try asking something like \"Show Bachelor programmes in FICT\" or \"Compare Computer Science and Software Engineering\".";

class ModuleRouter {
  /**
   * Route the parsed NLU result to the correct handler.
   *
   * @param {object} nluResult  - JSON returned by POST /model/parse
   * @param {string} rawText    - The original user message (for DB fallback)
   * @returns {object}          - Structured response payload for the frontend
   */
  async route(nluResult, rawText) {
    const intentName = nluResult?.intent?.name || 'unknown';
    const confidence = nluResult?.intent?.confidence || 0;
    const entities = dedupeEntities(nluResult?.entities || []);

    // ---- Out-of-scope / Fallback / Low-confidence ----
    if (
      intentName === 'out_of_scope' ||
      intentName === 'nlu_fallback' ||
      confidence < 0.65
    ) {
      return {
        type: 'clarification',
        intent: intentName,
        confidence,
        reply: OUT_OF_SCOPE_REPLY
      };
    }

    // ---- Greeting ----
    if (intentName === 'greet') {
      return {
        type: 'text',
        intent: intentName,
        confidence,
        reply:
          'Hello! I am the UTAR Admission Assistant. You can search programs by faculty, name, or study level, compare programs side by side, or ask about admission services.'
      };
    }

    // ---- Goodbye ----
    if (intentName === 'goodbye') {
      return {
        type: 'text',
        intent: intentName,
        confidence,
        reply: 'Thank you for chatting! Feel free to return anytime if you have more questions about UTAR programs.'
      };
    }

    // ---- Hand off to related admission modules (TC04 – TC07) ----
    if (RELATED_MODULES[intentName]) {
      const target = RELATED_MODULES[intentName];
      return {
        type: 'module_handoff',
        intent: intentName,
        confidence,
        reply: target.message,
        handoff: target
      };
    }

    // ---- Extract entities for program operations ----
    const faculty = entities.find((e) => e.entity === 'faculty')?.value || null;
    const study_level = entities.find((e) => e.entity === 'study_level')?.value || null;
    const programNames = entities
      .filter((e) => e.entity === 'program_name')
      .map((e) => expandProgramName(rawText, e));

    // ---- Program comparison (TC03) ----
    if (intentName === 'compare_programs') {
      const compared = await programService.comparePrograms(programNames, rawText);
      if (compared.length < 2) {
        return {
          type: 'clarification',
          intent: intentName,
          confidence,
          reply:
            'Please specify at least two approved programs from the database to compare (for example: "Compare Computer Science and Information Systems Engineering").'
        };
      }
      return {
        type: 'comparison',
        intent: intentName,
        confidence,
        reply: `Here is a side-by-side comparison of ${compared.map((p) => p.program_name).join(' vs. ')}:`,
        programs: compared
      };
    }

    // ---- Program search / details (TC01, TC02, TC08) ----
    if (intentName === 'search_program' || intentName === 'view_program_details') {
      let queryProgramName = programNames[0] || null;

      // Guard: if NLU extracted NO entities at all, never blindly dump all 127 programs!
      if (!faculty && !study_level && !queryProgramName) {
        const residual = extractResidualQuery(rawText);
        if (residual) {
          // Search by residual keywords so unseen/admin-added programs work,
          // while unrelated queries return 0 matches instead of all 127 rows.
          queryProgramName = residual;
        } else {
          // Only list all programs if the user explicitly asked to browse/list all courses/degrees
          const isExplicitBrowseAll =
            PROGRAM_NOUN_RE.test(rawText) && BROWSE_ALL_RE.test(rawText);
          if (!isExplicitBrowseAll) {
            return {
              type: 'clarification',
              intent: intentName,
              confidence,
              reply: OUT_OF_SCOPE_REPLY
            };
          }
        }
      }

      const programs = await programService.searchPrograms({
        faculty,
        study_level,
        program_name: queryProgramName
      });

      if (!programs.length) {
        // If the query wasn't even about university programmes/courses, give polite guidance
        if (!faculty && !study_level && !programNames[0] && !DOMAIN_KEYWORDS_RE.test(rawText)) {
          return {
            type: 'clarification',
            intent: intentName,
            confidence,
            reply: OUT_OF_SCOPE_REPLY
          };
        }
        return {
          type: 'not_found',
          intent: intentName,
          confidence,
          reply:
            'No matching approved program was found in our database. Please check the program/faculty name or try filtering by study level (Foundation, Diploma, Bachelor, Master, PhD).'
        };
      }

      return {
        type: 'program_list',
        intent: intentName,
        confidence,
        reply: `I found ${programs.length} verified program(s) matching your request:`,
        programs
      };
    }

    // ---- Fallback ----
    return {
      type: 'clarification',
      intent: intentName,
      confidence,
      reply: OUT_OF_SCOPE_REPLY
    };
  }
}

module.exports = new ModuleRouter();
