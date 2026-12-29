import { PDFDocument, StandardFonts } from 'pdf-lib';

/**
 * Builds a real, valid PDF manuscript for upload through the UI. The page has
 * no extractable author block, so the on-device AI scan reports that it could
 * not read the paper and the author enters metadata manually — a supported
 * flow in AuthorSubmitPage. `marker` makes each file byte-unique so checksum
 * assertions are meaningful.
 */
export const buildManuscriptPdf = async (marker: string): Promise<Buffer> => {
  const doc = await PDFDocument.create();
  doc.setTitle(`E2E manuscript ${marker}`);
  doc.setProducer('AICMS E2E test fixture');
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(`Manuscript fixture ${marker}`, {
    x: 72,
    y: 720,
    size: 10,
    font,
  });
  const bytes = await doc.save();
  return Buffer.from(bytes);
};
