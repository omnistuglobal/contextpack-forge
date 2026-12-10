import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPack, buildJql, buildCql, buildCommentMarkdown } from '../src/lib/pack.mjs';

const issue = {
  key: 'PAY-101',
  summary: 'Checkout returns 502 when payment retry fires',
  description: {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The retry worker hits the payment gateway twice.' }] }],
  },
  status: 'In Progress',
  projectKey: 'PAY',
  projectName: 'Payments',
  labels: ['checkout'],
  components: ['gateway'],
  created: '2026-11-01T00:00:00.000Z',
  assignee: 'Asha',
};

const similar = [
  {
    key: 'PAY-77',
    summary: 'Payment retry double charges the customer',
    descriptionText: 'retry worker payment gateway',
    status: 'Done',
    resolved: true,
    resolution: 'Fixed',
    assignee: 'Ravi',
    updated: '2026-10-01T00:00:00.000Z',
  },
  {
    key: 'PAY-90',
    summary: 'Checkout 502 on payment gateway timeout',
    descriptionText: 'gateway timeout during checkout',
    status: 'Open',
    resolved: false,
    assignee: 'Ravi',
    updated: '2026-11-20T00:00:00.000Z',
  },
  {
    key: 'PAY-12',
    summary: 'Unrelated invoice PDF rendering',
    descriptionText: 'pdf template',
    status: 'Done',
    resolved: true,
    assignee: 'Meera',
    updated: '2026-09-01T00:00:00.000Z',
  },
];

const pages = [
  { title: 'Payment retry design decision', href: '/wiki/x', space: 'Payments', excerpt: 'retry worker gateway', lastModified: '2026-10-02' },
  { title: 'Holiday party plan', href: '/wiki/y', space: 'Payments', excerpt: 'food', lastModified: '2026-10-03' },
];

test('buildJql scopes to the project and excludes the current issue', () => {
  const jql = buildJql({ projectKey: 'PAY', issueKey: 'PAY-101', terms: ['checkout', 'payment'] });
  assert.match(jql, /project = "PAY"/);
  assert.match(jql, /key != "PAY-101"/);
  assert.match(jql, /text ~ "checkout" OR text ~ "payment"/);
  assert.match(jql, /ORDER BY updated DESC/);
});

test('buildCql restricts to pages and recent edits', () => {
  const cql = buildCql({ terms: ['checkout'] });
  assert.match(cql, /type = page/);
  assert.match(cql, /lastModified >= now\("-180d"\)/);
});

test('buildPack ranks similar issues, keeps the right experts and skips noise', async () => {
  const pack = await buildPack({
    issueKey: 'PAY-101',
    deps: {
      getIssue: async () => issue,
      searchIssues: async () => similar,
      searchPages: async () => pages,
    },
    now: Date.parse('2026-12-10T02:00:00.000Z'),
  });

  assert.equal(pack.issue.key, 'PAY-101');
  assert.equal(pack.precedents.length, 2, 'the unrelated invoice issue scores zero and is dropped');
  // PAY-90 matches checkout + payment + gateway; PAY-77 matches payment + retry.
  assert.equal(pack.precedents[0].key, 'PAY-90');
  assert.deepEqual(pack.precedents.map((p) => p.key).sort(), ['PAY-77', 'PAY-90']);
  assert.equal(pack.decisions.length, 1);
  assert.equal(pack.decisions[0].title, 'Payment retry design decision');
  assert.deepEqual(pack.experts.map((e) => e.name), ['Ravi']);
  // Two precedents plus one page is a medium pack by the confidence rule.
  assert.equal(pack.confidence, 'medium');
  assert.equal(pack.generatedAt, '2026-12-10T02:00:00.000Z');
});

test('buildPack flags a thin description and an unresolved cluster', async () => {
  const pack = await buildPack({
    issueKey: 'PAY-101',
    deps: {
      getIssue: async () => ({ ...issue, description: null }),
      searchIssues: async () => [similar[1]],
      searchPages: async () => [],
    },
  });
  const texts = pack.signals.map((s) => s.text).join(' | ');
  assert.match(texts, /No real description/);
  assert.match(texts, /still open/);
  assert.equal(pack.confidence, 'medium');
});

test('buildPack falls back to a recent-issue scan when JQL text search returns nothing', async () => {
  const pack = await buildPack({
    issueKey: 'PAY-101',
    deps: {
      getIssue: async () => issue,
      searchIssues: async () => [],
      searchPages: async () => [],
      listRecentIssues: async () => similar,
    },
  });
  assert.equal(pack.retrieval, 'scan');
  assert.equal(pack.precedents.length, 2);
  assert.equal(pack.precedents[0].key, 'PAY-90');
});

test('buildPack uses JQL results when the index answers', async () => {
  const pack = await buildPack({
    issueKey: 'PAY-101',
    deps: {
      getIssue: async () => issue,
      searchIssues: async () => similar,
      searchPages: async () => pages,
      listRecentIssues: async () => {
        throw new Error('should not be called');
      },
    },
  });
  assert.equal(pack.retrieval, 'jql');
  assert.equal(pack.precedents.length, 2);
});

test('buildPack survives a Confluence or Jira failure', async () => {
  const pack = await buildPack({
    issueKey: 'PAY-101',
    deps: {
      getIssue: async () => issue,
      searchIssues: async () => {
        throw new Error('Jira said no');
      },
      searchPages: async () => {
        throw new Error('Confluence said no');
      },
    },
  });
  assert.equal(pack.precedents.length, 0);
  assert.equal(pack.decisions.length, 0);
  assert.equal(pack.confidence, 'low');
});

test('buildCommentMarkdown mentions the issue, precedents and confidence', () => {
  const markdown = buildCommentMarkdown({
    issue: { key: 'PAY-101', project: 'Payments' },
    precedents: [{ key: 'PAY-77', status: 'Fixed', summary: 'double charges' }],
    decisions: [{ title: 'Retry decision', space: 'Payments' }],
    experts: [{ name: 'Ravi', count: 2 }],
    signals: [{ level: 'info', text: 'look here' }],
    confidence: 'high',
    generatedAt: '2026-12-10T02:00:00.000Z',
  });
  assert.match(markdown, /PAY-101/);
  assert.match(markdown, /PAY-77/);
  assert.match(markdown, /Retry decision/);
  assert.match(markdown, /Ravi/);
  assert.match(markdown, /Confidence: high/);
});
