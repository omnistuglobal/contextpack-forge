import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, adfToText, keyTerms, quoteValue } from '../src/lib/text.mjs';

test('tokenize drops stopwords, short noise and numbers', () => {
  const tokens = tokenize('The checkout service throws a 502 on payment retry');
  assert.deepEqual(tokens, ['checkout', 'service', 'throws', 'payment', 'retry']);
});

test('tokenize tolerates empty input', () => {
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
});

test('adfToText walks nested document nodes', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Payments API' }, { type: 'text', text: 'timeout' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'on retry' }] },
    ],
  };
  assert.equal(adfToText(doc), 'Payments API timeout on retry');
});

test('keyTerms ranks frequent terms and boosts labels', () => {
  const terms = keyTerms({
    text: 'checkout payment payment retry latency',
    boosts: ['latency'],
    limit: 3,
  });
  // A label match outranks a plain body mention, so 'latency' leads.
  assert.equal(terms[0], 'latency');
  assert.ok(terms.includes('payment'), 'the most frequent body term still makes the list');
});

test('quoteValue escapes quotes and backslashes for JQL/CQL', () => {
  assert.equal(quoteValue('a"b\\c'), 'a\\"b\\\\c');
});
