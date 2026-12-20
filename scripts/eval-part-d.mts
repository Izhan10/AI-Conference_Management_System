/**
 * Part D verification harness.
 *
 * For every PDF in test-papers/ it:
 *  1. runs the real PDF extractor (via the same esbuild loader as eval-extractor),
 *  2. records the keyword-based track ranking (the "before" heuristic),
 *  3. runs the same MiniLM model locally through Transformers.js (the "after"
 *     ranking) and compares both against expected.json.
 *
 * Usage: npx tsx scripts/eval-part-d.mts
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Buffer } from 'node:buffer';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { env, pipeline } from '@huggingface/transformers';
import { SEED_CONFERENCES } from '../src/data/seed.ts';
import type {
  ExtractedPaperMetadata,
  ExtractedTrackSuggestion,
  extractPaperMetadata as ExtractPaperMetadata,
  suggestTracksByKeywords as SuggestTracksByKeywords,
} from '../src/services/pdfExtractor.ts';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const papersDir = join(projectRoot, 'test-papers');
const modelDir = join(projectRoot, 'public', 'models', 'Xenova', 'all-MiniLM-L6-v2').replace(/\\/g, '/');
const require = createRequire(import.meta.url);

const MAX_ABSTRACT_CHARS = 1200;
const MAX_KEYWORDS = 12;
const TOP_N = 3;

type ExtractorModule = {
  extractPaperMetadata: typeof ExtractPaperMetadata;
  suggestTracksByKeywords: typeof SuggestTracksByKeywords;
};

interface ExpectedPaper {
  title?: string;
  expectedTrack?: string;
  keywords?: string[];
  paperType?: string;
  coAuthors?: { name: string; email: string; affiliation: string }[];
  expectExtractionFailure?: boolean;
}

const loadExtractor = async (): Promise<ExtractorModule> => {
  const legacyPdf = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href;
  const legacyWorker = pathToFileURL(
    require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  ).href;

  const result = await build({
    absWorkingDir: projectRoot,
    entryPoints: [join(projectRoot, 'src/services/pdfExtractor.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    logLevel: 'silent',
    plugins: [
      {
        name: 'node-pdfjs-legacy',
        setup(pluginBuild) {
          pluginBuild.onResolve({ filter: /\?url$/ }, () => ({
            path: 'worker-url',
            namespace: 'pdf-worker-url',
          }));
          pluginBuild.onLoad({ filter: /.*/, namespace: 'pdf-worker-url' }, () => ({
            contents: `export default ${JSON.stringify(legacyWorker)};`,
            loader: 'js',
          }));
          pluginBuild.onResolve({ filter: /^pdfjs-dist$/ }, () => ({
            path: legacyPdf,
            external: true,
          }));
        },
      },
    ],
  });

  const code = result.outputFiles?.[0]?.text;
  if (!code) throw new Error('esbuild produced no output for pdfExtractor.ts');
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  return (await import(dataUrl)) as ExtractorModule;
};

const normalizeText = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const keywordCandidates = (keywords: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of keywords) {
    const keyword = raw.trim();
    if (!keyword) continue;
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(keyword);
    if (result.length >= MAX_KEYWORDS) break;
  }
  return result;
};

const buildTrackText = (track: string, topics?: string[]): string => {
  const cleanTopics = (topics || []).map((topic) => topic.trim()).filter(Boolean);
  return cleanTopics.length > 0 ? `${track}. Topics: ${cleanTopics.join(', ')}` : track;
};

const buildPaperText = (
  title: string,
  abstract: string | undefined,
  keywords: string[]
): string => {
  const keywordText = keywords.length > 0 ? `Keywords: ${keywords.join(', ')}` : '';
  return [title.trim(), keywordText, (abstract || '').trim().slice(0, MAX_ABSTRACT_CHARS)]
    .filter(Boolean)
    .join('\n');
};

const dot = (a: Float32Array, b: Float32Array): number => {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += a[i] * b[i];
  return total;
};

const cosine = (a: Float32Array, b: Float32Array): number => dot(a, b);

const conference =
  SEED_CONFERENCES.find((candidate) => candidate.acronym === 'AICMS 2026') ?? SEED_CONFERENCES[0];
const tracks = conference?.cfp?.tracks?.length
  ? conference.cfp.tracks
  : [
      'Artificial Intelligence & Machine Learning',
      'Computer Vision & Multimedia',
      'Distributed & Cloud Systems',
      'Software Engineering & Security',
      'Human-Computer Interaction',
    ];
const trackTopics = conference?.cfp?.trackTopics ?? {};
const paperTypes = conference?.cfp?.rules?.paperTypes?.length
  ? conference.cfp.rules.paperTypes
  : ['Full Paper', 'Short Paper', 'Poster'];

const rankPosition = (suggestions: { track: string }[], expected?: string): number | null => {
  if (!expected) return null;
  const index = suggestions.findIndex((suggestion) => suggestion.track === expected);
  return index >= 0 ? index + 1 : null;
};

const truncate = (value: string, max: number): string => {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 3).trimEnd()}...`;
};

const field = (ok: boolean): string => (ok ? 'ok' : 'MISS');

const main = async () => {
  if (!existsSync(papersDir)) {
    console.error(`No test-papers directory found at ${papersDir}`);
    process.exitCode = 1;
    return;
  }

  const expected = JSON.parse(
    await readFile(join(papersDir, 'expected.json'), 'utf8')
  ) as Record<string, ExpectedPaper>;

  const pdfNames = (await readdir(papersDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.pdf'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (pdfNames.length === 0) {
    console.error(`No PDFs found in ${papersDir}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Part D verification - ${pdfNames.length} file(s)`);
  console.log(`Conference: ${conference?.acronym || 'AICMS 2026'}`);
  console.log(`Tracks (${tracks.length}): ${tracks.join(' | ')}\n`);

  const { extractPaperMetadata } = await loadExtractor();

  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  console.log('Loading local MiniLM model...');
  const extractor = await pipeline('feature-extraction', modelDir, { dtype: 'q8' });
  console.log('Model ready.\n');

  const trackTexts = tracks.map((track) => buildTrackText(track, trackTopics[track]));
  const trackOutput = await extractor(trackTexts, { pooling: 'mean', normalize: true });
  const dim = trackOutput.dims[trackOutput.dims.length - 1];
  const trackVectors = tracks.map((_, index) =>
    trackOutput.data.subarray(index * dim, (index + 1) * dim)
  );

  const rows: {
    file: string;
    expected?: string;
    keywordRank: number | null;
    mlRank: number | null;
    mlTop: ExtractedTrackSuggestion[];
    keywordTop: ExtractedTrackSuggestion[];
    metadata?: ExtractedPaperMetadata;
    error?: string;
    fieldStatus: string[];
  }[] = [];

  for (const file of pdfNames) {
    const spec = expected[file] || {};
    if (spec.expectExtractionFailure) {
      try {
        const bytes = await readFile(join(papersDir, file));
        await extractPaperMetadata(
          new File([bytes], file, { type: 'application/pdf' }),
          tracks,
          paperTypes
        );
        rows.push({
          file,
          expected: '(expected failure)',
          keywordRank: null,
          mlRank: null,
          mlTop: [],
          keywordTop: [],
          error: 'Expected extraction to fail, but it succeeded.',
          fieldStatus: [],
        });
      } catch (error) {
        rows.push({
          file,
          expected: '(expected failure)',
          keywordRank: null,
          mlRank: null,
          mlTop: [],
          keywordTop: [],
          error: `OK - ${error instanceof Error ? error.message : String(error)}`,
          fieldStatus: [],
        });
      }
      continue;
    }

    try {
      const bytes = await readFile(join(papersDir, file));
      const metadata = await extractPaperMetadata(
        new File([bytes], file, { type: 'application/pdf' }),
        tracks,
        paperTypes
      );

      const keywords = keywordCandidates(metadata.keywords);
      const paperText = buildPaperText(metadata.title || '', metadata.abstract, keywords);
      const texts = [paperText, ...keywords];
      const output = await extractor(texts, { pooling: 'mean', normalize: true });
      const paperVector = output.data.subarray(0, dim);
      const keywordVectors = keywords.map((_, index) =>
        output.data.subarray((index + 1) * dim, (index + 2) * dim)
      );

      const scored = tracks.map((track, index) => {
        const trackText = trackTexts[index];
        const trackVector = trackVectors[index];
        const similarity = cosine(paperVector, trackVector);
        const keywordScores = keywords.map((keyword, keywordIndex) => ({
          keyword,
          score:
            Math.max(0, cosine(keywordVectors[keywordIndex], trackVector)) +
            (normalizeText(trackText).includes(normalizeText(keyword)) ? 1 : 0),
        }));
        return { track, trackText, similarity, keywordScores, topics: trackTopics[track] || [] };
      });

      scored.sort((a, b) => b.similarity - a.similarity);
      const mlTop: ExtractedTrackSuggestion[] = scored.slice(0, TOP_N).map((entry) => {
        const closest = entry.keywordScores
          .sort((a, b) => b.score - a.score)
          .slice(0, TOP_N)
          .map((item) => item.keyword);
        const topicsText =
          closest.length > 0
            ? closest.join(', ')
            : entry.topics.length > 0
              ? entry.topics.slice(0, TOP_N).join(', ')
              : entry.track;
        return {
          track: entry.track,
          similarity: Math.round(Math.max(0, Math.min(1, entry.similarity)) * 100),
          reason: `Closest topics: ${topicsText} - ${Math.round(
            Math.max(0, Math.min(1, entry.similarity)) * 100
          )}% similarity`,
        };
      });

      const keywordTop = metadata.suggestedTracks;
      const fieldStatus = [
        `title:${field(
          !spec.title ||
            normalizeText(metadata.title || '') === normalizeText(spec.title)
        )}`,
        `abstract:${field(Boolean(metadata.abstract && metadata.abstract.length > 100))}`,
        `keywords:${field(
          (spec.keywords || []).every((keyword) =>
            metadata.keywords.some(
              (extracted) => normalizeText(extracted) === normalizeText(keyword)
            )
          )
        )}`,
        `type:${field(metadata.paperType === spec.paperType)}`,
        `authors:${field(
          (spec.coAuthors || []).length === metadata.coAuthors.length &&
            (spec.coAuthors || []).every((author) =>
              metadata.coAuthors.some(
                (extracted) =>
                  normalizeText(extracted.name) === normalizeText(author.name) &&
                  (extracted.email || '') === author.email
              )
            )
        )}`,
      ];

      rows.push({
        file,
        expected: spec.expectedTrack,
        keywordRank: rankPosition(keywordTop, spec.expectedTrack),
        mlRank: rankPosition(mlTop, spec.expectedTrack),
        mlTop,
        keywordTop,
        metadata,
        fieldStatus,
      });
    } catch (error) {
      rows.push({
        file,
        expected: spec.expectedTrack,
        keywordRank: null,
        mlRank: null,
        mlTop: [],
        keywordTop: [],
        error: error instanceof Error ? error.message : String(error),
        fieldStatus: [],
      });
    }
  }

  const headers = ['file', 'expected track', 'keyword rank', 'ML rank', 'fields'];
  const data = rows.map((row) => [
    truncate(row.file, 34),
    truncate(row.error ? `ERROR: ${row.error}` : row.expected || '-', 40),
    row.error ? '-' : row.keywordRank ? `#${row.keywordRank}` : 'miss',
    row.error ? '-' : row.mlRank ? `#${row.mlRank}` : 'miss',
    row.error ? '-' : row.fieldStatus.join(' '),
  ]);
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...data.map((row) => row[index].length))
  );
  const render = (values: string[]) =>
    values.map((value, index) => value.padEnd(widths[index])).join(' | ');

  console.log(render(headers));
  console.log(widths.map((width) => '-'.repeat(width)).join('-+-'));
  for (const row of data) console.log(render(row));

  console.log('\nDetails');
  console.log('=======');
  for (const row of rows) {
    console.log(`\n[${row.file}]`);
    if (row.error) {
      console.log(`  ${row.error}`);
      continue;
    }
    const metadata = row.metadata as ExtractedPaperMetadata;
    console.log(`  title:    ${metadata.title || '-'}`);
    console.log(
      `  authors:  ${
        metadata.coAuthors
          .map((author) => `${author.name}${author.email ? ` <${author.email}>` : ''}`)
          .join('; ') || '-'
      }`
    );
    console.log(`  keywords: ${metadata.keywords.join(', ') || '-'}`);
    console.log(`  type:     ${metadata.paperType || '-'}`);
    console.log(
      `  keyword:  ${row.keywordTop
        .map((suggestion, index) => `#${index + 1} ${suggestion.track}`)
        .join(' > ')}`
    );
    console.log(
      `  ML:       ${row.mlTop
        .map(
          (suggestion, index) =>
            `#${index + 1} ${suggestion.track} (${suggestion.similarity}%)`
        )
        .join(' > ')}`
    );
    console.log(
      `  reason:   ${row.mlTop[0]?.reason || '-'}`
    );
  }

  const textRows = rows.filter((row) => row.expected !== '(expected failure)');
  const keywordTop1 = textRows.filter((row) => row.keywordRank === 1).length;
  const mlTop1 = textRows.filter((row) => row.mlRank === 1).length;
  const mlTop3 = textRows.filter((row) => row.mlRank !== null && row.mlRank <= 3).length;
  const keywordTop3 = textRows.filter(
    (row) => row.keywordRank !== null && row.keywordRank <= 3
  ).length;

  console.log('\nSummary');
  console.log('=======');
  console.log(`Papers with text: ${textRows.length}`);
  console.log(`Keyword top-1: ${keywordTop1}/${textRows.length}, top-3: ${keywordTop3}/${textRows.length}`);
  console.log(`ML top-1:      ${mlTop1}/${textRows.length}, top-3: ${mlTop3}/${textRows.length}`);
  console.log(
    `Extraction field misses: ${textRows
      .filter((row) => row.fieldStatus.some((status) => status.endsWith('MISS')))
      .map((row) => `${row.file} [${row.fieldStatus.filter((s) => s.endsWith('MISS')).join(', ')}]`)
      .join('; ') || 'none'}`
  );
  console.log(
    `Track misses (expected not #1): ${
      textRows
        .filter((row) => row.mlRank !== 1)
        .map((row) => `${row.file} (ML ${row.mlRank ? `#${row.mlRank}` : 'miss'}, keyword ${
          row.keywordRank ? `#${row.keywordRank}` : 'miss'
        })`)
        .join('; ') || 'none'
    }`
  );
};

await main();
