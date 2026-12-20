/**
 * Downloads the on-device track-suggestion model and the ONNX Runtime WASM
 * files into public/models/ so the app can run without any network access.
 *
 * Usage:
 *   node scripts/download-model.mjs          # skip files that already exist
 *   node scripts/download-model.mjs --force  # re-download everything
 */
import { access, copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const MODEL_BASE_URL = `https://huggingface.co/${MODEL_ID}/resolve/main/`;
const MODEL_FILES = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'vocab.txt',
  'onnx/model_quantized.onnx',
];

// Keep these in sync with trackEmbedder.ts. The asyncify build is the default
// WASM build used by Transformers.js in current browsers.
const ORT_FILES = [
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
];

const force = process.argv.includes('--force');
const modelDir = join(projectRoot, 'public', 'models', ...MODEL_ID.split('/'));
const ortDir = join(projectRoot, 'public', 'models', 'ort');

const exists = async (path) => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

const formatBytes = (bytes) => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
};

const download = async (url, destination) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading ${url}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0) {
    throw new Error(`Empty response while downloading ${url}`);
  }
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, buffer);
  return buffer.length;
};

const copyOrtFile = async (name) => {
  // onnxruntime-web exposes its WASM assets as package subpaths.
  const source = require.resolve(`onnxruntime-web/${name}`);
  const destination = join(ortDir, name);
  await copyFile(source, destination);
  return (await stat(destination)).size;
};

const main = async () => {
  console.log(`Model: ${MODEL_ID}`);
  console.log(`Target: ${modelDir}\n`);

  let downloaded = 0;
  for (const file of MODEL_FILES) {
    const destination = join(modelDir, ...file.split('/'));
    if (!force && (await exists(destination))) {
      const size = (await stat(destination)).size;
      console.log(`  = ${file} (${formatBytes(size)})`);
      continue;
    }
    process.stdout.write(`  + ${file} ... `);
    const size = await download(`${MODEL_BASE_URL}${file}`, destination);
    downloaded += size;
    console.log(formatBytes(size));
  }

  console.log(`\nONNX Runtime WASM (${ORT_FILES.length} files)`);
  console.log(`Target: ${ortDir}`);
  for (const file of ORT_FILES) {
    const destination = join(ortDir, file);
    if (!force && (await exists(destination))) {
      const size = (await stat(destination)).size;
      console.log(`  = ${file} (${formatBytes(size)})`);
      continue;
    }
    await mkdir(ortDir, { recursive: true });
    process.stdout.write(`  + ${file} ... `);
    const size = await copyOrtFile(file);
    downloaded += size;
    console.log(formatBytes(size));
  }

  console.log(
    downloaded > 0
      ? `\nDone. Downloaded ${formatBytes(downloaded)}.`
      : '\nDone. All model files were already present.'
  );
};

main().catch((error) => {
  console.error(`\nModel download failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
