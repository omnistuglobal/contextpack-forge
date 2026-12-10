import test from 'node:test';
import assert from 'node:assert/strict';
import { bm25Rank, matchedTerms } from '../src/lib/rank.mjs';
import { tokenize } from '../src/lib/text.mjs';

test('bm25Rank puts the closer document first', () => {
  const docs = [
    { tokens: tokenize('payment gateway outage') },
    { tokens: tokenize('checkout payment retry') },
  ];
  const ranked = bm25Rank(['checkout', 'payment'], docs);
  assert.equal(ranked[0].doc.tokens.join(' '), 'checkout payment retry');
  assert.ok(ranked[0].score > ranked[1].score);
});

test('bm25Rank returns zero scores when nothing matches', () => {
  const ranked = bm25Rank(['kubernetes'], [{ tokens: tokenize('payment retry') }]);
  assert.equal(ranked[0].score, 0);
});

test('bm25Rank handles an empty query without throwing', () => {
  const ranked = bm25Rank([], [{ tokens: tokenize('anything') }]);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].score, 0);
});

test('matchedTerms explains which terms matched', () => {
  assert.deepEqual(matchedTerms(['checkout', 'payment', 'redis'], 'checkout flow payment'), ['checkout', 'payment']);
});
