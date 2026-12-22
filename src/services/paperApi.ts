import { apiRequest } from './api';

export type ServerPaperStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'REVISION_REQUIRED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'CAMERA_READY'
  | 'PUBLISHED'
  | 'WITHDRAWN';

export interface ServerPaperAuthor {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  affiliation: string;
  country: string;
  isCorresponding: boolean;
  authorOrder: number;
}

export interface ServerPaperFile {
  id: string;
  kind: string;
  accessClass: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  anonymizationStatus: string | null;
  redactedItems?: string[];
  authorBlockFound?: boolean | null;
  anonymizationWarning?: string | null;
  createdAt: string;
}

export interface ServerPaperVersion {
  id: string;
  version: number;
  kind: string;
  status: ServerPaperStatus;
  note: string | null;
  createdAt: string;
  files: ServerPaperFile[];
}

export interface ServerPaper {
  id: string;
  reference: string;
  conferenceId: string;
  trackId: string | null;
  title: string;
  abstract: string;
  keywords: string[];
  paperType: string;
  status: ServerPaperStatus;
  currentVersion: number;
  submittedAt: string;
  updatedAt: string;
  withdrawnAt: string | null;
  authors: ServerPaperAuthor[];
  track: { id: string; name: string; description: string | null; topics: string[] } | null;
  versions: ServerPaperVersion[];
  files: ServerPaperFile[];
}

export interface PaperManuscriptInput {
  originalFileName: string;
  mimeType: 'application/pdf';
  sizeBytes: number;
  sha256: string;
  contentBase64: string;
}

export interface SubmitServerPaperInput {
  conferenceId: string;
  trackId?: string;
  title: string;
  abstract: string;
  keywords: string[];
  paperType: string;
  authors: Array<{
    name: string;
    email: string;
    affiliation?: string;
    country?: string;
    isCorresponding?: boolean;
  }>;
  coiInstitutions?: string[];
  manuscript: PaperManuscriptInput;
  note?: string;
}

export const listServerPapers = (conferenceId?: string): Promise<{ papers: ServerPaper[] }> =>
  apiRequest(conferenceId ? `/papers?conferenceId=${encodeURIComponent(conferenceId)}` : '/papers', {
    method: 'GET',
  });

export const getServerPaper = (paperId: string): Promise<{ paper: ServerPaper }> =>
  apiRequest(`/papers/${encodeURIComponent(paperId)}`, { method: 'GET' });

export const submitServerPaper = (input: SubmitServerPaperInput): Promise<{ paper: ServerPaper }> =>
  apiRequest('/papers', { method: 'POST', json: input });

export const updateServerSubmission = (
  paperId: string,
  input: {
    title?: string;
    abstract?: string;
    keywords?: string[];
    trackId?: string;
    paperType?: string;
    manuscript?: PaperManuscriptInput;
    note?: string;
  }
): Promise<{ paper: ServerPaper }> =>
  apiRequest(`/papers/${encodeURIComponent(paperId)}`, { method: 'PUT', json: input });

export const reviseServerPaper = (
  paperId: string,
  manuscript: PaperManuscriptInput,
  note?: string
): Promise<{ paper: ServerPaper }> =>
  apiRequest(`/papers/${encodeURIComponent(paperId)}/revise`, {
    method: 'POST',
    json: { manuscript, ...(note ? { note } : {}) },
  });

export const uploadServerCameraReady = (
  paperId: string,
  manuscript: PaperManuscriptInput
): Promise<{ paper: ServerPaper }> =>
  apiRequest(`/papers/${encodeURIComponent(paperId)}/camera-ready`, {
    method: 'POST',
    json: { manuscript },
  });

export const withdrawServerPaper = (paperId: string, reason?: string): Promise<{ paper: ServerPaper }> =>
  apiRequest(`/papers/${encodeURIComponent(paperId)}/withdraw`, {
    method: 'POST',
    json: reason ? { reason } : {},
  });

export const downloadServerPaperFileUrl = (fileId: string): string =>
  `/api/v1/paper-files/${encodeURIComponent(fileId)}`;

export const fileToBase64 = (file: File): Promise<{ sha256: string; contentBase64: string }> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the selected PDF.'));
    reader.onload = async () => {
      const bytes = new Uint8Array(reader.result as ArrayBuffer);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      let binary = '';
      const chunkSize = 0x8000;
      for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
      }
      resolve({ sha256: hash, contentBase64: btoa(binary) });
    };
    reader.readAsArrayBuffer(file);
  });
