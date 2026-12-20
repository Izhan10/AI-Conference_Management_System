/**
 * File validation, sample PDF generation, and CSV/PDF report export for AICMS.
 */

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates manuscript file per CFP rules:
 * - Must be a PDF (.pdf extension and application/pdf MIME when provided)
 * - Must be non-empty and not exceed maximum allowed bytes
 */
export function validateManuscriptFile(
  file: { name: string; size: number; type?: string },
  maxSizeBytes: number = 15 * 1024 * 1024
): FileValidationResult {
  if (!file || !file.name) {
    return { valid: false, error: 'Invalid file. Only PDF manuscripts are accepted. Upload a PDF.' };
  }

  const hasPdfExt = file.name.trim().toLowerCase().endsWith('.pdf');
  const mime = typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';
  const hasInvalidMime = mime !== '' && mime !== 'application/pdf';

  if (!hasPdfExt || hasInvalidMime) {
    return {
      valid: false,
      error: 'Invalid file. Only PDF manuscripts (application/pdf) are accepted. Upload a PDF.',
    };
  }

  if (typeof file.size !== 'number' || file.size <= 0) {
    return {
      valid: false,
      error: 'Invalid file. The selected PDF file appears to be empty.',
    };
  }

  if (file.size > maxSizeBytes) {
    const maxMb = Number((maxSizeBytes / (1024 * 1024)).toFixed(1));
    const actualMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Invalid file. Uploaded file (${actualMb} MB) exceeds the ${maxMb} MB conference limit.`,
    };
  }

  return { valid: true };
}

const toAscii = (input: string): string =>
  String(input)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00b7/g, ' | ')
    .replace(/[^\x20-\x7E\n]/g, ' ');

const escPdfText = (input: string): string =>
  toAscii(input).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const wrapText = (text: string, maxChars: number): string[] => {
  const clean = toAscii(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
};

export interface PdfLine {
  text: string;
  fontSize: number;
  bold?: boolean;
  spacingBefore?: number;
}

/**
 * Builds a valid multi-line PDF 1.4 byte buffer with dynamically computed xref offsets.
 */
export function buildPdfBytes(docTitle: string, lines: PdfLine[], minPages: number = 1): Uint8Array {
  const pagesLines: PdfLine[][] = [];
  let currentPage: PdfLine[] = [];
  let y = 748;
  const bottomMargin = 56;

  for (const line of lines) {
    const step = line.fontSize * 1.42 + (line.spacingBefore || 0);
    if (y - step < bottomMargin && currentPage.length > 0) {
      pagesLines.push(currentPage);
      currentPage = [];
      y = 748;
    }
    currentPage.push(line);
    y -= step;
  }
  if (currentPage.length > 0 || pagesLines.length === 0) {
    pagesLines.push(currentPage);
  }
  while (pagesLines.length < Math.max(1, minPages)) {
    pagesLines.push([]);
  }

  // Object numbering:
  // 1: Info, 2: Catalog, 3: Pages, 4: Font F1 (Helvetica), 5: Font F2 (Helvetica-Bold)
  // Then for each page i: Page object (6 + i*2), Contents stream (7 + i*2)
  const objects: string[] = [];
  objects.push(
    `1 0 obj\n<< /Title (${escPdfText(docTitle.slice(0, 120))}) /Creator (AICMS Conference System) /Producer (AICMS PDF Generator) >>\nendobj\n`
  );
  objects.push(`2 0 obj\n<< /Type /Catalog /Pages 3 0 R >>\nendobj\n`);

  const pageRefs = pagesLines.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
  objects.push(`3 0 obj\n<< /Type /Pages /Kids [${pageRefs}] /Count ${pagesLines.length} >>\nendobj\n`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
  objects.push(`5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);

  pagesLines.forEach((pLines, idx) => {
    const pageObjId = 6 + idx * 2;
    const contentObjId = 7 + idx * 2;
    let cursorY = 748;
    const ops: string[] = ['BT'];
    for (const ln of pLines) {
      cursorY -= ln.spacingBefore || 0;
      const font = ln.bold ? '/F2' : '/F1';
      ops.push(`${font} ${ln.fontSize} Tf 1 0 0 1 50 ${cursorY.toFixed(1)} Tm (${escPdfText(ln.text)}) Tj`);
      cursorY -= ln.fontSize * 1.42;
    }
    ops.push('ET');
    const stream = ops.join('\n');

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 3 0 R /MediaBox [0 0 612 792] /Contents ${contentObjId} 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 2 0 R /Info 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const SAMPLE_MANUSCRIPT_TITLE =
  'Calibrated Uncertainty Estimation for Retrieval-Augmented Language Models';

export const SAMPLE_MANUSCRIPT_ABSTRACT =
  'Retrieval-augmented generation reduces hallucinations in large language models by grounding answers in external documents, yet confidence calibration remains a critical vulnerability in safety-critical deployments. We introduce CalibRAG, a dual-stage post-hoc calibration framework that evaluates retrieval document density and token-level logit entropy. Evaluated on HotpotQA and BioASQ benchmarks, CalibRAG reduces expected calibration error by 34.2 percent while preserving exact-match accuracy. Our analysis further shows that retrieval overlap and model uncertainty are complementary signals for reliable natural language processing pipelines.';

export const SAMPLE_MANUSCRIPT_KEYWORDS = [
  'Retrieval-Augmented Generation',
  'Uncertainty Estimation',
  'Model Calibration',
  'Natural Language Processing',
];

function buildSampleManuscriptPdf(): Uint8Array {
  const lines: PdfLine[] = [
    { text: 'AICMS 2026  |  Track: Artificial Intelligence & Machine Learning', fontSize: 9, bold: true },
    ...wrapText(SAMPLE_MANUSCRIPT_TITLE, 58).map((t, i) => ({
      text: t,
      fontSize: 20,
      bold: true,
      spacingBefore: i === 0 ? 10 : 0,
    })),
    { text: 'Sarah Lin, Bilal Farooq, Elena Rostova', fontSize: 11, spacingBefore: 14 },
    {
      text: 'Stanford University; Capital University of Science and Technology; University of Oxford',
      fontSize: 10,
    },
    {
      text: 's.lin@stanford.edu; b.farooq@cust.edu.pk; elena.rostova@stanford.edu',
      fontSize: 10,
    },
    { text: 'Abstract', fontSize: 12, bold: true, spacingBefore: 16 },
    ...wrapText(SAMPLE_MANUSCRIPT_ABSTRACT, 88).map((t) => ({ text: t, fontSize: 10 })),
    {
      text: `Keywords: ${SAMPLE_MANUSCRIPT_KEYWORDS.join(', ')}`,
      fontSize: 10,
      spacingBefore: 10,
    },
    { text: '1 Introduction', fontSize: 12, bold: true, spacingBefore: 16 },
    ...wrapText(
      'Large language models are increasingly deployed in question answering systems where users need calibrated confidence signals. Retrieval-augmented generation combines a retriever with a generative language model, but the resulting pipeline can be overconfident when retrieved passages are noisy or contradictory. This paper studies uncertainty estimation and model calibration for retrieval-augmented natural language processing.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: '2 Related Work', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      'Prior work on uncertainty quantification focuses on logit entropy, Monte Carlo dropout, and ensemble disagreement. Retrieval-specific calibration must additionally account for document overlap, passage ranking scores, and the grounding of generated spans. We build on transformer calibration methods and extend them with retrieval-aware features.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: '3 Method', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      'CalibRAG trains a lightweight calibration head on held-out queries. The head consumes token-level entropy, retrieval document density, rank agreement, and answer span stability. A temperature scaling stage maps the fused score to a calibrated probability. The method requires no retraining of the underlying language model and can be applied to any transformer-based reader.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: '4 Experimental Setup', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      'We evaluate on HotpotQA, BioASQ, and a held-out internal corpus of scientific questions. Metrics include expected calibration error, Brier score, exact match, and answer coverage. All experiments use a fixed retrieval index and report averages over five random seeds.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: '5 Results', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      'CalibRAG lowers expected calibration error by 34.2 percent relative to a temperature-scaled baseline while maintaining exact-match accuracy. Ablations show that retrieval density contributes the largest improvement on multi-hop questions, whereas span stability is most useful for biomedical queries. The method adds negligible inference latency.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: '6 Discussion', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      'Calibration signals are most reliable when the retriever returns overlapping evidence. When retrieved documents disagree, the calibration head becomes conservative and flags low confidence. This behaviour is desirable for safety-critical deployments but can reduce coverage on ambiguous questions. Future work will study adaptive retrieval and human-in-the-loop verification.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: '7 Conclusion', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      'We presented a retrieval-aware calibration framework for language models. Experiments across question answering benchmarks show improved uncertainty estimates without sacrificing accuracy. The approach provides a practical path toward safer natural language processing systems that communicate confidence honestly.',
      88
    ).map((t) => ({ text: t, fontSize: 10 })),
    { text: 'References', fontSize: 12, bold: true, spacingBefore: 14 },
    ...wrapText(
      '[1] Lin et al. Calibrated retrieval-augmented generation. In Proceedings of AICMS, 2026. [2] Farooq et al. Uncertainty estimation for grounded language models. Journal of Machine Learning Research, 2025. [3] Rostova et al. Evaluating confidence in question answering systems. In NeurIPS, 2024.',
      88
    ).map((t) => ({ text: t, fontSize: 9 })),
  ];

  return buildPdfBytes(SAMPLE_MANUSCRIPT_TITLE, lines, 7);
}

/**
 * Creates a real, text-based sample manuscript File for upload demos and tests.
 */
export function createSampleManuscriptFile(
  fileName: string = 'CalibRAG_LLM_Speech_2026.pdf'
): File {
  const bytes = buildSampleManuscriptPdf();
  return new File([bytes.buffer as ArrayBuffer], fileName, { type: 'application/pdf' });
}

/**
 * Creates a real PDF File with no text objects, simulating a scanned manuscript.
 */
export function createScannedManuscriptFile(
  fileName: string = 'Scanned_Manuscript_Unreadable_2026.pdf'
): File {
  const bytes = buildPdfBytes(
    'Scanned manuscript',
    [{ text: '', fontSize: 10 }],
    1
  );
  return new File([bytes.buffer as ArrayBuffer], fileName, { type: 'application/pdf' });
}

/**
 * Creates a real PDF File whose byte size exceeds the supplied limit.
 */
export function createOversizedManuscriptFile(
  maxSizeBytes: number,
  fileName: string = 'Oversized_Appendix_2026.pdf'
): File {
  const base = buildPdfBytes('Oversized manuscript', [
    { text: 'This PDF intentionally exceeds the conference upload limit for validation testing.', fontSize: 12 },
  ]);
  const targetSize = maxSizeBytes + 2 * 1024 * 1024;
  const padded = new Uint8Array(targetSize);
  padded.set(base, 0);
  return new File([padded.buffer as ArrayBuffer], fileName, { type: 'application/pdf' });
}

/**
 * Creates a real non-PDF File for format validation testing.
 */
export function createNonPdfManuscriptFile(
  fileName: string = 'Manuscript_Draft_2026.docx'
): File {
  const content = 'AICMS demo document. This is not a PDF file.';
  return new File([content], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/**
 * Creates a real supplementary File for the submission confirmation demo.
 */
export function createSupplementaryFile(
  fileName: string = 'Ablation_Appendix.pdf'
): File {
  const bytes = buildPdfBytes('Ablation Appendix', [
    { text: 'Supplementary ablation results and reproducibility notes.', fontSize: 12 },
  ]);
  return new File([bytes.buffer as ArrayBuffer], fileName, { type: 'application/pdf' });
}

/**
 * Creates and triggers a download of a clean sample PDF in browser.
 */
export function downloadSamplePdf(
  fileName: string = 'manuscript_sample.pdf',
  title: string = 'AICMS Manuscript Document'
): void {
  const lines: PdfLine[] = [
    ...wrapText(title, 62).map((t) => ({ text: t, fontSize: 15, bold: true })),
    { text: 'AICMS Conference Management System Document', fontSize: 11, spacingBefore: 12 },
    { text: `Generated on ${new Date().toLocaleDateString()} for AICMS Portal inspection.`, fontSize: 10, spacingBefore: 6 },
  ];
  const bytes = buildPdfBytes(title, lines, 1);
  const finalName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  triggerBlobDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), finalName);
}

/**
 * Generates and downloads a multi-line tabular PDF report safely in iframes (E10-US6)
 */
export function downloadPdfReport(
  fileName: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const lines: PdfLine[] = [
    ...wrapText(title, 62).map((t) => ({ text: t, fontSize: 14, bold: true })),
    ...wrapText(`${subtitle} | Generated: ${new Date().toLocaleDateString()}`, 84).map((t, i) => ({
      text: t,
      fontSize: 9,
      spacingBefore: i === 0 ? 4 : 0,
    })),
    { text: headers.join('  |  '), fontSize: 9, bold: true, spacingBefore: 12 },
    { text: '------------------------------------------------------------------------------------', fontSize: 9 },
  ];

  rows.forEach((row) => {
    const label = String(row[0] ?? '');
    const value = row.slice(1).map((c) => String(c)).join(' | ');
    if (row.length === 2 && value.length > 52) {
      lines.push({ text: `${label}:`, fontSize: 9, bold: true, spacingBefore: 4 });
      wrapText(value, 86).forEach((chunk) => lines.push({ text: `  ${chunk}`, fontSize: 9 }));
    } else {
      const combined = row.map((c) => String(c)).join('  |  ');
      wrapText(combined, 88).forEach((chunk) => lines.push({ text: chunk, fontSize: 9 }));
    }
  });

  const bytes = buildPdfBytes(title, lines, 1);
  const finalName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  triggerBlobDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), finalName);
}

/**
 * Triggers a download of formatted CSV data
 */
export function exportToCsv(fileName: string, headers: string[], rows: (string | number | boolean | null | undefined)[][]): void {
  const sanitize = (val: string | number | boolean | null | undefined): string => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const csvContent = [
    headers.map(sanitize).join(','),
    ...rows.map((row) => row.map(sanitize).join(',')),
  ].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const finalName = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  triggerBlobDownload(blob, finalName);
}

/**
 * Downloads PDF report cleanly (iframe-safe, never relies on popup blockers)
 */
export function openPrintableReportView(title: string, subtitle: string, headers: string[], rows: (string | number)[][]): void {
  downloadPdfReport(`${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`, title, subtitle, headers, rows);
}
