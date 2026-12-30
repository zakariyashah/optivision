/**
 * Minimal deterministic PDF 1.4 generator for browser-local mode
 * so Invoice (A4 / 80mm) and Prescription PDF downloads produce valid PDF files.
 */
function escapePdfText(s: string): string {
  return s
    .replace(/[^\x20-\x7E]/g, (ch) => (ch === '₹' ? 'INR ' : '-'))
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function buildSimplePdfBytes(title: string, lines: string[], narrowThermal = false): Uint8Array {
  const width = narrowThermal ? 227 : 595; // 80mm or A4
  const height = narrowThermal ? Math.max(460, 110 + lines.length * 14) : 842;
  const margin = narrowThermal ? 12 : 44;
  const startY = height - (narrowThermal ? 26 : 52);
  const lineH = narrowThermal ? 13 : 16;

  const cmds: string[] = [];
  cmds.push('BT');
  cmds.push(`/F1 ${narrowThermal ? 11 : 16} Tf`);
  cmds.push(`${margin} ${startY} Td`);
  cmds.push(`(${escapePdfText(title)}) Tj`);
  cmds.push(`/F1 ${narrowThermal ? 8 : 10} Tf`);
  cmds.push(`0 -${narrowThermal ? 18 : 24} Td`);

  for (const line of lines) {
    cmds.push(`(${escapePdfText(line)}) Tj`);
    cmds.push(`0 -${lineH} Td`);
  }
  cmds.push('ET');

  const stream = cmds.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj`,
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj + '\n';
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}
