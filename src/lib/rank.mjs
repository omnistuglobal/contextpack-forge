// Ranking helpers: BM25 scoring over a small candidate set, computed locally.
// Forge functions have no vector DB, and a handful of JQL/CQL candidates is cheap to rank in-process.

import { tokenize, termFrequencies } from './text.mjs';

const K1 = 1.2;
const B = 0.75;

/**
 * Score candidate documents against a query using BM25.
 * Each doc: { tokens } (already tokenized) or { text }.
 * Field weighting: summary tokens are passed twice so a title match outranks a body mention.
 */
export function bm25Rank(queryTerms, docs) {
  if (!queryTerms.length || !docs.length) return docs.map((doc, index) => ({ doc, index, score: 0 }));

  const docTokens = docs.map((doc) => (doc.tokens ? doc.tokens : tokenize(doc.text || '')));
  const docFreq = new Map();
  for (const tokens of docTokens) {
    for (const term of new Set(tokens)) docFreq.set(term, (docFreq.get(term) || 0) + 1);
  }
  const total = docTokens.length;
  const avgLength = docTokens.reduce((sum, t) => sum + t.length, 0) / (total || 1);

  const idf = (term) => {
    const df = docFreq.get(term) || 0;
    return Math.log(1 + (total - df + 0.5) / (df + 0.5));
  };

  return docs
    .map((doc, index) => {
      const tf = termFrequencies(docTokens[index]);
      const length = docTokens[index].length;
      let score = 0;
      for (const term of new Set(queryTerms)) {
        const freq = tf.get(term) || 0;
        if (!freq) continue;
        score += idf(term) * ((freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (length / (avgLength || 1)))));
      }
      return { doc, index, score };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

/** Which query terms a document actually matched, so the UI can explain why it was suggested. */
export function matchedTerms(queryTerms, text) {
  const present = new Set(tokenize(text));
  return queryTerms.filter((term) => present.has(term));
}
