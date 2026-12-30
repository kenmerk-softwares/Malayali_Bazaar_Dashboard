/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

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

/**
 * Parses a boolean status cell from a CSV row (defaults to true when empty).
 * @param {*} value
 * @returns {boolean}
 */
export const parseCsvStatus = (value) => {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) return true;
  return !["inactive", "false", "0", "no", "disabled"].includes(normalized);
};

/**
 * Reads a CSV file, maps rows to items, invokes a catalog bulkUpload callable,
 * and downloads failed-<entity>.csv if any rows fail.
 */
export const runCatalogBulkUpload = async ({
  file,
  mapRow,
  callable,
  failedFilename = "failed-items.csv",
  chunkSize = 100,
  onProgress,
}) => {
  onProgress?.({
    fileName: file.name,
    percent: 10,
    processed: 0,
    total: 0,
    inserted: 0,
    failed: 0,
    stage: "Parsing CSV file...",
  });

  const text = await file.text();
  const { headers, rows } = parseCsv(text);
  if (headers.length === 0 || rows.length === 0) {
    throw new Error("The uploaded file is empty or missing rows.");
  }

  const headerIndexMap = new Map(
    headers.map((header, idx) => [header.trim().toLowerCase(), idx])
  );
  const getCell = (row, ...names) => {
    for (const name of names) {
      const idx = headerIndexMap.get(name.toLowerCase());
      if (idx !== undefined) {
        return String(row[idx] ?? "").trim();
      }
    }
    return "";
  };

  const items = rows.map((row) => mapRow(row, getCell));
  const total = items.length;
  let insertedCount = 0;
  let insertedCategories = 0;
  let insertedSubCategories = 0;
  const failedItems = [];

  onProgress?.({
    fileName: file.name,
    percent: 20,
    processed: 0,
    total,
    inserted: 0,
    failed: 0,
    stage: `Uploading ${total} row(s)...`,
  });

  for (let start = 0; start < total; start += chunkSize) {
    const chunk = items.slice(start, start + chunkSize);
    const response = await callable({
      action: "bulkUpload",
      fields: { items: chunk },
    });

    if (!response.data?.success) {
      throw new Error(response.data?.message || "Bulk upload failed.");
    }

    insertedCount += Number(response.data.insertedCount || 0);
    insertedCategories += Number(response.data.insertedCategories || 0);
    insertedSubCategories += Number(response.data.insertedSubCategories || 0);

    const chunkFailed = Array.isArray(response.data.failedItems)
      ? response.data.failedItems
      : [];
    chunkFailed.forEach((item) => {
      failedItems.push({
        ...item,
        rowIndex: start + Number(item.rowIndex || 0),
      });
    });

    const processed = Math.min(start + chunk.length, total);
    const percent = 20 + Math.round((processed / total) * 75);
    onProgress?.({
      fileName: file.name,
      percent,
      processed,
      total,
      inserted: insertedCount,
      failed: failedItems.length,
      stage:
        processed < total
          ? `Uploaded ${processed} of ${total} row(s)...`
          : "Finalizing...",
    });
  }

  if (failedItems.length > 0) {
    downloadCsv({
      filename: failedFilename,
      headers: [...headers, "Failure Reason"],
      rows: failedItems.map(({ rowIndex, reason }) => [
        ...(rows[rowIndex] || []),
        reason || "Failed to store item",
      ]),
    });
  }

  onProgress?.({
    fileName: file.name,
    percent: 100,
    processed: total,
    total,
    inserted: insertedCount,
    failed: failedItems.length,
    stage: "Upload complete",
  });

  return {
    success: true,
    insertedCount,
    insertedCategories,
    insertedSubCategories,
    failedCount: failedItems.length,
    failedItems,
  };
};
