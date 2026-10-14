'use strict';
// Tiny deterministic vector PDF, including a JavaScript open action which the
// passive page renderer must never execute. This is synthetic test data.
function pdfFixture() {
  const drawing = '1 1 1 rg 0 0 400 200 re f\n1 0 0 rg 20 20 120 100 re f\n0 0 0 rg BT /F1 20 Tf 160 100 Td (PDF Figure) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /OpenAction 7 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${drawing.length} >>\nstream\n${drawing}endstream`,
    '<< /Type /Annot /Subtype /Link /Rect [0 0 400 200] /A << /S /URI /URI (https://example.invalid/pdf-must-not-connect) >> >>',
    '<< /S /JavaScript /JS (globalThis.__pdfExecuted = true;) >>',
  ];
  let text = '%PDF-1.7\n', offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(text.length); text += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const start = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  text += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(text, 'ascii');
}
const longParagraph = 'This long paragraph checks readable scientific prose with inline $\\pi^+\\pi^-$ and \\textbf{important results}. '
  + 'Its height must follow the actual font and available width without truncation. '.repeat(12);
const source = ['% Paper preview regression', '', '\\begin{document}', '\\section{Paper preview}', '',
  longParagraph, '', 'A plain first source line', 'continues with $z$ and \\mbox{ordinary text}',
  'and ends with references~\\cite{paper:a,paper:b} and \\eqref{eq:test}.', '',
  '\\begin{align}', 'a&=b\\label{eq:test}\\\\', 'c&=\\mbox{constant}', '\\end{align}', '',
  '\\includegraphics{figure.pdf}', '', '\\includegraphics{broken.pdf}', '', '\\end{document}', ''].join('\n');
module.exports = { source, longParagraph, pdfFixture };
