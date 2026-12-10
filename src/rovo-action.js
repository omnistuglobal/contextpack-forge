// Rovo agent action: lets a Rovo agent ask "what context does this issue have?"
// and get a short, factual brief back.

import { buildPack, buildCommentMarkdown } from './lib/pack.mjs';
import { getIssue, searchIssues, searchPages, listRecentIssues } from './lib/atlassian.mjs';

export async function handler(payload) {
  const raw = payload || {};
  const issueKey = String(raw.issueKey || (raw.input && raw.input.issueKey) || '').trim().toUpperCase();
  if (!issueKey) {
    return { error: 'issueKey is required, for example PROJ-123.' };
  }
  try {
    const pack = await buildPack({ issueKey, deps: { getIssue, searchIssues, searchPages, listRecentIssues } });
    return {
      issueKey: pack.issue.key,
      confidence: pack.confidence,
      similarIssues: pack.precedents.map((p) => ({ key: p.key, status: p.status, summary: p.summary })),
      relatedPages: pack.decisions.map((d) => ({ title: d.title, space: d.space })),
      experts: pack.experts.map((e) => e.name),
      signals: pack.signals.map((s) => s.text),
      brief: buildCommentMarkdown(pack),
    };
  } catch (error) {
    console.error('rovo action failed', error);
    return { error: error.message };
  }
}
