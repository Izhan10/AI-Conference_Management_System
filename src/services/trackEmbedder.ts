import {
  ExtractedTrackSuggestion,
  suggestTracksByKeywords,
} from './pdfExtractor';

/*
 * On-device semantic track suggestions.
 *
 * The MiniLM model and ONNX Runtime WASM binaries live in public/models/ and
 * are loaded from the local dev server, so no network access or API key is
 * required. The Transformers.js library itself is imported lazily so the rest
 * of the app never pays for it.
 */

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const MODEL_PATH = '/models/';
const ORT_WASM_MJS = '/models/ort/ort-wasm-simd-threaded.asyncify.mjs';
const ORT_WASM_BINARY = '/models/ort/ort-wasm-simd-threaded.asyncify.wasm';
const MAX_SUGGESTIONS = 3;
const MAX_ABSTRACT_CHARS = 1200;
const MAX_KEYWORDS = 12;

export interface PaperTrackInput {
  title: string;
  abstract: string;
  keywords: string[];
}

export interface TrackSuggestionOptions {
  trackTopics?: Record<string, string[]>;
  maxSuggestions?: number;
}

export interface TrackSuggestionResult {
  suggestions: ExtractedTrackSuggestion[];
  usedFallback: boolean;
}

interface EmbeddingTensor {
  data: Float32Array;
  dims: number[];
}

type EmbeddingExtractor = (
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean }
) => Promise<EmbeddingTensor>;

interface CachedTrackVectors {
  key: string;
  vectors: Float32Array[];
}

let extractorPromise: Promise<EmbeddingExtractor> | null = null;
let modelUnavailable = false;
let cachedTracks: CachedTrackVectors | null = null;

const normalizeText = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const buildTrackText = (track: string, topics?: string[]): string => {
  const cleanTopics = (topics || [])
    .map((topic) => topic.trim())
    .filter(Boolean);
  return cleanTopics.length > 0 ? `${track}. Topics: ${cleanTopics.join(', ')}` : track;
};

const buildPaperText = ({ title, abstract, keywords }: PaperTrackInput): string => {
  const keywordText = keywords.length > 0 ? `Keywords: ${keywords.join(', ')}` : '';
  // Keywords are placed before the abstract so MiniLM's 256-token limit never
  // truncates them away. The abstract excerpt keeps the input short and useful.
  return [title.trim(), keywordText, abstract.trim().slice(0, MAX_ABSTRACT_CHARS)]
    .filter(Boolean)
    .join('\n');
};

const dot = (a: Float32Array, b: Float32Array): number => {
  const length = Math.min(a.length, b.length);
  let total = 0;
  for (let i = 0; i < length; i++) total += a[i] * b[i];
  return total;
};

const cosineSimilarity = (a: Float32Array, b: Float32Array): number => {
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) normA += a[i] * a[i];
  for (let i = 0; i < b.length; i++) normB += b[i] * b[i];
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator > 0 ? dot(a, b) / denominator : 0;
};

const configureTransformersEnvironment = (env: {
  allowRemoteModels: boolean;
  allowLocalModels: boolean;
  localModelPath: string;
  backends: { onnx: Record<string, unknown> };
}): void => {
  env.allowRemoteModels = false;
  env.allowLocalModels = true; // defaults to false in browsers
  env.localModelPath = MODEL_PATH;

  // Mutate the existing wasm object instead of replacing it: Transformers.js
  // exposes a shallow copy of the ONNX environment, and ONNX Runtime keeps a
  // reference to the original nested `wasm` object.
  const onnx = env.backends.onnx as {
    wasm?: { wasmPaths?: { mjs: string; wasm: string } };
  };
  if (!onnx.wasm) {
    throw new Error('The ONNX Runtime WASM backend is not available.');
  }
  onnx.wasm.wasmPaths = {
    mjs: ORT_WASM_MJS,
    wasm: ORT_WASM_BINARY,
  };
};

const loadExtractor = async (): Promise<EmbeddingExtractor> => {
  if (modelUnavailable) {
    throw new Error('The on-device embedding model is unavailable.');
  }
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { env, pipeline } = await import('@huggingface/transformers');
      configureTransformersEnvironment(env as never);
      const instance = await pipeline('feature-extraction', MODEL_ID, { dtype: 'q8' });
      return instance as unknown as EmbeddingExtractor;
    })().catch((error) => {
      modelUnavailable = true;
      extractorPromise = null;
      throw error;
    });
  }
  return extractorPromise;
};

/** Start loading the model (used when the submit page opens). Never throws. */
export const preloadTrackEmbedder = async (): Promise<void> => {
  try {
    await loadExtractor();
  } catch (error) {
    console.warn('[trackEmbedder] Model preload failed; keyword matching will be used.', error);
  }
};

const getKeywordCandidates = (keywords: string[]): string[] => {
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

const getTrackVectors = async (
  extractor: EmbeddingExtractor,
  tracks: string[],
  trackTexts: string[],
  topics: Record<string, string[]>
): Promise<Float32Array[]> => {
  const key = tracks
    .map((track) => `${track}\u0001${(topics[track] || []).join('\u0002')}`)
    .join('\u0003');
  if (cachedTracks && cachedTracks.key === key) return cachedTracks.vectors;

  const output = await extractor(trackTexts, { pooling: 'mean', normalize: true });
  const dimension = output.dims[output.dims.length - 1];
  if (!dimension) throw new Error('The embedding model returned an empty tensor.');
  const vectors: Float32Array[] = [];
  for (let i = 0; i < trackTexts.length; i++) {
    vectors.push(output.data.subarray(i * dimension, (i + 1) * dimension));
  }
  cachedTracks = { key, vectors };
  return vectors;
};

const keywordMatchScore = (keyword: string, trackText: string): number => {
  const cleanKeyword = normalizeText(keyword);
  const cleanTrack = normalizeText(trackText);
  if (!cleanKeyword || !cleanTrack) return 0;
  return cleanTrack.includes(cleanKeyword) ? 1 : 0;
};

const buildReason = (
  track: string,
  trackText: string,
  similarity: number,
  keywordScores: { keyword: string; score: number }[],
  topics: string[]
): string => {
  const ranked = [...keywordScores].sort((a, b) => b.score - a.score);
  const closest = ranked.slice(0, MAX_SUGGESTIONS).map((entry) => entry.keyword);
  const topicsText =
    closest.length > 0
      ? closest.join(', ')
      : topics.length > 0
        ? topics.slice(0, MAX_SUGGESTIONS).join(', ')
        : track;
  const percent = Math.round(Math.max(0, Math.min(1, similarity)) * 100);
  return `Closest topics: ${topicsText} - ${percent}% similarity`;
};

/**
 * Suggest CFP tracks from the paper's title, abstract and keywords.
 *
 * Only the supplied `tracks` are considered. If the model cannot be loaded or
 * inference fails, the existing keyword heuristic is returned instead.
 */
export const suggestTracks = async (
  input: PaperTrackInput,
  tracks: string[],
  options: TrackSuggestionOptions = {}
): Promise<TrackSuggestionResult> => {
  const availableTracks: string[] = [];
  const seenTracks = new Set<string>();
  for (const raw of tracks) {
    const track = (raw || '').trim();
    if (!track || seenTracks.has(track)) continue;
    seenTracks.add(track);
    availableTracks.push(track);
  }
  if (availableTracks.length === 0) {
    return { suggestions: [], usedFallback: false };
  }

  const keywords = getKeywordCandidates(input.keywords);
  const paperText = buildPaperText({ ...input, keywords });
  if (!paperText.trim()) {
    return { suggestions: [], usedFallback: false };
  }

  try {
    const extractor = await loadExtractor();
    const topics = options.trackTopics || {};
    const trackTexts = availableTracks.map((track) =>
      buildTrackText(track, topics[track])
    );

    const trackVectors = await getTrackVectors(
      extractor,
      availableTracks,
      trackTexts,
      topics
    );

    const texts = [paperText, ...keywords];
    const output = await extractor(texts, { pooling: 'mean', normalize: true });
    const dimension = output.dims[output.dims.length - 1];
    if (!dimension) throw new Error('The embedding model returned an empty tensor.');

    const paperVector = output.data.subarray(0, dimension);
    const keywordVectors = keywords.map((_, index) =>
      output.data.subarray((index + 1) * dimension, (index + 2) * dimension)
    );

    const scored = availableTracks.map((track, index) => {
      const trackText = trackTexts[index];
      const trackVector = trackVectors[index];
      const similarity = cosineSimilarity(paperVector, trackVector);
      const keywordScores = keywords.map((keyword, keywordIndex) => ({
        keyword,
        score:
          Math.max(0, cosineSimilarity(keywordVectors[keywordIndex], trackVector)) +
          keywordMatchScore(keyword, trackText),
      }));
      return { track, trackText, similarity, keywordScores, topics: topics[track] || [] };
    });

    scored.sort((a, b) => b.similarity - a.similarity);
    const limit = Math.min(
      options.maxSuggestions ?? MAX_SUGGESTIONS,
      availableTracks.length
    );

    return {
      suggestions: scored.slice(0, limit).map((entry) => ({
        track: entry.track,
        similarity: Math.round(Math.max(0, Math.min(1, entry.similarity)) * 100),
        reason: buildReason(
          entry.track,
          entry.trackText,
          entry.similarity,
          entry.keywordScores,
          entry.topics
        ),
      })),
      usedFallback: false,
    };
  } catch (error) {
    console.warn(
      '[trackEmbedder] Falling back to keyword scoring for track suggestions.',
      error
    );
    return {
      suggestions: suggestTracksByKeywords(
        input.title,
        input.abstract,
        keywords,
        availableTracks,
        { sourceLabel: 'your paper details' }
      ),
      usedFallback: true,
    };
  }
};
