/**
 * Escapes a single CSV cell according to RFC 4180 while neutralizing formula injection.
 * @param {*} value
 * @returns {string}
 */
export const escapeCsvCell = (value) => {
  if (value === null || value === undefined) {
    return '""';
  }
  const raw = value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

/**
 * Triggers a client-side CSV download from pre-formatted rows.
 * @param {Array<Array<*>>} rows
 * @param {string} filename
 */
export const downloadCsvRows = (rows, filename) => {
  const safeName = String(filename || "export.csv").endsWith(".csv")
    ? String(filename || "export.csv")
    : `${filename}.csv`;
  const lines = (Array.isArray(rows) ? rows : []).map((row) =>
    (Array.isArray(row) ? row : []).map(escapeCsvCell).join(",")
  );
  const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", safeName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

/**
 * Triggers a client-side CSV download with UTF-8 BOM.
 * Supports either `(rows, filename)` or `({ filename, headers, rows })`.
 */
export const downloadCsv = (arg1, arg2) => {
  if (Array.isArray(arg1)) {
    downloadCsvRows(arg1, arg2);
    return;
  }
  const { filename, headers = [], rows = [] } = arg1 || {};
  downloadCsvRows([headers, ...rows], filename);
};

/**
 * Parses RFC 4180 CSV text (including UTF-8 BOM and quoted multiline fields).
 * @param {string} text
 * @returns {{ headers: string[], rows: string[][] }}
 */
export const parseCsv = (text) => {
  const cleanText = String(text || "").replace(/^\uFEFF/, "");
  const records = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleanText[i + 1] === "\n") {
        i += 1;
      }
      row.push(cell);
      if (row.some((value) => String(value).trim() !== "")) {
        records.push(row);
      }
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((value) => String(value).trim() !== "")) {
    records.push(row);
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  return {
    headers: records[0].map((header) => String(header || "").trim()),
    rows: records.slice(1),
  };
};
