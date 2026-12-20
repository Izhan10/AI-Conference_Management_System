/**
 * Double-blind support.
 *
 * Every time an author uploads, updates or revises a manuscript the system
 * builds a real anonymized "review version" PDF:
 * - page 1 is rendered to an image, the title-page author block (names,
 *   affiliations, e-mails) is painted over in solid white, and that image
 *   becomes page 1 of a new PDF;
 * - the remaining pages are copied unchanged;
 * - PDF metadata (Author, Creator, Producer, Title, keywords, ...) is cleared.
 *
 * The resulting Blob/object URL is kept in the session store and the paper's
 * reviewVersion records its name and size. Reviewer screens only ever use
 * this copy; the original stays visible to the Chair and the author.
 */
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { Paper, PaperAuthor, ReviewVersion } from '../types';
import { locateAuthorBlock } from './pdfExtractor';
import { putReviewPdf } from './reviewPdfStore';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export const AUTHOR_BLOCK_WARNING = 'Author block not found, check manually';

const INFO_METADATA_KEYS = [
  'Title',
  'Author',
  'Subject',
  'Keywords',
  'Creator',
  'Producer',
  'CreationDate',
  'ModDate',
  'Trapped',
];

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

const latestVersion = (files: Paper['files']): number =>
  files.reduce((max, f) => Math.max(max, f.version || 1), 1);

const uniqueCount = (values: string[]): number =>
  new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean)).size;

const buildRedactedItems = (
  authors: Pick<PaperAuthor, 'name' | 'email' | 'affiliation'>[],
  authorBlockFound: boolean
): string[] => {
  const redactedItems: string[] = [];
  if (authorBlockFound) {
    const names = uniqueCount(authors.map((a) => a.name));
    const emails = uniqueCount(authors.map((a) => a.email));
    const affiliations = uniqueCount(authors.map((a) => a.affiliation));
    if (names > 0) redactedItems.push(`Author names (${names})`);
    if (emails > 0) redactedItems.push(`Email addresses (${emails})`);
    if (affiliations > 0) redactedItems.push(`Affiliations (${affiliations})`);
    redactedItems.push('Title-page author block');
  }
  redactedItems.push('PDF document properties (author, creator)');
  return redactedItems;
};

/** Builds the anonymized review copy record for a paper (metadata only; legacy fallback). */
export const buildReviewVersion = (
  paper: Pick<Paper, 'id' | 'authors' | 'files'>,
  now: string = new Date().toISOString()
): ReviewVersion => {
  const version = latestVersion(paper.files);
  return {
    fileName: `${paper.id}_anonymized_review_v${version}.pdf`,
    sourceVersion: version,
    generatedAt: now,
    redactedItems: buildRedactedItems(paper.authors, false),
  };
};

/**
 * Returns the review version of a paper. Older records that were created
 * before this feature existed get one derived on the fly.
 */
export const getReviewVersion = (paper: Paper): ReviewVersion =>
  paper.reviewVersion ||
  buildReviewVersion(paper, paper.updatedAt || paper.submittedAt || new Date().toISOString());

/** Removes author names, emails and affiliations from free text. */
export const redactAuthorInfo = (text: string, authors: PaperAuthor[]): string => {
  if (!text) return text;
  let out = text;

  const terms: { value: string; label: string }[] = [];
  authors.forEach((a) => {
    if (a.name && a.name.trim().length >= 3) terms.push({ value: a.name.trim(), label: '[Author withheld]' });
    if (a.affiliation && a.affiliation.trim().length >= 3) {
      terms.push({ value: a.affiliation.trim(), label: '[Institution withheld]' });
    }
    if (a.email && a.email.trim()) terms.push({ value: a.email.trim(), label: '[Email withheld]' });
  });

  // Longest first so "Dr. Jane Smith" is replaced before "Jane Smith".
  terms
    .sort((x, y) => y.value.length - x.value.length)
    .forEach(({ value, label }) => {
      out = out.replace(new RegExp(escapeRegExp(value), 'gi'), label);
    });

  return out.replace(EMAIL_RE, '[Email withheld]');
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const stripPdfMetadata = (doc: PDFDocument): void => {
  // Remove the XMP metadata stream from the catalog if present.
  try {
    const catalog = doc.catalog;
    if (catalog.get(PDFName.of('Metadata'))) {
      catalog.delete(PDFName.of('Metadata'));
    }
  } catch {
    // Catalog cleanup is best effort.
  }

  // Clear every Info dictionary entry (Author, Creator, Producer, Title, ...).
  try {
    const infoRef = doc.context.trailerInfo.Info;
    if (infoRef) {
      const info = doc.context.lookup(infoRef);
      if (info instanceof PDFDict) {
        INFO_METADATA_KEYS.forEach((key) => {
          info.delete(PDFName.of(key));
        });
      }
    }
  } catch {
    // Info dictionary cleanup is best effort.
  }

  // pdf-lib may lazily write default producer/dates; blank them explicitly.
  try {
    doc.setTitle('');
    doc.setAuthor('');
    doc.setSubject('');
    doc.setKeywords([]);
    doc.setCreator('');
    doc.setProducer('');
  } catch {
    // Ignore metadata setters if the info dictionary is absent.
  }
};

const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode the anonymized page image.'));
    }, type, quality);
  });

const buildFallbackCopy = async (originalBytes: ArrayBuffer): Promise<Blob> => {
  const source = await PDFDocument.load(originalBytes, { ignoreEncryption: true, updateMetadata: false });
  const out = await PDFDocument.create();
  if (source.getPageCount() > 0) {
    const copied = await out.copyPages(source, source.getPageIndices());
    copied.forEach((page) => out.addPage(page));
  }
  stripPdfMetadata(out);
  const bytes = await out.save();
  return new Blob([toArrayBuffer(bytes)], { type: 'application/pdf' });
};

export interface AnonymizeManuscriptInput {
  paperId: string;
  version: number;
  authors: Pick<PaperAuthor, 'name' | 'email' | 'affiliation'>[];
  /** The original PDF uploaded by the author. */
  file: File | Blob;
  now?: string;
}

export interface AnonymizeManuscriptResult {
  reviewVersion: ReviewVersion;
  blob: Blob;
}

/**
 * Builds the anonymized review PDF for an uploaded manuscript and stores the
 * Blob/object URL in the session store. Never serves or mutates the original.
 */
export const buildAnonymizedReviewVersion = async (
  input: AnonymizeManuscriptInput
): Promise<AnonymizeManuscriptResult> => {
  const now = input.now ?? new Date().toISOString();
  const fileName = `${input.paperId}_anonymized_review_v${input.version}.pdf`;
  const originalBytes = await input.file.arrayBuffer();

  let authorBlockFound = false;
  let blob: Blob;

  try {
    const location = await locateAuthorBlock(new Uint8Array(originalBytes));
    authorBlockFound = location.found;

    // Render page 1 with pdf.js. It transfers its input buffer to the worker,
    // so hand it a copy to keep `originalBytes` intact for pdf-lib.
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(originalBytes.slice(0)) });
    try {
      const pdf = await loadingTask.promise;
      const page = await pdf.getPage(1);
      const baseViewport = page.getViewport({ scale: 1 });
      const maxDimension = Math.max(baseViewport.width, baseViewport.height, 1);
      const scale = Math.max(1, Math.min(2, 2400 / maxDimension));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context is unavailable.');

      await page.render({ canvas, viewport }).promise;

      // Ensure an opaque white base even if the renderer left transparency.
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();

      // Paint solid white over the author block located on page 1.
      if (authorBlockFound && location.rects.length > 0) {
        ctx.fillStyle = '#ffffff';
        for (const rect of location.rects) {
          const [vx1, vy1] = viewport.convertToViewportPoint(rect.x, rect.y);
          const [vx2, vy2] = viewport.convertToViewportPoint(rect.x + rect.width, rect.y + rect.height);
          const left = Math.min(vx1, vx2) - 2;
          const top = Math.min(vy1, vy2) - 2;
          const width = Math.abs(vx2 - vx1) + 4;
          const height = Math.abs(vy2 - vy1) + 4;
          ctx.fillRect(left, top, width, height);
        }
      }

      const imageBlob = await canvasToBlob(canvas, 'image/png');
      const imageBytes = new Uint8Array(await imageBlob.arrayBuffer());

      // Rebuild the PDF with pdf-lib: flattened page 1 + untouched remaining pages.
      const sourceDoc = await PDFDocument.load(originalBytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      if (sourceDoc.getPageCount() < 1) throw new Error('The PDF has no pages.');

      const outDoc = await PDFDocument.create();
      const image = await outDoc.embedPng(imageBytes);
      const firstPage = outDoc.addPage([baseViewport.width, baseViewport.height]);
      firstPage.drawImage(image, {
        x: 0,
        y: 0,
        width: firstPage.getWidth(),
        height: firstPage.getHeight(),
      });

      const remainingIndices = sourceDoc.getPageIndices().slice(1);
      if (remainingIndices.length > 0) {
        const copied = await outDoc.copyPages(sourceDoc, remainingIndices);
        copied.forEach((copiedPage) => outDoc.addPage(copiedPage));
      }

      stripPdfMetadata(outDoc);
      const outBytes = await outDoc.save();
      blob = new Blob([toArrayBuffer(outBytes)], { type: 'application/pdf' });
    } finally {
      try {
        await loadingTask.destroy();
      } catch {
        // Ignore cleanup failures.
      }
    }
  } catch {
    // Even if rendering fails we still produce a metadata-cleared copy and
    // warn the Chair that the author block could not be processed.
    authorBlockFound = false;
    blob = await buildFallbackCopy(originalBytes);
  }

  putReviewPdf(fileName, blob);

  const reviewVersion: ReviewVersion = {
    fileName,
    sourceVersion: input.version,
    generatedAt: now,
    redactedItems: buildRedactedItems(input.authors, authorBlockFound),
    size: blob.size,
    authorBlockFound,
    ...(authorBlockFound ? {} : { warning: AUTHOR_BLOCK_WARNING }),
  };

  return { reviewVersion, blob };
};
