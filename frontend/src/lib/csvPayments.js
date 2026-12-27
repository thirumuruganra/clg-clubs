// The .js extension lets `node --test` load this file.
import { calculateYear } from './academicYear.js';

export const normalizeValue = (value) => (value ? String(value).trim().toLowerCase() : '');

const normalizeAlphaNum = (value) =>
  normalizeValue(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

export const normalizeCompact = (value) => normalizeAlphaNum(value).replace(/\s+/g, '');

const nameParts = (value) => normalizeAlphaNum(value).split(' ').filter(Boolean);

const normalizeDepartment = (value) => {
  const compact = normalizeCompact(value);
  if (!compact) return '';

  if (compact.includes('computer') && compact.includes('science')) return 'cse';
  if (compact.includes('cse')) return 'cse';
  if (compact.includes('ece')) return 'ece';
  if (compact.includes('mech')) return 'mech';
  if (compact.includes('civil')) return 'civil';
  if (compact.includes('it')) return 'it';

  return compact;
};

const normalizeYearLabel = (value) => {
  const raw = normalizeValue(value);
  if (!raw) return '';

  if (/\b(v|5|5th|fifth)\b/.test(raw)) return 'V';
  if (/\b(iv|4|4th|fourth)\b/.test(raw)) return 'IV';
  if (/\b(iii|3|3rd|third)\b/.test(raw)) return 'III';
  if (/\b(ii|2|2nd|second)\b/.test(raw)) return 'II';
  if (/\b(i|1|1st|first)\b/.test(raw)) return 'I';

  return '';
};

const buildTokenSet = (row) => {
  const tokens = new Set();

  row.forEach((value) => {
    normalizeAlphaNum(value).split(' ').forEach((token) => tokens.add(token));
    tokens.add(normalizeCompact(value));
  });

  tokens.delete('');
  return tokens;
};

// Same words in any order, or at least two words in common.
const isSameName = (left, right) => {
  const leftParts = nameParts(left);
  const rightParts = nameParts(right);
  if (!leftParts.length) return false;
  if ([...leftParts].sort().join(' ') === [...rightParts].sort().join(' ')) return true;
  return leftParts.filter((part) => rightParts.includes(part)).length >= 2;
};

// Names and register numbers are typed in by students, so a payment row counts only when
// its email or register number points to exactly one RSVP. Paid RSVPs stay candidates,
// so their payments never pass to someone else.
export const matchPayments = (rsvps, payments) => {
  const ids = new Set();
  const manualCheck = [];
  let detailMismatchCount = 0;

  payments.forEach((payment) => {
    const email = normalizeValue(payment.email);
    const tokens = buildTokenSet(payment.row);
    const matches = rsvps.filter(({ user = {} }) => (
      (email && normalizeValue(user.email) === email)
      || tokens.has(normalizeCompact(user.register_number))
    ));

    if (matches.length !== 1) {
      if (matches.length > 1 || rsvps.some(({ user = {} }) => isSameName(user.name, payment.name))) {
        manualCheck.push(payment.name || payment.email || 'unnamed row');
      }
      return;
    }

    const [{ id, is_paid: isPaid, user = {} }] = matches;
    if (isPaid || ids.has(id)) return;
    ids.add(id);

    const department = normalizeDepartment(payment.department);
    const year = normalizeYearLabel(payment.year);
    const userDepartment = normalizeDepartment(user.department);
    const userYear = normalizeYearLabel(calculateYear(user.batch, user.degree, user.register_number));
    if ((department && userDepartment && department !== userDepartment) || (year && userYear && year !== userYear)) {
      detailMismatchCount += 1;
    }
  });

  return { ids: [...ids], manualCheck, detailMismatchCount };
};

// Spreadsheets run a cell starting with these as a formula. A lone '-' is our empty-value mark.
export const escapeCsvFormula = (value) => {
  const text = String(value);
  return text !== '-' && /^(\s*[=+\-@]|[\t\r])/.test(text) ? `'${text}` : text;
};

export const parseCsvRows = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      row.push(field);
      field = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }

    field += char;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

export const getHeaderIndex = (normalizedHeaders, headerAliases) => {
  for (const alias of headerAliases) {
    const idx = normalizedHeaders.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
};
