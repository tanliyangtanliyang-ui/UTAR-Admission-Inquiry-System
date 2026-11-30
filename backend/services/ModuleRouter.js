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

    // ---- Low-confidence clarification ----
    if (confidence < 0.6) {
      return {
        type: 'clarification',
        intent: intentName,
        confidence,
        reply:
          'I am not fully sure what you are looking for. Could you clarify if you want to search programs, compare programs, or ask about admission requirements, fees/scholarships, campus life, or application support?'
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
      const programs = await programService.searchPrograms({
        faculty,
        study_level,
        program_name: programNames[0] || null
      });

      if (!programs.length) {
        return {
          type: 'not_found',
          intent: intentName,
          confidence,
          reply:
            'No matching approved program was found in our database. Please check the program/faculty name or try filtering by study level (Diploma, Bachelor, Master, PhD).'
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
      reply: 'Could you rephrase your question? Try asking to list Bachelor programs in FICT or compare two programs.'
    };
  }
}

module.exports = new ModuleRouter();
