export interface PdfExportColumn {
  header: string;
  align?: 'left' | 'center' | 'right';
}

export interface PdfExportOptions {
  title: string;
  fileName: string;
  subtitle?: string;
  columns: PdfExportColumn[];
  rows: Array<Array<string | number | null | undefined>>;
  summary?: Array<{ label: string; value: string }>;
  note?: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeFileName(fileName: string): string {
  const name = fileName.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '-').trim();
  return `${name || 'report'}.pdf`;
}

/** Opens a print-ready report so the browser can save it as a PDF file. */
export function exportTableAsPdf({ title, fileName, subtitle, columns, rows, summary = [], note }: PdfExportOptions): void {
  const printWindow = window.open('', '_blank', 'width=1100,height=800');
  if (!printWindow) {
    window.alert('Allow pop-ups for this site to export the report as a PDF.');
    return;
  }

  const reportTitle = escapeHtml(title);
  const tableHead = columns.map(column => `<th class="${column.align ?? 'left'}">${escapeHtml(column.header)}</th>`).join('');
  const tableRows = rows.length
    ? rows.map(row => `<tr>${columns.map((column, index) => `<td class="${column.align ?? 'left'}">${escapeHtml(row[index])}</td>`).join('')}</tr>`).join('')
    : `<tr><td class="empty" colspan="${Math.max(columns.length, 1)}">No records match the selected filters.</td></tr>`;
  const summaryHtml = summary.length
    ? `<section class="summary">${summary.map(item => `<div><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong></div>`).join('')}</section>`
    : '';
  const noteHtml = note ? `<p class="note">${escapeHtml(note)}</p>` : '';
  const suggestedName = safeFileName(fileName);

  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(suggestedName.replace(/\.pdf$/i, ''))}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111827; font: 10px/1.45 Arial, Helvetica, sans-serif; }
    h1 { margin: 0; font-size: 19px; line-height: 1.2; }
    .subtitle { margin: 5px 0 0; color: #4b5563; font-size: 10px; }
    .generated { margin: 4px 0 12px; color: #6b7280; font-size: 9px; }
    .summary { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
    .summary div { min-width: 125px; padding: 7px 9px; border: 1px solid #d1d5db; border-radius: 4px; }
    .summary span { display: block; color: #6b7280; font-size: 8px; }
    .summary strong { display: block; margin-top: 2px; font-size: 10px; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; }
    thead { display: table-header-group; }
    th, td { padding: 5px 6px; border: 1px solid #d1d5db; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #f3f4f6; color: #1f2937; font-size: 8px; font-weight: 700; }
    td { font-size: 8px; }
    th.center, td.center { text-align: center; }
    th.right, td.right { text-align: right; white-space: nowrap; }
    tr { break-inside: avoid; }
    .empty { padding: 18px; color: #6b7280; text-align: center; }
    .note { margin: 10px 0 0; color: #4b5563; font-size: 9px; }
    @media screen { body { padding: 24px; } h1 { margin-bottom: 4px; } }
  </style>
</head>
<body>
  <header>
    <h1>${reportTitle}</h1>
    ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ''}
    <p class="generated">Generated ${escapeHtml(new Date().toLocaleString())} · ${rows.length} records · Save as ${escapeHtml(suggestedName)}</p>
  </header>
  ${summaryHtml}
  <table><thead><tr>${tableHead}</tr></thead><tbody>${tableRows}</tbody></table>
  ${noteHtml}
</body>
</html>`);
  printWindow.document.close();
  printWindow.focus();
  printWindow.setTimeout(() => printWindow.print(), 350);
}
