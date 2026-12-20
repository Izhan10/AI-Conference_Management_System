/**
 * In-memory store for uploaded manuscript files and their anonymized review
 * copies. Blobs and object URLs live for the browser session only; persisted
 * paper records keep just the file name and size.
 */
export interface SessionPdfFile {
  blob: Blob;
  objectUrl: string;
}

const reviewFiles = new Map<string, SessionPdfFile>();
const originalFiles = new Map<string, SessionPdfFile>();

const put = (map: Map<string, SessionPdfFile>, key: string, blob: Blob): SessionPdfFile => {
  const previous = map.get(key);
  if (previous) URL.revokeObjectURL(previous.objectUrl);
  const entry: SessionPdfFile = { blob, objectUrl: URL.createObjectURL(blob) };
  map.set(key, entry);
  return entry;
};

export const putReviewPdf = (fileName: string, blob: Blob): SessionPdfFile =>
  put(reviewFiles, fileName, blob);

export const getReviewPdf = (fileName: string): SessionPdfFile | undefined =>
  reviewFiles.get(fileName);

export const originalPdfKey = (paperId: string, version: number): string => `${paperId}:v${version}`;

export const putOriginalPdf = (paperId: string, version: number, blob: Blob): SessionPdfFile =>
  put(originalFiles, originalPdfKey(paperId, version), blob);

export const getOriginalPdf = (paperId: string, version: number): SessionPdfFile | undefined =>
  originalFiles.get(originalPdfKey(paperId, version));
