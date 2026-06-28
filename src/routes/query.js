import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { embedOne } from '../lib/embeddings.js';
import { chatComplete } from '../lib/groq.js';
import { checkRateLimit } from '../lib/rateLimit.js';
import { getThresholds } from '../lib/settings.js';
import { computeConfidence, detectRefusal } from '../lib/confidence.js';
import { scoreGroundedness } from '../lib/groundedness.js';
import { logAudit } from '../lib/audit.js';

export const queryRouter = Router();

const SYSTEM_PROMPT = `You are a careful assistant for a document Q&A system.
Answer the user's question using ONLY the provided context passages.
Do not use any outside knowledge. If the context does not contain enough
information to answer, reply EXACTLY with:
"I don't know based on the provided documents."
Keep answers concise and factual.`;

function buildContext(chunks) {
  return chunks
    .map((c, i) => `[Passage ${i + 1}] (document ${c.document_id}, chunk ${c.chunk_index})\n${c.content}`)
    .join('\n\n');
}

/**
 * POST /query { question, document_id? }
 * 1) rate limit  2) embed question  3) match_chunks (RLS)  4) grounded prompt
 * 5) Groq answer  6) confidence  7) log everything  8) return answer+sources.
 */
queryRouter.post('/query', requireAuth, async (req, res, next) => {
  try {
    const { question, document_id } = req.body || {};
    if (!question || typeof question !== 'string') {
      return res.status(400).json({ error: 'question (string) is required' });
    }

    // 1) Rate limit (counts today's query_logs for this user via RLS)
    const rl = await checkRateLimit(req.db);
    if (!rl.allowed) {
      return res.status(429).json({
        error: `Daily query limit reached (${rl.limit}/day).`,
        queries_remaining: 0,
      });
    }

    // 2) Embed the question (same provider/dim as stored chunks)
    const { embedding } = await embedOne(question);

    // 3) Retrieve the user's most similar chunks. RLS ensures match_chunks
    //    only ever returns THIS user's chunks. Optional document_id filter.
    const { data: matches, error: matchErr } = await req.db.rpc('match_chunks', {
      query_embedding: embedding,
      match_count: 5,
    });
    if (matchErr) return res.status(400).json({ error: matchErr.message });

    let chunks = matches ?? [];
    if (document_id) chunks = chunks.filter((c) => c.document_id === document_id);

    const sources = chunks.map((c) => ({
      document_id: c.document_id,
      chunk_index: c.chunk_index,
      content: c.content,
      score: c.score,
    }));
    const retrievalScore = chunks.length ? chunks[0].score : 0;

    // 4) + 5) Grounded prompt → Groq
    let answer;
    let usage = { promptTokens: 0, completionTokens: 0, cost: 0 };
    if (chunks.length === 0) {
      // Nothing retrieved: don't even call the LLM, just refuse.
      answer = "I don't know based on the provided documents.";
    } else {
      const out = await chatComplete([
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Context:\n${buildContext(chunks)}\n\nQuestion: ${question}` },
      ]);
      answer = out.content;
      usage = out.usage;
    }

    // 6) Confidence: groundedness self-check (skip on refusal — no claims to
    //    verify) then blend with retrieval. Self-check tokens count too.
    let groundedness = null;
    if (chunks.length > 0 && !detectRefusal(answer)) {
      const g = await scoreGroundedness(answer, buildContext(chunks));
      groundedness = g.score;
      usage = {
        promptTokens: usage.promptTokens + g.usage.promptTokens,
        completionTokens: usage.completionTokens + g.usage.completionTokens,
        cost: usage.cost + g.usage.cost,
      };
    }
    const thresholds = getThresholds();
    const conf = computeConfidence({ retrievalScore, groundedness, answer, thresholds });

    // 7) Log everything (RLS insert: user_id must equal auth.uid()).
    await req.db.from('query_logs').insert({
      user_id: req.user.id,
      question,
      answer,
      confidence: conf.confidence,
      retrieval_score: conf.retrievalScore,
      groundedness: conf.groundedness,
      low_confidence: conf.lowConfidence,
      sources,
      prompt_tokens: usage.promptTokens,
      completion_tokens: usage.completionTokens,
      cost: usage.cost,
    });

    await logAudit(req.user.id, 'query', {
      targetType: 'query', metadata: { low_confidence: conf.lowConfidence, confidence: conf.confidence },
    });

    // 8) Respond. remaining reflects THIS query having been counted.
    res.json({
      answer,
      sources,
      confidence: conf.confidence,
      low_confidence: conf.lowConfidence,
      retrieval_score: conf.retrievalScore,
      groundedness: conf.groundedness,
      queries_remaining: Math.max(0, rl.remaining - 1),
    });
  } catch (err) {
    next(err);
  }
});
