// Innovation 4: faculty / enquiry-based contact recommendation.
const { pool } = require('../db');

// Words that carry no meaning for finding a faculty.
const STOP = new Set(
  ('faculty of the and bachelor honours hons degree programme program course courses in a an i ' +
    'want wanna to study studying contact contacts details detail please my for me about with ' +
    'what is are who how can do does get give show need office number phone email e mail call ' +
    'hotline hours admission admissions department dept info s')
    .split(' ')
);

// Keyword hints -> faculty_code. The longest matching phrase wins, so
// "computer science" beats "science" and "software engineering" beats "engineering".
const ALIASES = {
  FICT: ['ict', 'information technology', 'computer', 'computing', 'computer science', 'software',
    'information systems', 'networking', 'computer engineering', 'cyber security'],
  'LKC FES': ['lkc', 'engineering science', 'software engineering', 'architecture', 'actuarial',
    'actuarial science', 'mechanical', 'mechanical engineering', 'quantity surveying'],
  FEGT: ['engineering', 'green technology', 'petrochemical', 'environmental', 'chemical', 'civil',
    'electrical', 'electronic'],
  FSc: ['science', 'biomedical', 'biotechnology', 'food science', 'chemistry', 'biology', 'physics',
    'microbiology', 'agricultural'],
  FAS: ['arts', 'social science', 'psychology', 'communication', 'public relations', 'journalism',
    'english', 'chinese studies'],
  'MK FMHS': ['medicine', 'medical', 'mbbs', 'health', 'nursing', 'physiotherapy', 'doctor',
    'biomedical engineering'],
  'THP FBF': ['business', 'finance', 'marketing', 'economics', 'banking', 'business administration',
    'thp', 'fbf'],
  FAM: ['accounting', 'accountancy', 'management', 'international business', 'property',
    'building', 'hospitality'],
  FCI: ['creative', 'animation', 'digital animation', 'design', 'film', 'media', 'game',
    'advertising'],
};

function normalise(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .join(' ');
}

function scoreFaculties(query, faculties, programmes) {
  const q = normalise(query);
  if (!q) return [];
  const qPad = ` ${q} `;
  const scores = new Map();
  const bump = (id, s) => {
    if (s > (scores.get(id) || 0)) scores.set(id, s);
  };

  for (const f of faculties) {
    if (f.is_general_fallback) continue;
    const codeCompact = f.faculty_code.toLowerCase().replace(/[^a-z0-9]/g, '');
    const codeWords = normalise(f.faculty_code);
    if (q.replace(/ /g, '') === codeCompact || qPad.includes(` ${codeCompact} `) ||
        (codeWords && qPad.includes(` ${codeWords} `))) {
      bump(f.faculty_id, 100);
    }
    const name = normalise(f.faculty_name);
    // A one-word name ("science") must match exactly, so "computer science" is not Faculty of Science.
    const nameInQuery = name.includes(' ') && qPad.includes(` ${name} `);
    if (name === q || nameInQuery || (q.length >= 10 && name.includes(q))) {
      bump(f.faculty_id, 90);
    }
    for (const alias of ALIASES[f.faculty_code] || []) {
      const a = normalise(alias);
      if (a && qPad.includes(` ${a} `)) bump(f.faculty_id, a.length + 0.5);
    }
  }

  // Programme names found in the applications table (e.g. "food science").
  if (q.length >= 5) {
    for (const p of programmes) {
      if (` ${normalise(p.programme_name)} `.includes(qPad)) bump(p.faculty_id, q.length);
    }
  }

  if (!scores.size) return [];
  const best = Math.max(...scores.values());
  return [...scores.entries()].filter(([, s]) => s === best).slice(0, 3).map(([id]) => id);
}

const CONTACT_COLUMNS =
  'faculty_id, faculty_code, faculty_name, campus, contact_email, phone_number, office_hours, is_general_fallback';

async function listFaculties() {
  const [rows] = await pool.query(
    `SELECT ${CONTACT_COLUMNS} FROM faculties ORDER BY is_general_fallback, faculty_name`
  );
  return rows;
}

async function fallbackContacts(query) {
  const all = await listFaculties();
  let general = all.filter((f) => f.is_general_fallback);
  const q = String(query || '').toLowerCase();
  if (q.includes('sungai long')) general = general.filter((f) => f.campus.startsWith('Sungai Long'));
  else if (q.includes('kampar')) general = general.filter((f) => f.campus.startsWith('Kampar'));
  return general;
}

// Returns { matched, contacts }. Falls back to the general DACE admissions office.
async function findContacts({ facultyId, query }) {
  const faculties = await listFaculties();

  if (facultyId) {
    const f = faculties.find((x) => x.faculty_id === facultyId);
    if (f) return { matched: true, contacts: [f] };
    return { matched: false, contacts: await fallbackContacts(query) };
  }

  const [programmes] = await pool.query('SELECT DISTINCT programme_name, faculty_id FROM applications');
  const ids = scoreFaculties(query, faculties, programmes);
  if (ids.length) {
    return { matched: true, contacts: ids.map((id) => faculties.find((f) => f.faculty_id === id)) };
  }
  return { matched: false, contacts: await fallbackContacts(query) };
}

module.exports = { findContacts, listFaculties, normalise };
