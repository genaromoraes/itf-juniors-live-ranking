import { parse } from "csv-parse/sync";

// Fast path for the project's machine-written CSV dialect. Delegate unusual
// headers, mixed line endings and malformed records to the original parser.
export function parseRankingCsv(text, { omitRaw = false, columns } = {}) {
  function fallback() {
    const rows = parse(text, { columns: true, skip_empty_lines: true });
    if (columns) return rows.map(row => Object.fromEntries(columns.map(key => [key, row[key]])));
    if (omitRaw) for (const row of rows) delete row.raw_json;
    return rows;
  }
  const header = /^([a-zA-Z0-9_,]+)(\r?\n)/.exec(text);
  if (!header) return fallback();
  const keys = header[1].split(",");
  if (keys.some(key => !key || key === "__proto__") || new Set(keys).size !== keys.length) return fallback();

  const keep = keys.map(key => columns ? columns.includes(key) : !(omitRaw && key === "raw_json"));
  const newline = header[2];
  const field = /(?:"(?:[^"]|"")*"|[^,"\r\n]*)/y;
  const rows = [];
  let pos = header[0].length;
  while (pos < text.length) {
    if (text.startsWith(newline, pos)) {
      pos += newline.length;
      continue;
    }
    const row = {};
    for (let i = 0; i < keys.length; i++) {
      field.lastIndex = pos;
      if (!field.test(text)) return fallback();
      const end = field.lastIndex;
      if (keep[i]) {
        row[keys[i]] = text[pos] === '"'
          ? text.slice(pos + 1, end - 1).split('""').join('"')
          : text.slice(pos, end);
      }
      pos = end;
      if (i < keys.length - 1) {
        if (text[pos++] !== ",") return fallback();
      } else if (pos < text.length) {
        if (!text.startsWith(newline, pos)) return fallback();
        pos += newline.length;
      }
    }
    rows.push(row);
  }
  return rows;
}
