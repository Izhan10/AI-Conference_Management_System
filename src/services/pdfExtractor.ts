import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AI_DISCLAIMER } from './mockAI';

/*
 * Real client-side PDF metadata extraction.
 *
 * This module intentionally reads only the first two pages and only surfaces
 * values that were found in the PDF text layer. No filename heuristics, canned
 * papers, or invented values are used. The author remains responsible for
 * reviewing and editing every suggested field.
 */

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export const MIN_TEXT_LENGTH = 50;
export const MAX_ABSTRACT_LENGTH = 4000;
export const MAX_KEYWORDS = 8;
export const MAX_AUTHORS = 10;

export class ExtractionFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtractionFailed';
  }
}

export interface ExtractedCoAuthor {
  name: string;
  email?: string;
  affiliation?: string;
  country?: string;
}

export interface ExtractedTrackSuggestion {
  track: string;
  reason: string;
  /** Semantic similarity as a percentage (0-100); only set by the embedding model. */
  similarity?: number;
}

export interface ExtractedPaperMetadata {
  title?: string;
  abstract?: string;
  keywords: string[];
  paperType?: string;
  coAuthors: ExtractedCoAuthor[];
  suggestedTracks: ExtractedTrackSuggestion[];
  pageCount: number;
  textLength: number;
  disclaimer: string;
}

interface TextGlyph {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

interface TextLine {
  text: string;
  cleanText: string;
  markerText: string;
  x: number;
  endX: number;
  y: number;
  fontSize: number;
  pageIndex: number;
  pageWidth: number;
  pageHeight: number;
  column: 'full' | 'left' | 'right' | 'single';
}

interface TextPage {
  pageIndex: number;
  width: number;
  height: number;
  lines: TextLine[];
}

interface TitleMatch {
  title: string;
  startIndex: number;
  endIndex: number;
  topY: number;
  bottomY: number;
}

interface ColumnLayout {
  hasColumns: boolean;
  gutterX: number;
  leftStart: number;
  rightStart: number;
  leftMaxEnd: number;
  rightMinStart: number;
}

interface SuperscriptText {
  text: string;
  markers: string[];
}

interface ParsedAuthor {
  name: string;
  markers: string[];
  email?: string;
  affiliation?: string;
}

interface ParsedAffiliation {
  marker?: string;
  text: string;
  lineIndex: number;
}

const HEADER_PATTERNS: RegExp[] = [
  /^(?:proceedings|journal|preprint|arxiv|doi|copyright|©|https?:\/\/|www\.)/i,
  /^(?:paper\s*id|submission\s*id)\b/i,
  /^(?:page\s+\d+(?:\s*(?:\/|of)\s*\d+)?|\d+\s*\/\s*\d+)$/i,
  /^(?:under\s+review|accepted\s+for|to\s+appear|published\s+in|presented\s+at)\b/i,
  /^(?:vol\.?|volume|issue|no\.)\s*\d+/i,
  /^\d+$/,
  /^[IVXLCDM]{1,8}$/,
];

const VENUE_PATTERNS: RegExp[] = [
  /\b(?:proceedings|proc\.?|conference|symposium|workshop|congress|colloquium)\b.*\b(?:19|20)\d{2}\b/i,
  /\b(?:19|20)\d{2}\s+(?:ieee|cvf|acm|usenix|aaai|ijcai|springer|elsevier|wiley|mdpi)\b/i,
  /\b(?:ieee|cvf|acm|usenix|aaai|ijcai|springer|elsevier|wiley|mdpi)\b.*\b(?:19|20)\d{2}\b/i,
  /^(?:accepted|published|presented|to\s+appear|under\s+review)\b/i,
];

const SECTION_HEADING_PATTERNS: RegExp[] = [
  /^(?:abstract|a\s*b\s*s\s*t\s*r\s*a\s*c\s*t)\b/i,
  /^(?:keywords?|index\s+terms|key\s+words)\b/i,
  /^(?:introduction|related\s+work|background|motivation|method(?:ology)?|approach|system\s+design|experimental\s+setup|evaluation|results?|discussion|conclusion|conclusions|future\s+work|references|acknowledg(?:e)?ments?|appendix|ccs\s+concepts|acm\s+reference\s+format|categories\s+and\s+subject\s+descriptors)\b/i,
];

const HEADING_VERB_PATTERN =
  /\b(?:show|shows|shown|is|are|was|were|can|could|may|might|demonstrate|demonstrates|improve|improves|achieve|achieves|indicate|indicates|suggest|suggests|present|presents|propose|proposes|introduce|introduces|reduce|reduces|increase|increases|outperform|outperforms|allow|allows|provide|provides|remain|remains|has|have|had|do|does|did)\b/i;

const ABSTRACT_HEADING_PATTERN = /^(?:abstract|a\s*b\s*s\s*t\s*r\s*a\s*c\s*t)\b/i;

const KEYWORDS_HEADING_PATTERN =
  /^(?:key\s*words?|keywords?|index\s*terms?)\b\s*[:：.\-–—|]?\s*(.*)$/i;

const INTRODUCTION_HEADING_PATTERN =
  /^(?:\d{1,2}\s*[.)]?\s*|[IVX]{1,5}\s*[.)]?\s*)?introduction\b/i;

const INSTITUTION_PATTERN =
  /\b(?:university|universit[aä]t|institute|institution|college|school|department|dept\.?|faculty|laboratory|lab|centre|center|academy|polytechnic|hospital|research\s+group|inc\.?|ltd\.?|corp\.?)\b/i;

const NAME_PREFIXES =
  /^(?:dr|prof|professor|mr|mrs|ms|miss|assoc\.?\s+prof|asst\.?\s+prof)\.?\s+/i;

const NAME_SUFFIXES =
  /(?:\s*,?\s*(?:ph\.?d\.?|m\.?d\.?|m\.?s\.?c\.?|b\.?s\.?c\.?|m\.?b\.?a\.?))+\s*$/i;

const NAME_PARTICLES = new Set([
  'de',
  'del',
  'della',
  'der',
  'di',
  'da',
  'dos',
  'du',
  'la',
  'le',
  'van',
  'von',
  'bin',
  'al',
  'el',
  'y',
  'e',
  'ter',
  'ten',
]);

const COMPOUND_PREFIXES = new Set([
  'well',
  'self',
  'cross',
  'multi',
  'non',
  'pre',
  'post',
  'co',
  're',
  'state',
  'high',
  'low',
  'long',
  'short',
  'full',
  'half',
  'part',
  'time',
  'user',
  'task',
  'data',
  'model',
  'open',
  'real',
  'end',
  'decision',
  'rule',
  'knowledge',
  'human',
  'machine',
  'deep',
  'few',
  'zero',
  'one',
  'two',
  'three',
  'top',
  'bottom',
  'left',
  'right',
  'in',
  'out',
  'up',
  'down',
  'on',
  'off',
  'over',
  'under',
  'of',
]);

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const EMAIL_TEST = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const ARXIV_PATTERN = /\barxiv\s*[:\s]\s*\d{4}\.\d{4,5}(?:v\d+)?\b/i;
const DOI_PATTERN = /\bdoi\s*[:\s]\s*10\.\d{4,9}\/\S+/i;
const URL_PATTERN = /\bhttps?:\/\/\S+/i;
const PAGE_NUMBER_PATTERN = /^(?:page\s*)?\d{1,3}(?:\s*(?:\/|of)\s*\d{1,3})?$/i;

const MARKER_OPEN = '\uE000';
const MARKER_CLOSE = '\uE001';
const MARKER_TOKEN_PATTERN = new RegExp(`${MARKER_OPEN}([^${MARKER_CLOSE}]*)${MARKER_CLOSE}`, 'g');

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '\u2070': '0',
  '\u00b9': '1',
  '\u00b2': '2',
  '\u00b3': '3',
  '\u2074': '4',
  '\u2075': '5',
  '\u2076': '6',
  '\u2077': '7',
  '\u2078': '8',
  '\u2079': '9',
};

const TRACK_LEXICONS: Record<string, string[]> = {
  'artificial intelligence & machine learning': [
    'artificial intelligence',
    'machine learning',
    'deep learning',
    'neural network',
    'neural networks',
    'language model',
    'language models',
    'large language model',
    'large language models',
    'llm',
    'llms',
    'transformer',
    'transformers',
    'retrieval-augmented',
    'retrieval augmented',
    'rag',
    'natural language processing',
    'nlp',
    'calibration',
    'uncertainty',
    'classification',
    'generative',
    'inference',
    'representation learning',
    'reinforcement learning',
  ],
  'computer vision & multimedia': [
    'computer vision',
    'machine vision',
    'image',
    'images',
    'video',
    'videos',
    'segmentation',
    'object detection',
    'visual',
    'multimedia',
    'medical imaging',
    'convolutional',
    'diffusion model',
    'image generation',
    'recognition',
  ],
  'distributed & cloud systems': [
    'distributed',
    'cloud',
    'edge',
    'federated',
    'consensus',
    'latency',
    'throughput',
    'scalability',
    'microservice',
    'microservices',
    'serverless',
    'network',
    'networking',
    'fault tolerance',
    'byzantine',
    'data center',
    'virtualization',
  ],
  'software engineering & security': [
    'software engineering',
    'software',
    'security',
    'privacy',
    'vulnerability',
    'verification',
    'testing',
    'program analysis',
    'blockchain',
    'encryption',
    'fuzzing',
    'authentication',
    'secure',
    'malware',
  ],
  'human-computer interaction': [
    'human-computer interaction',
    'human computer interaction',
    'hci',
    'user study',
    'usability',
    'interface',
    'interaction design',
    'accessibility',
    'participant',
    'participants',
    'user experience',
    'ux',
  ],
};

const GENERIC_TRACK_STOP_WORDS = new Set([
  'and',
  '&',
  'of',
  'for',
  'the',
  'systems',
  'system',
  'computing',
  'technology',
  'technologies',
  'science',
  'sciences',
  'engineering',
  'applications',
  'application',
  'research',
]);

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const countTerm = (haystack: string, term: string): number => {
  if (!haystack || !term) return 0;
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}(?=$|[^a-z0-9])`, 'gi');
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(haystack)) !== null) {
    count += 1;
    if (match[0].length === 0) pattern.lastIndex += 1;
    if (count >= 25) break;
  }
  return count;
};

const normalizeWhitespace = (text: string): string => text.replace(/\s+/g, ' ').trim();

const normalizeAscii = (text: string): string =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const normalizeForMatch = (text: string): string =>
  normalizeAscii(text).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

const normalizePersonName = (value: string): string =>
  normalizeAscii(value)
    .replace(/^(?:dr|prof|professor|mr|mrs|ms|miss|assoc\.?\s+prof|asst\.?\s+prof)\.?\s+/i, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isHeaderLine = (text: string): boolean => HEADER_PATTERNS.some((pattern) => pattern.test(text.trim()));

const isPageNumberLine = (text: string): boolean => {
  const clean = text.trim();
  return PAGE_NUMBER_PATTERN.test(clean) || /^[IVXLCDM]{1,8}$/.test(clean);
};

const isVenueBanner = (text: string): boolean => {
  const clean = text.trim();
  if (clean.length > 140) return false;
  return VENUE_PATTERNS.some((pattern) => pattern.test(clean));
};

const isArxivOrDoi = (text: string): boolean =>
  ARXIV_PATTERN.test(text) || DOI_PATTERN.test(text) || URL_PATTERN.test(text);

const isSectionHeading = (text: string): boolean => {
  const clean = normalizeWhitespace(text);
  if (!clean || clean.length > 100) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (/[.!?]$/.test(clean) && words.length > 6) return false;
  if (/^\d{1,2}\s*[.)]?\s+[A-Z][A-Za-z]/.test(clean) && words.length <= 12) return true;
  if (/^[IVX]{1,5}\s*[.)]?\s+[A-Z]/.test(clean) && words.length <= 12) return true;
  if (!SECTION_HEADING_PATTERNS.some((pattern) => pattern.test(clean))) return false;
  if (HEADING_VERB_PATTERN.test(clean)) return false;
  return words.length <= 8;
};

const isAbstractHeading = (text: string): boolean =>
  ABSTRACT_HEADING_PATTERN.test(normalizeWhitespace(text));

const isIntroductionHeading = (text: string): boolean => {
  const clean = normalizeWhitespace(text);
  return clean.length <= 80 && INTRODUCTION_HEADING_PATTERN.test(clean);
};

const isStopHeading = (text: string): boolean => {
  const clean = normalizeWhitespace(text);
  if (!clean) return false;
  if (KEYWORDS_HEADING_PATTERN.test(clean)) return true;
  return isIntroductionHeading(clean) || isSectionHeading(clean);
};

const isInMarginalBand = (line: TextLine): boolean => {
  if (!line.pageHeight) return false;
  const band = line.pageHeight * 0.08;
  return line.y < band || line.y > line.pageHeight - band;
};

const stripSuperscripts = (text: string): string =>
  text
    .replace(/[\u00b9\u00b2\u00b3\u2070-\u2079]/g, '')
    .replace(/[*†‡§¶#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cleanTitle = (text: string): string => {
  let title = text
    .replace(/\u00ad/g, '')
    .replace(/[\u00b9\u00b2\u00b3\u2070-\u2079]/g, '')
    .replace(/[*†‡§¶#]/g, ' ')
    .replace(ARXIV_PATTERN, ' ')
    .replace(DOI_PATTERN, ' ')
    .replace(URL_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  title = title.replace(/\b([A-Z][a-z]+)\d{1,2}(?=\s|$)/g, '$1');
  title = title.replace(/(?:^|\s)\d{1,2}$/, '').trim();
  return title
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[,.;:!?\-\s]+|[,.;:!?\-\s]+$/g, '')
    .trim();
};

const joinGlyphs = (glyphs: TextGlyph[]): string => {
  const sorted = [...glyphs].sort((a, b) => a.x - b.x);
  let text = '';
  for (let i = 0; i < sorted.length; i++) {
    const glyph = sorted[i];
    if (i === 0) {
      text = glyph.str;
      continue;
    }
    const previous = sorted[i - 1];
    const gap = glyph.x - (previous.x + previous.width);
    const threshold = Math.max(1.5, Math.min(glyph.fontSize, previous.fontSize) * 0.12);
    const needsSpace =
      gap > threshold && !/[\s-]$/.test(text) && !/^[.,;:!?%)\]]/.test(glyph.str);
    text += needsSpace ? ` ${glyph.str}` : glyph.str;
  }
  return normalizeWhitespace(text);
};

const isMarkerString = (value: string): boolean => {
  const clean = value.trim();
  if (!clean) return false;
  if (/^[\d*†‡§¶#\u00b9\u00b2\u00b3\u2070-\u2079]{1,3}$/.test(clean)) return true;
  return /^[A-Za-z]{1,2}$/.test(clean);
};

const isSuperscriptGlyph = (glyph: TextGlyph, baseFont: number, baselineY: number): boolean => {
  if (!isMarkerString(glyph.str)) return false;
  if (glyph.fontSize > baseFont * 0.82) return false;
  const raised = glyph.y >= baselineY + Math.max(1, baseFont * 0.1);
  return raised || glyph.fontSize <= baseFont * 0.7;
};

const normalizeMarkerValue = (value: string): string[] => {
  const cleaned = value.trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/[,;]/).map((part) => part.trim()).filter(Boolean);
  const markers: string[] = [];
  for (const part of parts) {
    if (/[\u00b9\u00b2\u00b3\u2070-\u2079]/.test(part)) {
      for (const character of part) {
        const digit = SUPERSCRIPT_DIGITS[character];
        if (digit) markers.push(digit);
      }
      continue;
    }
    if (/^[\d*†‡§¶#]{1,3}$/.test(part)) markers.push(part);
    else if (/^[A-Za-z]{1,2}$/.test(part)) markers.push(part);
  }
  return markers;
};

const weightedFontSize = (glyphs: TextGlyph[]): number => {
  if (glyphs.length === 0) return 10;
  const counts = new Map<number, number>();
  for (const glyph of glyphs) {
    const key = Math.round(glyph.fontSize * 2) / 2;
    counts.set(key, (counts.get(key) || 0) + Math.max(1, glyph.str.trim().length));
  }
  return (
    Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 10
  );
};

const weightedBaselineY = (glyphs: TextGlyph[], baseFont: number): number => {
  const candidates = glyphs.filter((glyph) => glyph.fontSize >= baseFont * 0.9);
  const source = candidates.length > 0 ? candidates : glyphs;
  const counts = new Map<number, number>();
  for (const glyph of source) {
    const key = Math.round(glyph.y * 2) / 2;
    counts.set(key, (counts.get(key) || 0) + Math.max(1, glyph.str.trim().length));
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 0;
};

const joinGlyphsWithMarkers = (
  glyphs: TextGlyph[],
  baseFont: number,
  baselineY: number
): string => {
  const sorted = [...glyphs].sort((a, b) => a.x - b.x);
  let text = '';
  let lastBase: TextGlyph | null = null;
  for (const glyph of sorted) {
    if (isSuperscriptGlyph(glyph, baseFont, baselineY)) {
      for (const marker of normalizeMarkerValue(glyph.str)) {
        text += `${MARKER_OPEN}${marker}${MARKER_CLOSE}`;
      }
      continue;
    }
    if (lastBase) {
      const gap = glyph.x - (lastBase.x + lastBase.width);
      const threshold = Math.max(1.5, Math.min(glyph.fontSize, lastBase.fontSize) * 0.12);
      const needsSpace =
        gap > threshold && !/[\s-]$/.test(text) && !/^[.,;:!?%)\]]/.test(glyph.str);
      if (needsSpace) text += ' ';
    }
    text += glyph.str;
    lastBase = glyph;
  }
  return normalizeWhitespace(text);
};

const buildLineFromSegment = (
  segment: TextGlyph[],
  pageIndex: number,
  pageWidth: number,
  pageHeight: number
): TextLine => {
  const sorted = [...segment].sort((a, b) => a.x - b.x);
  const baseFont = weightedFontSize(sorted);
  const baselineY = weightedBaselineY(sorted, baseFont);
  const baseGlyphs = sorted.filter((glyph) => !isSuperscriptGlyph(glyph, baseFont, baselineY));
  return {
    text: joinGlyphs(sorted),
    cleanText: joinGlyphs(baseGlyphs),
    markerText: joinGlyphsWithMarkers(sorted, baseFont, baselineY),
    x: Math.min(...sorted.map((glyph) => glyph.x)),
    endX: Math.max(...sorted.map((glyph) => glyph.x + Math.max(0, glyph.width))),
    y: baselineY,
    fontSize: baseFont,
    pageIndex,
    pageWidth,
    pageHeight,
    column: 'single',
  };
};

const groupRows = (glyphs: TextGlyph[]): TextGlyph[][] => {
  const rows: { y: number; fontSize: number; glyphs: TextGlyph[] }[] = [];
  for (const glyph of glyphs) {
    if (!glyph.str.trim()) continue;
    let row = rows.find((candidate) => {
      const maxFont = Math.max(candidate.fontSize, glyph.fontSize);
      const glyphIsRaisedMarker =
        isMarkerString(glyph.str) && glyph.fontSize <= candidate.fontSize * 0.9;
      const rowIsRaisedMarker =
        candidate.glyphs.every((existing) => isMarkerString(existing.str)) &&
        candidate.fontSize <= glyph.fontSize * 0.9;
      const tolerance =
        glyphIsRaisedMarker || rowIsRaisedMarker
          ? Math.max(2, maxFont * 0.85)
          : Math.max(2, Math.min(candidate.fontSize, glyph.fontSize) * 0.8);
      return Math.abs(candidate.y - glyph.y) <= tolerance;
    });
    if (!row) {
      row = { y: glyph.y, fontSize: glyph.fontSize, glyphs: [] };
      rows.push(row);
    }
    row.glyphs.push(glyph);
    row.fontSize = Math.max(row.fontSize, glyph.fontSize);
  }
  for (const row of rows) {
    const baseFont = weightedFontSize(row.glyphs);
    row.fontSize = baseFont;
    row.y = weightedBaselineY(row.glyphs, baseFont);
  }
  return rows.sort((a, b) => b.y - a.y).map((row) => row.glyphs);
};

const splitRowSegments = (rowGlyphs: TextGlyph[], bodyFont: number): TextGlyph[][] => {
  const sorted = [...rowGlyphs].sort((a, b) => a.x - b.x);
  const segments: TextGlyph[][] = [];
  let current: TextGlyph[] = [];
  let lastEnd = -Infinity;
  for (const glyph of sorted) {
    if (current.length > 0) {
      const threshold = Math.max(10, Math.min(glyph.fontSize, bodyFont) * 1.15);
      if (glyph.x - lastEnd > threshold) {
        segments.push(current);
        current = [];
      }
    }
    current.push(glyph);
    lastEnd = Math.max(lastEnd, glyph.x + Math.max(0, glyph.width));
  }
  if (current.length > 0) segments.push(current);
  return segments;
};

const estimateBodyFont = (glyphs: TextGlyph[]): number => {
  const counts = new Map<number, number>();
  for (const glyph of glyphs) {
    if (!glyph.str.trim()) continue;
    const key = Math.round(glyph.fontSize * 2) / 2;
    counts.set(key, (counts.get(key) || 0) + glyph.str.trim().length);
  }
  return (
    Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 10
  );
};

const estimateBodyFontFromLines = (lines: TextLine[]): number => {
  const counts = new Map<number, number>();
  for (const line of lines) {
    const text = line.text.trim();
    if (!text || text.length < 20 || isInMarginalBand(line)) continue;
    const key = Math.round(line.fontSize * 2) / 2;
    counts.set(key, (counts.get(key) || 0) + text.length);
  }
  return (
    Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 10
  );
};

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)))];
};

const detectColumns = (
  lines: TextLine[],
  pageWidth: number,
  pageHeight: number,
  bodyFont: number
): ColumnLayout => {
  const noColumns: ColumnLayout = {
    hasColumns: false,
    gutterX: pageWidth / 2,
    leftStart: 0,
    rightStart: pageWidth,
    leftMaxEnd: 0,
    rightMinStart: pageWidth,
  };
  const candidates = lines.filter((line) => {
    const text = line.cleanText.trim();
    if (text.length < 4) return false;
    if (line.endX - line.x < 12) return false;
    if (line.fontSize < bodyFont * 0.75 || line.fontSize > bodyFont * 1.5) return false;
    if (isInMarginalBand(line)) return false;
    if (isHeaderLine(text) || isPageNumberLine(text)) return false;
    return true;
  });
  if (candidates.length < 8) return noColumns;

  const starts = candidates.map((line) => line.x).sort((a, b) => a - b);
  const tolerance = Math.max(8, pageWidth * 0.02);
  const clusters: { start: number; values: number[] }[] = [];
  for (const x of starts) {
    const last = clusters[clusters.length - 1];
    if (last && x - last.start <= tolerance * 2) last.values.push(x);
    else clusters.push({ start: x, values: [x] });
  }

  const minCount = Math.max(4, Math.ceil(candidates.length * 0.12));
  const strong = clusters
    .filter((cluster) => cluster.values.length >= minCount && cluster.start >= pageWidth * 0.05)
    .sort((a, b) => a.start - b.start);
  if (strong.length < 2) return noColumns;

  // Three (or more) columns spanning the page are ambiguous to order reliably,
  // so the caller falls back to plain top-to-bottom reading order.
  const distinctStarts = strong.filter(
    (cluster, index) => index === 0 || cluster.start - strong[index - 1].start > pageWidth * 0.14
  );
  if (
    distinctStarts.length >= 3 &&
    distinctStarts[distinctStarts.length - 1].start > pageWidth * 0.6
  ) {
    return noColumns;
  }

  const left = strong[0];
  const right = strong.find(
    (cluster) => cluster.start - left.start > pageWidth * 0.22 && cluster.values.length >= minCount
  );
  if (!right) return noColumns;

  const leftSegments = candidates.filter((line) => Math.abs(line.x - left.start) <= tolerance * 1.5);
  const rightSegments = candidates.filter((line) => Math.abs(line.x - right.start) <= tolerance * 1.5);
  if (leftSegments.length < 4 || rightSegments.length < 4) return noColumns;
  if (rightSegments.length < candidates.length * 0.18) return noColumns;

  const leftMaxEnd = percentile(leftSegments.map((line) => line.endX), 0.9);
  const rightMinStart = percentile(rightSegments.map((line) => line.x), 0.1);
  const gutterX =
    rightMinStart - leftMaxEnd >= 4
      ? (leftMaxEnd + rightMinStart) / 2
      : (left.start + right.start) / 2;
  if (gutterX <= left.start || gutterX >= right.start) return noColumns;

  return {
    hasColumns: true,
    gutterX,
    leftStart: left.start,
    rightStart: right.start,
    leftMaxEnd,
    rightMinStart,
  };
};

const assignColumns = (lines: TextLine[], layout: ColumnLayout): TextLine[] => {
  for (const line of lines) {
    if (!layout.hasColumns) {
      line.column = 'single';
    } else if (line.x < layout.gutterX - 2 && line.endX > layout.gutterX + 2) {
      line.column = 'full';
    } else if (line.x < layout.gutterX) {
      line.column = 'left';
    } else {
      line.column = 'right';
    }
  }
  return lines;
};

const orderLines = (lines: TextLine[], layout: ColumnLayout): TextLine[] => {
  const byY = (a: TextLine, b: TextLine): number => b.y - a.y || a.x - b.x;
  if (!layout.hasColumns) return [...lines].sort(byY);
  const left = lines.filter((line) => line.column === 'left').sort(byY);
  const right = lines.filter((line) => line.column === 'right').sort(byY);
  const full = lines.filter((line) => line.column === 'full').sort(byY);
  const isColumnContent = (line: TextLine): boolean =>
    !isInMarginalBand(line) && !isHeaderLine(line.cleanText) && !isPageNumberLine(line.cleanText);
  const leftContent = left.filter(isColumnContent);
  const rightContent = right.filter(isColumnContent);
  const columnTop = Math.max(
    leftContent.length > 0 ? leftContent[0].y : left.length > 0 ? left[0].y : -Infinity,
    rightContent.length > 0 ? rightContent[0].y : right.length > 0 ? right[0].y : -Infinity
  );
  const above = full.filter((line) => line.y > columnTop + 2);
  const below = full.filter((line) => line.y <= columnTop + 2);
  return [...above, ...left, ...right, ...below];
};

const buildReadingOrder = (
  glyphs: TextGlyph[],
  pageIndex: number,
  pageWidth: number,
  pageHeight: number
): TextLine[] => {
  const bodyFont = estimateBodyFont(glyphs);
  const lines: TextLine[] = [];
  for (const row of groupRows(glyphs)) {
    let segments = splitRowSegments(row, bodyFont);
    if (segments.length > 1) {
      const fonts = segments.map((segment) => weightedFontSize(segment));
      const allLarge = fonts.every((font) => font >= bodyFont * 1.2);
      const minX = Math.min(...segments.map((segment) => Math.min(...segment.map((glyph) => glyph.x))));
      const maxEnd = Math.max(
        ...segments.map((segment) =>
          Math.max(...segment.map((glyph) => glyph.x + Math.max(0, glyph.width)))
        )
      );
      if (allLarge && maxEnd - minX > pageWidth * 0.5) segments = [row];
    }
    for (const segment of segments) {
      const line = buildLineFromSegment(segment, pageIndex, pageWidth, pageHeight);
      if (line.text) lines.push(line);
    }
  }
  const layout = detectColumns(lines, pageWidth, pageHeight, bodyFont);
  return orderLines(assignColumns(lines, layout), layout);
};

const looksLikeAuthorLine = (text: string): boolean => {
  const clean = normalizeWhitespace(text);
  if (!clean || clean.length > 160) return false;
  if (EMAIL_TEST.test(clean) || INSTITUTION_PATTERN.test(clean)) return true;
  if (/\b(?:abstract|keywords?|index terms)\b/i.test(clean)) return true;
  if (/\b(?:corresponding author|equal contribution)\b/i.test(clean)) return true;
  const parts = clean
    .replace(/\s+and\s+/gi, ', ')
    .split(',')
    .map((part) => part.replace(NAME_PREFIXES, '').trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 12) return false;
  return parts.every((part) => {
    const tokens = part.split(/\s+/).filter(Boolean);
    if (tokens.length < 2 || tokens.length > 5) return false;
    return tokens.every(
      (token) =>
        /^[A-Z][A-Za-z'’.-]*$/.test(token) ||
        /^[A-Z]\.?$/.test(token) ||
        NAME_PARTICLES.has(token.toLowerCase())
    );
  });
};

const sanitizeMetadataTitle = (raw?: string): string | undefined => {
  if (!raw) return undefined;
  const title = raw.replace(/\s+/g, ' ').trim().replace(/^microsoft\s+word\s*[-–—:]\s*/i, '');
  if (!title || title.length < 8 || title.length > 400) return undefined;
  if (/^(?:untitled|unknown|document\d*|no title)$/i.test(title)) return undefined;
  if (/\.(?:pdf|docx?|tex|dvi|indd)$/i.test(title)) return undefined;
  return title;
};

const metadataMatchesPage = (title: string, pageText: string): boolean => {
  const tokens = normalizeForMatch(title).split(' ').filter((token) => token.length >= 3);
  if (tokens.length === 0) return false;
  if (tokens.length <= 2) return pageText.includes(normalizeForMatch(title));
  return tokens.filter((token) => pageText.includes(token)).length / tokens.length >= 0.8;
};

const findTitle = (lines: TextLine[], metadataTitle?: string): TitleMatch | undefined => {
  const isCandidate = (line: TextLine): boolean => {
    const text = line.cleanText.trim();
    if (text.length < 8 || text.length > 320) return false;
    if (isHeaderLine(text) || isVenueBanner(text) || isArxivOrDoi(text) || isPageNumberLine(text)) {
      return false;
    }
    if (isSectionHeading(text)) return false;
    return !EMAIL_TEST.test(text) && !INSTITUTION_PATTERN.test(text);
  };

  let candidates = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => isCandidate(line) && !isInMarginalBand(line));
  if (candidates.length === 0) {
    candidates = lines.map((line, index) => ({ line, index })).filter(({ line }) => isCandidate(line));
  }
  if (candidates.length === 0) return undefined;

  const maxFont = Math.max(...candidates.map(({ line }) => line.fontSize));
  const large = candidates
    .filter(({ line }) => line.fontSize >= maxFont * 0.9)
    .sort((a, b) => b.line.y - a.line.y || b.line.text.length - a.line.text.length);
  const anchor = large[0];
  if (!anchor) return undefined;

  const baseFont = anchor.line.fontSize;
  const canJoin = (line: TextLine): boolean => {
    const text = line.cleanText.trim();
    if (!text) return false;
    if (isHeaderLine(text) || isVenueBanner(text) || isArxivOrDoi(text) || isPageNumberLine(text)) {
      return false;
    }
    if (isSectionHeading(text)) return false;
    if (EMAIL_TEST.test(text) || INSTITUTION_PATTERN.test(text)) return false;
    if (line.fontSize < baseFont * 0.85) return false;
    return anchor.line.column === 'single' || line.column === anchor.line.column;
  };

  let start = anchor.index;
  let end = anchor.index;
  for (let i = start - 1; i >= 0; i--) {
    const line = lines[i];
    if (!canJoin(line)) break;
    if (Math.abs(lines[start].y - line.y) > baseFont * 1.9) break;
    start = i;
  }
  for (let i = end + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!canJoin(line)) break;
    if (Math.abs(lines[end].y - line.y) > baseFont * 1.9) break;
    end = i;
  }

  const blockLines = lines.slice(start, end + 1);
  let title = cleanTitle(blockLines.map((line) => line.cleanText.trim()).filter(Boolean).join(' '));
  const metadata = sanitizeMetadataTitle(metadataTitle);
  if (metadata && metadataMatchesPage(metadata, normalizeForMatch(lines.map((line) => line.cleanText).join(' ')))) {
    title = cleanTitle(metadata);
  }
  if (!title || title.length < 8) return undefined;
  if (title.length > 320) title = `${title.slice(0, 317).replace(/\s+\S*$/, '')}...`;
  return {
    title,
    startIndex: start,
    endIndex: end,
    topY: Math.max(...blockLines.map((line) => line.y)),
    bottomY: Math.min(...blockLines.map((line) => line.y)),
  };
};

const findAbstractIndex = (lines: TextLine[]): number =>
  lines.findIndex((line) => isAbstractHeading(line.cleanText));

const findIntroductionIndex = (lines: TextLine[]): number =>
  lines.findIndex((line) => isIntroductionHeading(line.cleanText));

const joinParagraphLines = (lines: string[]): string => {
  let result = '';
  for (const rawLine of lines) {
    const text = rawLine.trim();
    if (!text) continue;
    if (!result) {
      result = text;
      continue;
    }
    if (/\u00ad$/.test(result)) {
      result = result.slice(0, -1) + text;
      continue;
    }
    const hyphen = result.match(/([A-Za-z]+)-$/);
    if (hyphen) {
      const prefix = hyphen[1].toLowerCase();
      const next = text.charAt(0);
      if (/^[A-Z0-9]/.test(next) || COMPOUND_PREFIXES.has(prefix)) result += text;
      else result = result.slice(0, -1) + text;
      continue;
    }
    result += ` ${text}`;
  }
  return normalizeWhitespace(result);
};

const finalizeAbstract = (parts: string[], minLength = 30): string | undefined => {
  if (parts.length === 0) return undefined;
  let abstract = normalizeWhitespace(joinParagraphLines(parts)).replace(/^[\s:：.\-–—]+/, '').trim();
  if (abstract.length < minLength) return undefined;
  if (abstract.length > MAX_ABSTRACT_LENGTH) {
    abstract = abstract.slice(0, MAX_ABSTRACT_LENGTH);
    const lastSentence = Math.max(
      abstract.lastIndexOf('. '),
      abstract.lastIndexOf('? '),
      abstract.lastIndexOf('! ')
    );
    if (lastSentence > MAX_ABSTRACT_LENGTH * 0.6) abstract = abstract.slice(0, lastSentence + 1);
    else abstract = `${abstract.replace(/\s+\S*$/, '')}...`;
  }
  return abstract;
};

const isBodyNoiseLine = (line: TextLine): boolean => {
  const text = line.cleanText.trim();
  return isHeaderLine(text) || isPageNumberLine(text) || isVenueBanner(text);
};

const extractUnheadedAbstract = (
  lines: TextLine[],
  title: TitleMatch | undefined,
  bodyFont: number
): string | undefined => {
  const start = title ? title.endIndex + 1 : 0;
  const introIndex = lines.findIndex(
    (line, index) => index >= start && isIntroductionHeading(line.cleanText)
  );
  const end = introIndex >= 0 ? introIndex : lines.length;

  const qualifies = (parts: string[]): boolean => {
    if (parts.length === 0) return false;
    const words = parts.join(' ').split(/\s+/).filter(Boolean).length;
    return words >= 25;
  };

  let paragraph: string[] = [];
  let previous: TextLine | undefined;

  for (let i = start; i < end; i++) {
    const line = lines[i];
    const text = line.cleanText.trim();
    if (!text) continue;

    const isSeparator =
      isBodyNoiseLine(line) ||
      isStopHeading(text) ||
      looksLikeAuthorLine(text) ||
      INSTITUTION_PATTERN.test(text) ||
      EMAIL_TEST.test(text) ||
      line.fontSize > bodyFont * 1.25 ||
      (previous !== undefined &&
        (Math.abs(line.y - previous.y) > bodyFont * 1.9 || line.column !== previous.column));

    if (isSeparator) {
      if (qualifies(paragraph)) return finalizeAbstract(paragraph, 60);
      paragraph = [];
      previous = undefined;
      continue;
    }

    paragraph.push(text);
    previous = line;
    if (paragraph.join(' ').length >= MAX_ABSTRACT_LENGTH) break;
  }

  if (qualifies(paragraph)) return finalizeAbstract(paragraph, 60);
  return undefined;
};

const extractAbstract = (
  lines: TextLine[],
  abstractIndex: number,
  title: TitleMatch | undefined,
  bodyFont: number
): string | undefined => {
  if (abstractIndex < 0) return extractUnheadedAbstract(lines, title, bodyFont);
  const headingLine = lines[abstractIndex];
  const heading = headingLine.cleanText.trim();
  const inline = heading.replace(ABSTRACT_HEADING_PATTERN, '').replace(/^[\s:：.\-–—]+/, '').trim();
  const parts: string[] = inline ? [inline] : [];

  for (let i = abstractIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const text = line.cleanText.trim();
    if (!text) continue;
    if (isStopHeading(text)) break;
    if (isBodyNoiseLine(line)) continue;
    parts.push(text);
    if (parts.join(' ').length >= MAX_ABSTRACT_LENGTH) break;
  }
  return finalizeAbstract(parts);
};

const extractKeywords = (lines: TextLine[]): string[] => {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.cleanText.trim().match(KEYWORDS_HEADING_PATTERN);
    if (!match) continue;

    let raw = (match[1] || '').trim();
    let continuationLines = 0;
    let j = i + 1;
    while (j < lines.length && continuationLines < 4 && raw.length < 320) {
      const next = lines[j].cleanText.trim();
      if (!next) {
        j++;
        continue;
      }
      if (isStopHeading(next) || isHeaderLine(next) || isPageNumberLine(next)) break;
      if (!raw) {
        raw = next;
      } else {
        if (/[.!?]$/.test(raw)) break;
        if (next.split(/\s+/).filter(Boolean).length > 12) break;
        raw += ` ${next}`;
      }
      continuationLines++;
      j++;
    }

    const values = raw
      .replace(/^[\s:：.\-–—|]+/, '')
      .split(/[,;·•|]/)
      .map((value) => value.replace(/^\s*(?:and|&)\s+/i, '').replace(/[.\s]+$/, '').trim())
      .filter((value) => value.length >= 2 && value.length <= 80)
      .filter((value) => !/^(?:keywords?|key\s*words?|index\s*terms?)$/i.test(value));

    const unique: string[] = [];
    for (const value of values) {
      if (!unique.some((existing) => existing.toLowerCase() === value.toLowerCase())) unique.push(value);
      if (unique.length >= MAX_KEYWORDS) break;
    }
    if (unique.length > 0) return unique;
  }
  return [];
};

const expandBracedEmails = (text: string): string[] => {
  const emails: string[] = [];
  const pattern = /\{([^{}]+)\}\s*@\s*([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    for (const local of match[1].split(/[,;]/).map((part) => part.trim()).filter(Boolean)) {
      if (/^[A-Za-z0-9._%+-]+$/.test(local)) emails.push(`${local}@${match[2]}`.toLowerCase());
    }
  }
  return emails;
};

const extractEmails = (text: string): string[] => {
  const normal = (text.match(EMAIL_PATTERN) || []).map((email) => email.toLowerCase());
  return Array.from(new Set([...expandBracedEmails(text), ...normal]));
};

const removeEmails = (text: string): string =>
  text
    .replace(/\{[^{}]+\}\s*@\s*[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
    .replace(EMAIL_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isNameToken = (token: string): boolean => {
  const clean = token.replace(/^[.'’"-]+|[.'’"-]+$/g, '');
  if (!clean) return false;
  if (NAME_PARTICLES.has(clean.toLowerCase())) return true;
  return /^[A-Z][A-Za-z'’.-]*$/.test(clean) || /^[A-Z]\.?$/.test(clean);
};

const stripNameSuffixes = (name: string): string => name.replace(NAME_SUFFIXES, '').trim();

const looksLikePersonName = (text: string): boolean => {
  const clean = normalizeWhitespace(text);
  if (clean.length < 4 || clean.length > 80) return false;
  if (/[@\d]/.test(clean)) return false;
  if (INSTITUTION_PATTERN.test(clean)) return false;
  if (isSectionHeading(clean) || isHeaderLine(clean) || isPageNumberLine(clean)) return false;
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 6) return false;
  if (!tokens.some((token) => /^[A-Z]/.test(token))) return false;
  return tokens.every(isNameToken);
};

const parseMarkers = (text: string): SuperscriptText => {
  const markers: string[] = [];
  let cleaned = text.replace(MARKER_TOKEN_PATTERN, (_match, value: string) => {
    for (const marker of normalizeMarkerValue(value)) markers.push(marker);
    return '';
  });
  cleaned = cleaned.replace(/[\u00b9\u00b2\u00b3\u2070-\u2079]+/g, (sequence) => {
    for (const character of sequence) {
      const digit = SUPERSCRIPT_DIGITS[character];
      if (digit) markers.push(digit);
    }
    return '';
  });
  const trailing = cleaned.match(/([\d*†‡§]+)\s*$/);
  if (trailing) {
    for (const marker of trailing[1].split('')) markers.push(marker);
    cleaned = cleaned.slice(0, trailing.index).trim();
  }
  return { text: cleaned, markers };
};

const mergeMarkerOnlyParts = (parts: string[]): string[] => {
  const merged: string[] = [];
  for (const part of parts) {
    const withoutMarkers = part
      .replace(MARKER_TOKEN_PATTERN, '')
      .replace(/[\d*†‡§\u00b9\u00b2\u00b3\u2070-\u2079\s]/g, '');
    if (!withoutMarkers && merged.length > 0) merged[merged.length - 1] += part;
    else merged.push(part);
  }
  return merged;
};

const parseNamesFromClause = (
  clause: string,
  lineIndex: number,
  authors: ParsedAuthor[]
): void => {
  const withoutEmails = removeEmails(clause);
  if (!withoutEmails) return;

  const institutionIndex = withoutEmails.search(INSTITUTION_PATTERN);
  if (institutionIndex > 0) {
    const before = withoutEmails.slice(0, institutionIndex).trim();
    if (before) parseNamesFromClause(before, lineIndex, authors);
    return;
  }
  if (institutionIndex === 0) return;

  const normalized = withoutEmails
    .replace(/\s+and\s+/gi, ',')
    .replace(/\s*&\s*/g, ',')
    .replace(/\s*[·•]\s*/g, ',')
    .replace(/;/g, ',');
  const parts = mergeMarkerOnlyParts(
    normalized.split(',').map((part) => part.trim()).filter(Boolean)
  );

  for (const part of parts) {
    const marked = parseMarkers(part);
    let name = marked.text.replace(NAME_PREFIXES, '').replace(/\s+/g, ' ').trim();
    name = stripNameSuffixes(name);
    if (!looksLikePersonName(name)) continue;
    const existing = authors.find(
      (author) => normalizePersonName(author.name) === normalizePersonName(name)
    );
    if (existing) {
      existing.markers.push(...marked.markers);
      continue;
    }
    authors.push({ name, markers: marked.markers });
  }
};

const splitAffiliationMarkers = (text: string): { marker?: string; text: string }[] => {
  const tokens = Array.from(text.matchAll(MARKER_TOKEN_PATTERN));
  if (tokens.length > 0) {
    const parts: { marker?: string; text: string }[] = [];
    let cursor = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const index = token.index ?? 0;
      const before = text.slice(cursor, index).trim();
      if (before) parts.push({ text: before });
      const nextIndex = tokens[i + 1]?.index ?? text.length;
      const after = text.slice(index + token[0].length, nextIndex).trim();
      const markers = normalizeMarkerValue(token[1] || '');
      if (after) {
        if (markers.length === 0) parts.push({ text: after });
        else for (const marker of markers) parts.push({ marker, text: after });
      }
      cursor = nextIndex;
    }
    const tail = text.slice(cursor).trim();
    if (tail) parts.push({ text: tail });
    return parts;
  }

  const leading = text.match(
    /^\s*((?:\d{1,2}|[a-zA-Z])(?:\s*[,;]\s*(?:\d{1,2}|[a-zA-Z]))*)\s*[,:.\-–—]?\s*(?=[A-Z])/
  );
  if (leading) {
    const rest = text.slice(leading[0].length).trim();
    const markers = leading[1].split(/[,;]/).map((part) => part.trim()).filter(Boolean);
    return markers.map((marker) => ({ marker, text: rest }));
  }
  return [{ text }];
};

const parseAffiliationClause = (
  clause: string,
  lineIndex: number,
  affiliations: ParsedAffiliation[]
): void => {
  const cleaned = removeEmails(clause).trim();
  if (!cleaned || !INSTITUTION_PATTERN.test(cleaned)) return;

  const segments = splitAffiliationMarkers(cleaned);
  for (const segment of segments) {
    const text = segment.text
      .replace(/^[\s,;:.\-–—]+/, '')
      .replace(/[\s,;]+$/, '')
      .trim();
    if (text.length < 3 || !INSTITUTION_PATTERN.test(text)) continue;

    const previous = affiliations[affiliations.length - 1];
    if (
      previous &&
      (!segment.marker || segment.marker === previous.marker) &&
      /[,;–-]$/.test(previous.text) &&
      text.length > 0
    ) {
      previous.text = `${previous.text} ${text}`.replace(/\s+/g, ' ').trim();
      continue;
    }

    const existing = affiliations.find(
      (affiliation) =>
        (affiliation.marker || '') === (segment.marker || '') &&
        normalizeForMatch(affiliation.text) === normalizeForMatch(text)
    );
    if (existing) continue;
    affiliations.push({ marker: segment.marker, text, lineIndex });
  }
};

const localPartScore = (email: string, authorName: string): number => {
  const local = normalizeAscii(email.split('@')[0] || '').replace(/\d+/g, '');
  const compact = local.replace(/[^a-z]/g, '');
  const localTokens = local.split(/[^a-z]+/).filter(Boolean);
  const tokens = normalizePersonName(authorName).split(' ').filter(Boolean);
  if (tokens.length < 2 || compact.length < 2) return 0;
  const first = tokens[0];
  const last = tokens[tokens.length - 1];

  if (compact === first + last || compact === last + first) return 12;
  if (compact === first[0] + last || compact === last + first[0]) return 10;
  if (compact === first + last[0] || compact === last[0] + first) return 9;
  if (localTokens.includes(last) && localTokens.includes(first)) return 9;
  if (localTokens.includes(last) && localTokens.includes(first[0])) return 8;
  if (compact === last) return 6;
  if (compact.startsWith(last) && compact.length <= last.length + 2) return 6;
  if (localTokens.includes(last)) return 5;
  if (compact === first) return 4;
  return 0;
};

const findAuthorBlockLines = (
  lines: TextLine[],
  title: TitleMatch | undefined,
  abstractIndex: number,
  introIndex: number,
  bodyFont: number
): TextLine[] => {
  const titleBottom = title ? title.bottomY : Infinity;
  const regionLines = lines
    .filter((line, index) => (!title || index > title.endIndex) && line.y < titleBottom - 0.5)
    .sort((a, b) => b.y - a.y);
  const endCandidates: number[] = [];
  if (abstractIndex >= 0) endCandidates.push(lines[abstractIndex].y);
  if (introIndex >= 0) endCandidates.push(lines[introIndex].y);
  for (const line of regionLines) {
    if (KEYWORDS_HEADING_PATTERN.test(line.cleanText.trim())) endCandidates.push(line.y);
  }
  let stopY = endCandidates.length > 0 ? Math.max(...endCandidates) : -Infinity;
  for (const line of regionLines) {
    if (line.y <= stopY + 0.5) break;
    const text = line.cleanText.trim();
    if (!text) continue;
    if (isBodyNoiseLine(line) || looksLikeAuthorLine(text) || INSTITUTION_PATTERN.test(text)) continue;
    if (EMAIL_TEST.test(text) || isStopHeading(text)) continue;
    if (line.fontSize > bodyFont * 1.25) continue;
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words >= 8 || (text.length >= 35 && /[a-z]/.test(text))) {
      endCandidates.push(line.y);
      break;
    }
  }
  stopY = endCandidates.length > 0 ? Math.max(...endCandidates) : -Infinity;

  let blockLines = lines.filter((line, index) => {
    if (title && index <= title.endIndex) return false;
    if (line.y >= titleBottom - 0.5) return false;
    if (stopY > -Infinity && line.y <= stopY + 0.5) return false;
    if (isInMarginalBand(line)) return false;
    return true;
  });
  if (blockLines.length === 0) {
    const startIndex = title ? title.endIndex + 1 : 0;
    const endIndex = abstractIndex >= 0 ? abstractIndex : Math.min(lines.length, startIndex + 20);
    blockLines = lines.slice(startIndex, endIndex);
  }
  return blockLines;
};

const extractAuthorBlock = (
  lines: TextLine[],
  title: TitleMatch | undefined,
  abstractIndex: number,
  introIndex: number,
  bodyFont: number,
  currentUser?: { name?: string; email?: string }
): ParsedAuthor[] => {
  const blockLines = findAuthorBlockLines(lines, title, abstractIndex, introIndex, bodyFont);

  const authors: ParsedAuthor[] = [];
  const affiliations: ParsedAffiliation[] = [];
  const allEmails: string[] = [];

  for (const line of blockLines) {
    const markerText = line.markerText || line.text;
    const lineEmails = extractEmails(markerText);
    allEmails.push(...lineEmails);
    const withoutEmails = removeEmails(markerText);
    if (!withoutEmails) continue;

    for (const clause of withoutEmails.split(';').map((part) => part.trim()).filter(Boolean)) {
      const beforeCount = authors.length;
      const institutionIndex = clause.search(INSTITUTION_PATTERN);
      if (institutionIndex >= 0) {
        const before = clause.slice(0, institutionIndex).trim();
        if (before && looksLikePersonName(parseMarkers(before).text)) {
          parseNamesFromClause(before, 0, authors);
          parseAffiliationClause(clause.slice(institutionIndex), 0, affiliations);
        } else {
          parseAffiliationClause(clause, 0, affiliations);
        }
      } else {
        parseNamesFromClause(clause, 0, authors);
      }
      if (lineEmails.length === 1 && authors.length === beforeCount + 1) {
        authors[beforeCount].email = lineEmails[0];
      }
    }
  }

  const emailPool = Array.from(new Set(allEmails));
  const assignedEmails = new Set<string>();
  for (const author of authors) {
    if (author.email) assignedEmails.add(author.email);
  }

  for (const email of emailPool) {
    if (assignedEmails.has(email)) continue;
    let best: ParsedAuthor | undefined;
    let bestScore = 0;
    let tie = false;
    for (const author of authors) {
      if (author.email) continue;
      const score = localPartScore(email, author.name);
      if (score > bestScore) {
        best = author;
        bestScore = score;
        tie = false;
      } else if (score === bestScore && score > 0) {
        tie = true;
      }
    }
    if (best && bestScore >= 6 && !tie) {
      best.email = email;
      assignedEmails.add(email);
    }
  }

  const authorsWithoutEmail = authors.filter((author) => !author.email);
  const emailsLeft = emailPool.filter((email) => !assignedEmails.has(email));
  if (authors.length === 1 && authorsWithoutEmail.length === 1 && emailsLeft.length === 1) {
    authorsWithoutEmail[0].email = emailsLeft[0];
  }

  const markerMap = new Map<string, string[]>();
  for (const affiliation of affiliations) {
    if (!affiliation.marker) continue;
    const values = markerMap.get(affiliation.marker) || [];
    if (!values.some((value) => normalizeForMatch(value) === normalizeForMatch(affiliation.text))) {
      values.push(affiliation.text);
    }
    markerMap.set(affiliation.marker, values);
  }
  const unkeyedAffiliations = affiliations.filter((affiliation) => !affiliation.marker);
  const hasMarkers = affiliations.some((affiliation) => Boolean(affiliation.marker));

  const currentEmail = (currentUser?.email || '').toLowerCase();
  const currentName = normalizePersonName(currentUser?.name || '');

  return authors
    .map((author, index) => {
      let affiliation: string | undefined;
      const mapped = author.markers.flatMap((marker) => markerMap.get(marker) || []);
      if (mapped.length > 0) {
        affiliation = Array.from(new Set(mapped)).join('; ');
      } else if (authors.length === 1 && unkeyedAffiliations.length === 1) {
        affiliation = unkeyedAffiliations[0].text;
      } else if (!hasMarkers && unkeyedAffiliations.length === authors.length) {
        affiliation = unkeyedAffiliations[index]?.text;
      }
      const result: ParsedAuthor = { name: author.name, markers: [] };
      if (author.email) result.email = author.email;
      if (affiliation) result.affiliation = affiliation;
      return result;
    })
    .filter((author) => {
      if (currentEmail && author.email && author.email.toLowerCase() === currentEmail) return false;
      if (currentName && normalizePersonName(author.name) === currentName) return false;
      return true;
    })
    .slice(0, MAX_AUTHORS);
};

const resolvePaperType = (
  pageCount: number,
  text: string,
  availablePaperTypes: string[]
): string | undefined => {
  if (availablePaperTypes.length === 0) return undefined;
  const exact = (needle: string) =>
    availablePaperTypes.find((type) => type.trim().toLowerCase() === needle.toLowerCase());

  if (/\bworkshop\b/i.test(text)) {
    const workshop = exact('Workshop Paper') || availablePaperTypes.find((type) => /workshop/i.test(type));
    if (workshop) return workshop;
  }

  const desired = pageCount >= 6 ? 'Full Paper' : pageCount >= 4 ? 'Short Paper' : 'Poster';
  const match =
    exact(desired) ||
    availablePaperTypes.find((type) =>
      type.toLowerCase().includes(desired.split(' ')[0].toLowerCase())
    );
  return match;
};

const buildTrackSuggestions = (
  title: string,
  abstract: string | undefined,
  keywords: string[],
  fullText: string,
  availableTracks: string[],
  sourceLabel: string = 'the uploaded PDF'
): ExtractedTrackSuggestion[] => {
  if (availableTracks.length === 0) return [];

  const titleLow = title.toLowerCase();
  const abstractLow = (abstract || '').toLowerCase();
  const keywordsLow = keywords.join(' ').toLowerCase();
  const bodyLow = fullText.toLowerCase();

  const scored = availableTracks.map((track) => {
    const lexicon = TRACK_LEXICONS[track.toLowerCase()] || [];
    const genericTokens = track
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3 && !GENERIC_TRACK_STOP_WORDS.has(token));

    const matched = new Map<string, number>();
    const addMatches = (terms: string[], weight: number) => {
      for (const term of terms) {
        const titleCount = countTerm(titleLow, term);
        const keywordCount = countTerm(keywordsLow, term);
        const abstractCount = countTerm(abstractLow, term);
        const bodyCount = countTerm(bodyLow, term);
        const contribution =
          Math.min(5, titleCount) * 6 +
          Math.min(5, keywordCount) * 4 +
          Math.min(10, abstractCount) * 2 +
          Math.min(20, bodyCount) * weight;
        if (contribution <= 0) continue;
        const previous = matched.get(term) || 0;
        if (contribution > previous) matched.set(term, contribution);
      }
    };

    if (lexicon.length > 0) addMatches(lexicon, 1);
    if (genericTokens.length > 0) addMatches(genericTokens, 1);

    const fullTrackMatch = countTerm(bodyLow, track.toLowerCase());
    if (fullTrackMatch > 0) {
      matched.set(
        track.toLowerCase(),
        Math.max(matched.get(track.toLowerCase()) || 0, 18 + fullTrackMatch)
      );
    }

    const score = Array.from(matched.values()).reduce((sum, value) => sum + value, 0);
    const topTerms = Array.from(matched.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([term]) => term);

    return { track, score, topTerms };
  });

  scored.sort((a, b) => b.score - a.score);
  const positive = scored.filter((entry) => entry.score > 0);
  const suggestions: ExtractedTrackSuggestion[] = positive.slice(0, 3).map((entry) => ({
    track: entry.track,
    reason:
      entry.topTerms.length > 0
        ? `Matched ${entry.topTerms.map((term) => `"${term}"`).join(', ')} in ${sourceLabel}.`
        : `Related terms were found in ${sourceLabel}.`,
  }));

  if (suggestions.length < Math.min(2, availableTracks.length)) {
    for (const entry of scored) {
      if (suggestions.length >= Math.min(3, availableTracks.length)) break;
      if (suggestions.some((suggestion) => suggestion.track === entry.track)) continue;
      suggestions.push({
        track: entry.track,
        reason:
          sourceLabel === 'the uploaded PDF'
            ? 'No distinctive track terms were detected in the first two pages; review manually.'
            : `No distinctive track terms were detected in ${sourceLabel}; review manually.`,
      });
    }
  }

  return suggestions;
};

/**
 * Keyword-only track scoring. This is the existing heuristic used by the PDF
 * extractor and also serves as the offline fallback when the embedding model
 * cannot be loaded.
 */
export function suggestTracksByKeywords(
  title: string,
  abstract: string | undefined,
  keywords: string[],
  availableTracks: string[],
  options: { fullText?: string; sourceLabel?: string } = {}
): ExtractedTrackSuggestion[] {
  const fullText =
    options.fullText ?? [title, abstract || '', keywords.join(' ')].join(' ');
  return buildTrackSuggestions(
    title,
    abstract,
    keywords,
    fullText,
    availableTracks,
    options.sourceLabel
  );
}

async function readPdfText(
  file: File
): Promise<{
  pages: TextPage[];
  pageCount: number;
  textLength: number;
  metadataTitle?: string;
}> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });

  try {
    const document = await loadingTask.promise;
    const pageCount = document.numPages;
    let metadataTitle: string | undefined;
    try {
      const metadata = await document.getMetadata();
      const info = metadata?.info as Record<string, unknown> | undefined;
      if (typeof info?.Title === 'string') metadataTitle = info.Title;
    } catch {
      // Metadata is optional.
    }

    const pages: TextPage[] = [];
    const maxPages = Math.min(2, pageCount);

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const glyphs: TextGlyph[] = [];

      for (const item of content.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        if (!str || !str.trim()) continue;
        const transform = item.transform;
        const fontSize = Math.abs(item.height || transform[3] || transform[0] || 10) || 10;
        glyphs.push({
          str,
          x: transform[4] || 0,
          y: transform[5] || 0,
          width: item.width || 0,
          fontSize,
        });
      }

      pages.push({
        pageIndex: pageNumber - 1,
        width: viewport.width,
        height: viewport.height,
        lines: buildReadingOrder(glyphs, pageNumber - 1, viewport.width, viewport.height),
      });
      page.cleanup();
    }

    const textLength = pages.reduce(
      (sum, page) => sum + page.lines.reduce((lineSum, line) => lineSum + line.text.length, 0),
      0
    );

    return { pages, pageCount, textLength, ...(metadataTitle ? { metadataTitle } : {}) };
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractPaperMetadata(
  file: File,
  availableTracks: string[] = [],
  availablePaperTypes: string[] = [],
  currentUser?: { name?: string; email?: string }
): Promise<ExtractedPaperMetadata> {
  try {
    const { pages, pageCount, textLength, metadataTitle } = await readPdfText(file);

    if (textLength < MIN_TEXT_LENGTH) {
      throw new ExtractionFailed(
        'No selectable text layer was found in the first two pages. This PDF may be scanned. Enter the submission details manually or upload a text-based PDF.'
      );
    }

    const pageOne = pages[0]?.lines || [];
    const pageTwo = pages[1]?.lines || [];
    const allLines = pages.flatMap((page) => page.lines);
    const fullText = normalizeWhitespace(allLines.map((line) => line.cleanText).join(' '));
    const bodyFont = estimateBodyFontFromLines(pageOne);
    const titleMatch = findTitle(pageOne, metadataTitle);
    const introIndex = findIntroductionIndex(pageOne);
    let abstractLines = pageOne;
    let abstractIndex = findAbstractIndex(pageOne);
    if (abstractIndex < 0) {
      const pageTwoIndex = findAbstractIndex(pageTwo);
      if (pageTwoIndex >= 0) {
        abstractLines = pageTwo;
        abstractIndex = pageTwoIndex;
      }
    }
    const abstract = extractAbstract(abstractLines, abstractIndex, titleMatch, bodyFont);
    const pageOneKeywords = extractKeywords(pageOne);
    const keywords = pageOneKeywords.length > 0 ? pageOneKeywords : extractKeywords(pageTwo);
    const authorBlock = extractAuthorBlock(
      pageOne,
      titleMatch,
      abstractIndex,
      introIndex,
      bodyFont,
      currentUser
    );

    const coAuthors: ExtractedCoAuthor[] = authorBlock.map((author) => {
      const result: ExtractedCoAuthor = { name: author.name };
      if (author.email) result.email = author.email;
      if (author.affiliation) result.affiliation = author.affiliation;
      return result;
    });

    const paperType = resolvePaperType(pageCount, fullText, availablePaperTypes);
    const suggestedTracks = buildTrackSuggestions(
      titleMatch?.title || '',
      abstract,
      keywords,
      fullText,
      availableTracks
    );

    return {
      ...(titleMatch?.title ? { title: titleMatch.title } : {}),
      ...(abstract ? { abstract } : {}),
      keywords,
      ...(paperType ? { paperType } : {}),
      coAuthors,
      suggestedTracks,
      pageCount,
      textLength,
      disclaimer: AI_DISCLAIMER,
    };
  } catch (error) {
    if (error instanceof ExtractionFailed) throw error;
    console.error('PDF extraction failed', error);
    const name = (error as { name?: string })?.name;
    if (name === 'PasswordException') {
      throw new ExtractionFailed(
        'This PDF is password-protected, so its text could not be read. Remove the password or enter the submission details manually.'
      );
    }
    throw new ExtractionFailed(
      'This PDF could not be read. It may be corrupted or use an unsupported format. You can still enter the submission details manually.'
    );
  }
}

export interface AuthorBlockLineRect {
  /** Left edge in PDF user-space points (origin bottom-left). */
  x: number;
  /** Bottom edge in PDF user-space points. */
  y: number;
  width: number;
  height: number;
}

export interface AuthorBlockLocation {
  found: boolean;
  pageWidth: number;
  pageHeight: number;
  rects: AuthorBlockLineRect[];
  lines: string[];
  reason?: string;
}

/**
 * Locates the title-page author block (names, affiliations, e-mails) using the
 * same page-1 analysis as metadata extraction. Returns PDF user-space
 * rectangles for every line in the block so the anonymizer can paint over
 * them. Never throws: a missing text layer or unreadable page reports
 * `found: false` so the caller can still produce a review copy.
 */
export async function locateAuthorBlock(
  source: Blob | ArrayBuffer | Uint8Array
): Promise<AuthorBlockLocation> {
  const empty = (reason: string): AuthorBlockLocation => ({
    found: false,
    pageWidth: 0,
    pageHeight: 0,
    rects: [],
    lines: [],
    reason,
  });

  let bytes: Uint8Array;
  try {
    // Work on a copy: pdf.js transfers the buffer to its worker, which would
    // detach a caller-owned ArrayBuffer or Uint8Array.
    bytes =
      source instanceof Uint8Array
        ? new Uint8Array(source)
        : new Uint8Array(
            source instanceof ArrayBuffer ? source.slice(0) : await source.arrayBuffer()
          );
  } catch {
    return empty('Could not read the uploaded PDF.');
  }
  if (bytes.byteLength === 0) return empty('The uploaded PDF is empty.');

  let destroyDoc: (() => Promise<void>) | undefined;
  try {
    // Copy: pdf.js may transfer the buffer to its worker.
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
    destroyDoc = () => loadingTask.destroy();
    const doc = await loadingTask.promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const base = { pageWidth: viewport.width, pageHeight: viewport.height };

    let metadataTitle: string | undefined;
    try {
      const metadata = await doc.getMetadata();
      const info = metadata?.info as Record<string, unknown> | undefined;
      if (typeof info?.Title === 'string') metadataTitle = info.Title;
    } catch {
      // Metadata is optional.
    }

    const content = await page.getTextContent();
    const glyphs: TextGlyph[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str || !str.trim()) continue;
      const transform = item.transform;
      const fontSize = Math.abs(item.height || transform[3] || transform[0] || 10) || 10;
      glyphs.push({
        str,
        x: transform[4] || 0,
        y: transform[5] || 0,
        width: item.width || 0,
        fontSize,
      });
    }
    if (glyphs.length === 0) {
      return { ...base, found: false, rects: [], lines: [], reason: 'No selectable text on page 1.' };
    }

    const lines = buildReadingOrder(glyphs, 0, viewport.width, viewport.height);
    const bodyFont = estimateBodyFontFromLines(lines);
    const titleMatch = findTitle(lines, metadataTitle);
    const introIndex = findIntroductionIndex(lines);
    const abstractIndex = findAbstractIndex(lines);
    const blockLines = findAuthorBlockLines(lines, titleMatch, abstractIndex, introIndex, bodyFont).filter(
      (line) => line.cleanText.trim().length > 0
    );
    const parsedAuthors = extractAuthorBlock(lines, titleMatch, abstractIndex, introIndex, bodyFont);
    const hasIdentityText =
      parsedAuthors.length > 0 ||
      blockLines.some((line) => EMAIL_TEST.test(line.cleanText) || INSTITUTION_PATTERN.test(line.cleanText));

    if (blockLines.length === 0 || !hasIdentityText) {
      return {
        ...base,
        found: false,
        rects: [],
        lines: blockLines.map((line) => line.cleanText),
        reason: 'Author names, affiliations or e-mails were not found on page 1.',
      };
    }

    const rects: AuthorBlockLineRect[] = blockLines.map((line) => {
      const padX = Math.max(2, line.fontSize * 0.4);
      const x = Math.min(line.x, line.endX) - padX;
      const right = Math.max(line.x, line.endX) + padX;
      const bottom = line.y - Math.max(2, line.fontSize * 0.4);
      const top = line.y + line.fontSize * 1.3;
      return { x, y: bottom, width: Math.max(1, right - x), height: Math.max(1, top - bottom) };
    });

    return {
      ...base,
      found: true,
      rects,
      lines: blockLines.map((line) => line.cleanText),
    };
  } catch (error) {
    const name = (error as { name?: string })?.name;
    return empty(
      name === 'PasswordException'
        ? 'The uploaded PDF is password-protected.'
        : 'The text layer of the uploaded PDF could not be read.'
    );
  } finally {
    if (destroyDoc) {
      try {
        await destroyDoc();
      } catch {
        // Ignore cleanup failures.
      }
    }
  }
}
