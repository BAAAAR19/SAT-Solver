// Small export helpers let the dashboard save JSON and CSV snapshots.
function triggerDownload(filename: string, mimeType: string, content: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.rel = 'noopener';

  // Firefox only acts on a click if the anchor is in the document, and
  // revoking the object URL in the same tick can cancel the download before
  // the browser has read the blob. Attach, click, then clean up afterwards.
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function escapeCsv(value: unknown) {
  if (value === null || value === undefined) {
    return '';
  }

  const stringValue = String(value);

  if (/[",\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }

  return stringValue;
}

export function downloadJson(filename: string, payload: unknown) {
  triggerDownload(filename, 'application/json;charset=utf-8', JSON.stringify(payload, null, 2));
}

export function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) {
    return;
  }

  // The union of keys, so a row missing an optional field still lines up with
  // the header rather than shifting every later column.
  const headers = Array.from(
    new Set(rows.flatMap((row) => Object.keys(row))),
  );

  const csv = [
    headers.join(','),
    ...rows.map((row) => headers.map((header) => escapeCsv(row[header])).join(',')),
  ].join('\n');

  // A BOM so spreadsheet applications open the file as UTF-8 rather than
  // guessing a locale encoding.
  triggerDownload(filename, 'text/csv;charset=utf-8', `\ufeff${csv}`);
}
