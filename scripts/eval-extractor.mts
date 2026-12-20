/**
 * Part A measurement harness for E2-US1.
 *
 * Runs the real src/services/pdfExtractor.ts under Node with the legacy
 * pdfjs-dist build. The extractor itself is bundled verbatim; the esbuild
 * plugin only rewrites the Vite-only `?url` worker import and points
 * `pdfjs-dist` at the legacy build.
 *
 * Usage: npx tsx scripts/eval-extractor.mts
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Buffer } from 'node:buffer';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { SEED_CONFERENCES } from '../src/data/seed.ts';
import type {
  ExtractedPaperMetadata,
  extractPaperMetadata as ExtractPaperMetadata,
} from '../src/services/pdfExtractor.ts';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const papersDir = join(projectRoot, 'test-papers');
const require = createRequire(import.meta.url);

type ExtractorModule = {
  extractPaperMetadata: typeof ExtractPaperMetadata;
};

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
          // The app imports the worker with Vite's `?url` suffix. Node cannot
          // resolve that; hand the real worker file URL to the bundle instead.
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

const conference =
  SEED_CONFERENCES.find((candidate) => candidate.acronym === 'AICMS 2026') ?? SEED_CONFERENCES[0];

const tracks = conference?.cfp?.tracks?.length
  ? conference.cfp.tracks
  : [
      'Artificial Intelligence & Machine Learning',
      'Computer Vision & Multimedia',
      'Distributed & Cloud Systems',
      'Software Engineering & Security',
    ];

const paperTypes = conference?.cfp?.rules?.paperTypes?.length
  ? conference.cfp.rules.paperTypes
  : ['Full Paper', 'Short Paper', 'Poster'];

const truncate = (value: string, max: number): string => {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
};

const formatAuthors = (metadata: ExtractedPaperMetadata): string => {
  if (metadata.coAuthors.length === 0) return '-';
  return metadata.coAuthors
    .map((author) => (author.email ? `${author.name} <${author.email}>` : author.name))
    .join('; ');
};

const formatTracks = (metadata: ExtractedPaperMetadata): string => {
  if (metadata.suggestedTracks.length === 0) return '-';
  return metadata.suggestedTracks.map((suggestion) => suggestion.track).join(' > ');
};

interface ResultRow {
  file: string;
  metadata?: ExtractedPaperMetadata;
  error?: string;
}

const printTable = (rows: ResultRow[]) => {
  const headers = [
    'file',
    'title',
    'abstract[:80]',
    'keywords',
    'authors/emails',
    'paper type',
    'top tracks',
  ];
  const maxWidths = [28, 48, 80, 42, 68, 14, 64];

  const cells = rows.map((row) => {
    if (row.error) {
      return [
        truncate(row.file, maxWidths[0]),
        truncate(`FAILED: ${row.error}`, maxWidths[1]),
        '-',
        '-',
        '-',
        '-',
        '-',
      ];
    }

    const metadata = row.metadata as ExtractedPaperMetadata;
    return [
      truncate(row.file, maxWidths[0]),
      truncate(metadata.title || '-', maxWidths[1]),
      truncate(metadata.abstract || '-', maxWidths[2]),
      truncate(metadata.keywords.join(', ') || '-', maxWidths[3]),
      truncate(formatAuthors(metadata), maxWidths[4]),
      truncate(metadata.paperType || '-', maxWidths[5]),
      truncate(formatTracks(metadata), maxWidths[6]),
    ];
  });

  const widths = headers.map((header, index) =>
    Math.min(
      maxWidths[index],
      Math.max(header.length, ...cells.map((row) => row[index].length))
    )
  );

  const renderRow = (values: string[]) =>
    values.map((value, index) => value.padEnd(widths[index])).join(' | ');

  console.log(renderRow(headers));
  console.log(widths.map((width) => '-'.repeat(width)).join('-+-'));
  for (const row of cells) console.log(renderRow(row));
};

const printDetails = (rows: ResultRow[]) => {
  console.log('\nDetails');
  console.log('=======');

  rows.forEach((row, index) => {
    console.log(`\n[${index + 1}] ${row.file}`);
    if (row.error) {
      console.log(`    FAILED: ${row.error}`);
      return;
    }

    const metadata = row.metadata as ExtractedPaperMetadata;
    console.log(`    pages: ${metadata.pageCount}, textLength: ${metadata.textLength}`);
    console.log(`    title: ${metadata.title || '-'}`);
    console.log(`    abstract: ${metadata.abstract || '-'}`);
    console.log(`    keywords: ${metadata.keywords.join(', ') || '-'}`);
    console.log(`    paper type: ${metadata.paperType || '-'}`);
    if (metadata.coAuthors.length === 0) {
      console.log('    authors: -');
    } else {
      console.log('    authors:');
      for (const author of metadata.coAuthors) {
        const details = [author.email, author.affiliation].filter(Boolean).join(' | ');
        console.log(`      - ${author.name}${details ? ` (${details})` : ''}`);
      }
    }
    if (metadata.suggestedTracks.length === 0) {
      console.log('    tracks: -');
    } else {
      console.log('    tracks:');
      for (const suggestion of metadata.suggestedTracks) {
        console.log(`      - ${suggestion.track} - ${suggestion.reason}`);
      }
    }
  });
};

const main = async () => {
  if (!existsSync(papersDir)) {
    console.error(`No test-papers directory found at ${papersDir}`);
    console.error('Add 6-10 real PDFs to test-papers/ and rerun.');
    process.exitCode = 1;
    return;
  }

  const entries = await readdir(papersDir, { withFileTypes: true });
  const pdfNames = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.pdf'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (pdfNames.length === 0) {
    console.error(`No PDFs found in ${papersDir}`);
    console.error('Add 6-10 real PDFs to test-papers/ and rerun.');
    process.exitCode = 1;
    return;
  }

  console.log(`PDF extractor baseline - ${pdfNames.length} file(s)`);
  console.log(`Conference: ${conference?.acronym || 'AICMS 2026'} (${conference?.name || 'seed'})`);
  console.log(`Tracks (${tracks.length}): ${tracks.join(' | ')}`);
  console.log(`Paper types (${paperTypes.length}): ${paperTypes.join(' | ')}\n`);

  const { extractPaperMetadata } = await loadExtractor();
  const rows: ResultRow[] = [];

  for (const name of pdfNames) {
    const sourcePath = join(papersDir, name);
    try {
      const bytes = await readFile(sourcePath);
      const file = new File([bytes], name, { type: 'application/pdf' });
      const metadata = await extractPaperMetadata(file, tracks, paperTypes);
      rows.push({ file: name, metadata });
    } catch (error) {
      rows.push({
        file: name,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  printTable(rows);
  printDetails(rows);
};

await main();
