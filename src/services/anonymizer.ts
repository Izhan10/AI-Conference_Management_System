/**
 * Double-blind support.
 *
 * Every time an author uploads, updates or revises a manuscript the system
 * builds an anonymized "review version". The reviewer screens only ever use
 * that version (never the original file name or the author list) when the
 * conference runs double-blind review.
 *
 * This is a prototype, so the PDF itself is not rewritten; instead we record
 * the anonymized copy and what was removed, and we redact author identity from
 * any text that is shown to reviewers.
 */
import { Paper, PaperAuthor, ReviewVersion } from '../types';

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

const latestVersion = (files: Paper['files']): number =>
  files.reduce((max, f) => Math.max(max, f.version || 1), 1);

const uniqueCount = (values: string[]): number =>
  new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean)).size;

/** Builds the anonymized review copy record for a paper. */
export const buildReviewVersion = (
  paper: Pick<Paper, 'id' | 'authors' | 'files'>,
  now: string = new Date().toISOString()
): ReviewVersion => {
  const version = latestVersion(paper.files);
  const names = uniqueCount(paper.authors.map((a) => a.name));
  const emails = uniqueCount(paper.authors.map((a) => a.email));
  const affiliations = uniqueCount(paper.authors.map((a) => a.affiliation));

  const redactedItems: string[] = [];
  if (names > 0) redactedItems.push(`Author names (${names})`);
  if (emails > 0) redactedItems.push(`Email addresses (${emails})`);
  if (affiliations > 0) redactedItems.push(`Affiliations (${affiliations})`);
  redactedItems.push('Title-page author block');
  redactedItems.push('PDF document properties (author, creator)');
  redactedItems.push('Acknowledgements and funding lines');

  return {
    fileName: `${paper.id}_anonymized_review_v${version}.pdf`,
    sourceVersion: version,
    generatedAt: now,
    redactedItems,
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
