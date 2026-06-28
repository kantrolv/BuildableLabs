/**
 * Split text into overlapping chunks for embedding.
 *
 * We target ~800 tokens/chunk with ~100 tokens overlap (spec). Rather than
 * pull in a tokenizer, we approximate: ~1 token ≈ 0.75 words, so 800 tokens
 * ≈ 600 words and 100 tokens ≈ 75 words. A sliding word window keeps chunks
 * on word boundaries and the overlap preserves context across cuts (so an
 * answer that straddles a boundary still has a coherent source chunk).
 */
const WORDS_PER_CHUNK = 600;
const OVERLAP_WORDS = 75;

export function chunkText(text, { wordsPerChunk = WORDS_PER_CHUNK, overlap = OVERLAP_WORDS } = {}) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];

  const step = wordsPerChunk - overlap; // advance window by this many words
  const chunks = [];
  for (let start = 0; start < words.length; start += step) {
    const slice = words.slice(start, start + wordsPerChunk);
    if (slice.length === 0) break;
    chunks.push(slice.join(' '));
    if (start + wordsPerChunk >= words.length) break; // last chunk reached
  }
  return chunks;
}
