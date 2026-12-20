import { trimEdges } from "./reconcile.mjs";

// Row 0 denotes the header. Lines count physical newlines, even inside quotes.
export class CsvError extends Error {
  constructor(source, code, detail, { row = null, line = null, column = null } = {}) {
    const where = [source];
    if (row !== null) where.push(row === 0 ? "header" : `record ${row}`);
    if (line !== null) where.push(`line ${line}`);
    if (column !== null) where.push(`column ${column}`);
    super(`${where.join(", ")}: ${detail}`);
    this.name = "CsvError";
    Object.assign(this, { source, code, row, line, column });
  }
}

function decode(input, source) {
  if (typeof input === "string") return input;
  if (!(input instanceof Uint8Array)) {
    throw new TypeError("CSV input must be text or a Uint8Array");
  }
  try {
    // Keep the BOM here so the scanner handles bytes and strings identically.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input);
  } catch {
    throw new CsvError(source, "invalid_utf8", "Export the file as UTF-8 CSV.");
  }
}

function* records(text, source) {
  let i = text.startsWith("\uFEFF") ? 1 : 0;
  let row = 0;
  let line = 1;

  function newline() {
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    i++;
    line++;
  }

  while (i < text.length) {
    const startLine = line;
    const cells = [];
    function fail(code, message) {
      throw new CsvError(source, code, message, { row, line, column: cells.length + 1 });
    }

    // A comma always starts another field, including at the end of the file.
    while (true) {
      const quoted = text[i] === '"';
      let escaped = false;
      if (quoted) i++;
      const start = i;
      while (i < text.length) {
        const c = text[i];
        if (c === "\0") fail("nul_character", "Remove NUL characters or re-export as UTF-8.");
        if (c === '"') {
          if (!quoted) fail("unexpected_quote", "Quote the entire field and double embedded quotes.");
          if (text[i + 1] !== '"') break;
          escaped = true;
          i += 2;
        } else if (c === "\r" || c === "\n") {
          if (!quoted) break;
          newline();
        } else if (!quoted && c === ",") {
          break;
        } else {
          i++;
        }
      }

      let value = text.slice(start, i);
      if (quoted) {
        if (i === text.length) fail("unclosed_quote", "Close the quoted field.");
        if (escaped) value = value.replaceAll('""', '"');
        i++;
        if (i < text.length && ![",", "\r", "\n"].includes(text[i])) {
          fail("after_quote", "Only a comma or record end may follow a closing quote.");
        }
      }
      cells.push(value);
      if (text[i] !== ",") break;
      i++;
    }

    yield { cells, row, line: startLine };
    row++;
    if (i < text.length) newline();
  }
}

function headerNames(record, source) {
  const names = record.cells.map(trimEdges);
  const positions = new Map();
  const location = { row: 0, line: record.line };
  for (const [index, name] of names.entries()) {
    const at = { ...location, column: index + 1 };
    if (!name) throw new CsvError(source, "blank_header", "Name every column.", at);
    if (positions.has(name)) {
      throw new CsvError(source, "duplicate_header", "Give each column a distinct name.", at);
    }
    positions.set(name, index);
  }

  return { names, positions };
}

function csvRecords(input, source) {
  if (source !== "expected" && source !== "submissions") {
    throw new TypeError('CSV source must be "expected" or "submissions"');
  }
  const iterator = records(decode(input, source), source);
  const first = iterator.next();
  if (first.done) {
    throw new CsvError(source, "missing_header", "Provide a header row.", { row: 0, line: 1 });
  }
  return { ...headerNames(first.value, source), iterator };
}

// Validate the header before the user has chosen which columns to map.
export function readHeaders(input, source) {
  return csvRecords(input, source).names;
}

function rowReader(names, positions, source, mapping, rolesOnly) {
  const location = { row: 0, line: 1 };
  const roles = source === "expected" ? ["assignment_id"] : ["assignment_id", "status", "visit_no"];
  if (!mapping || typeof mapping !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(mapping))) {
    throw new TypeError("Column mapping must be a plain object.");
  }
  if (Object.keys(mapping).some(key => !roles.includes(key))) {
    throw new CsvError(source, "invalid_mapping", `Map only these fields: ${roles.join(", ")}.`, location);
  }

  // Resolve every role against the original header before assigning output names.
  // This allows swaps and keeps an unused default from overwriting an explicit choice.
  const selected = new Map();
  const indexes = {};
  for (const role of roles) {
    const explicit = Object.hasOwn(mapping, role);
    const value = explicit ? mapping[role] : role;
    if (role === "visit_no" && value === null) continue;
    const name = typeof value === "string" ? trimEdges(value) : "";
    if (!name) {
      throw new CsvError(source, "invalid_mapping", `Choose a nonempty header for ${role}.`, location);
    }
    const index = positions.get(name);
    if (index === undefined) {
      if (!explicit && role === "visit_no") continue;
      const message = explicit
        ? `The chosen header for ${role} is missing. Check its spelling and case.`
        : `Include the required ${role} column or map it to an existing header.`;
      throw new CsvError(source, "missing_column", message, location);
    }
    if (selected.has(index)) {
      throw new CsvError(source, "column_conflict",
        `Choose separate columns for ${selected.get(index)} and ${role}.`,
        { ...location, column: index + 1 });
    }
    selected.set(index, role);
    indexes[role] = index;
  }

  // Resolve the row shape once. Checks only need these roles, even on wide exports.
  if (rolesOnly) {
    const { assignment_id: id, status, visit_no: visit } = indexes;
    if (source === "expected") return cells => ({ assignment_id: cells[id] });
    if (visit === undefined) return cells => ({ assignment_id: cells[id], status: cells[status] });
    return cells => ({ assignment_id: cells[id], status: cells[status], visit_no: cells[visit] });
  }

  const columns = [];
  for (const [index, name] of names.entries()) {
    if (selected.has(index)) columns.push([selected.get(index), index]);
    else if (!roles.includes(name)) columns.push([name, index]);
  }
  // Define own properties, including for a literal "__proto__" column.
  return cells => Object.fromEntries(columns.map(([name, index]) => [name, cells[index]]));
}

/**
 * Parse one complete survey file. Data cells retain their exact string values.
 * @param {string | Uint8Array} input
 * @param {"expected" | "submissions"} source
 * @param {{assignment_id?: string, status?: string, visit_no?: string | null}} [mapping] Role to CSV header.
 */
export function parseCsv(input, source, mapping = {}) {
  return parseRows(input, source, mapping, false);
}

// The dashboard and CLI validate the entire file but keep only mapped survey fields.
export function parseCheckCsv(input, source, mapping = {}) {
  return parseRows(input, source, mapping, true);
}

function parseRows(input, source, mapping, rolesOnly) {
  const { names, positions, iterator } = csvRecords(input, source);
  const readRow = rowReader(names, positions, source, mapping, rolesOnly);
  const result = [];
  for (const record of iterator) {
    const { cells, row, line } = record;
    if (cells.length !== names.length) {
      throw new CsvError(source, "field_count",
        `Expected ${names.length} fields, found ${cells.length}. Check commas and quoting.`,
        { row, line, column: Math.min(names.length, cells.length) + 1 });
    }
    result.push(readRow(cells));
  }
  return result;
}
