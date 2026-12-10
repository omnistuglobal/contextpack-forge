// Builds a "context pack" for a Jira issue.
// Pure orchestration: every network call is injected, so the logic is unit tested without Forge.

import { adfToText, keyTerms, quoteValue, tokenize } from './text.mjs';
import { bm25Rank, matchedTerms } from './rank.mjs';
import { expertLabel } from './graph.mjs';

export function buildJql({ projectKey, issueKey, terms, days = 365 }) {
  const textClause = terms.map((term) => `text ~ "${quoteValue(term)}"`).join(' OR ');
  return (
    `project = "${quoteValue(projectKey)}" AND key != "${quoteValue(issueKey)}" ` +
    `AND created >= -${days}d AND (${textClause}) ORDER BY updated DESC`
  );
}

export function buildCql({ terms, days = 180 }) {
  const textClause = terms.map((term) => `text ~ "${quoteValue(term)}"`).join(' OR ');
  return `type = page AND lastModified >= now("-${days}d") AND (${textClause}) ORDER BY lastmodified DESC`;
}

function issueText(issue) {
  return `${issue.summary || ''} ${issue.descriptionText || ''}`.trim();
}

function describeStatus(issue) {
  if (issue.resolved) return issue.resolution || 'Done';
  return issue.status || 'Open';
}

/**
 * @param {object} options
 * @param {string} options.issueKey
 * @param {{getIssue:Function, searchIssues:Function, searchPages:Function}} options.deps
 * @param {number} [options.now]
 */
export async function buildPack({ issueKey, deps, now = Date.now() }) {
  const issue = await deps.getIssue(issueKey);
  const descriptionText = adfToText(issue.description).slice(0, 4000);
  const boosts = [...(issue.labels || []), ...(issue.components || [])];
  const terms = keyTerms({ text: `${issue.summary} ${descriptionText}`, boosts, limit: 8 });

  const jql = buildJql({ projectKey: issue.projectKey, issueKey: issue.key, terms: terms.slice(0, 4) });
  const cql = buildCql({ terms: terms.slice(0, 4) });

  const errors = {};
  const [textHits, pageHits] = await Promise.all([
    terms.length
      ? deps.searchIssues(jql, 50).catch((error) => {
          errors.jira = error.message;
          return [];
        })
      : Promise.resolve([]),
    terms.length
      ? deps.searchPages(cql, 10).catch((error) => {
          errors.confluence = error.message;
          return [];
        })
      : Promise.resolve([]),
  ]);

  // JQL text search is the fast path. When the site's search index answers nothing
  // (fresh imports, partially indexed instances), fall back to a bounded recent-issue scan
  // so the pack still reflects real history instead of coming back empty.
  let issueHits = textHits;
  let retrieval = 'jql';
  if (textHits.length < 3 && deps.listRecentIssues) {
    const recent = await deps.listRecentIssues(issue.projectKey, 100).catch(() => []);
    const seen = new Set(textHits.map((hit) => hit.key));
    const extra = recent.filter((hit) => hit.key !== issue.key && !seen.has(hit.key));
    if (extra.length) {
      issueHits = [...textHits, ...extra];
      retrieval = textHits.length ? 'jql+scan' : 'scan';
    }
  }

  const precedentDocs = issueHits.map((hit) => ({
    hit,
    // Summary counts twice: a title match is a stronger signal than a body mention.
    tokens: [...tokenize(hit.summary || ''), ...tokenize(hit.summary || ''), ...tokenize(hit.descriptionText || '')],
  }));
  const rankedPrecedents = bm25Rank(terms, precedentDocs)
    .filter((row) => row.score > 0)
    .slice(0, 6)
    .map(({ doc, score }) => ({
      key: doc.hit.key,
      summary: doc.hit.summary,
      status: describeStatus(doc.hit),
      resolved: Boolean(doc.hit.resolved),
      assignee: doc.hit.assignee || null,
      assigneeAccountId: doc.hit.assigneeAccountId || null,
      updated: doc.hit.updated || null,
      score: Number(score.toFixed(3)),
      matched: matchedTerms(terms, `${doc.hit.summary} ${doc.hit.descriptionText || ''}`).slice(0, 4),
    }));

  const pageDocs = pageHits.map((hit) => ({ hit, tokens: tokenize(`${hit.title} ${hit.excerpt || ''}`) }));
  const rankedPages = bm25Rank(terms, pageDocs)
    .filter((row) => row.score > 0)
    .slice(0, 5)
    .map(({ doc, score }) => ({
      title: doc.hit.title,
      href: doc.hit.href || null,
      space: doc.hit.space || null,
      lastModified: doc.hit.lastModified || null,
      score: Number(score.toFixed(3)),
      matched: matchedTerms(terms, `${doc.hit.title} ${doc.hit.excerpt || ''}`).slice(0, 4),
    }));

  const people = new Map();
  for (const precedent of rankedPrecedents) {
    if (!precedent.assignee) continue;
    // Key by account id when there is one, so two people with the same display name stay apart.
    const key = precedent.assigneeAccountId || precedent.assignee;
    const entry = people.get(key) || {
      name: precedent.assignee,
      count: 0,
      accountId: precedent.assigneeAccountId || null,
    };
    entry.count += 1;
    people.set(key, entry);
  }
  const experts = [...people.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 3);

  const unresolved = rankedPrecedents.filter((p) => !p.resolved).length;
  const signals = [];
  if (errors.confluence) {
    signals.push({
      level: 'warning',
      text: 'Confluence search failed, so this pack only shows Jira context. The page search can be retried.',
    });
  }
  if (errors.jira) {
    signals.push({ level: 'warning', text: 'The similar-issue search failed. Only Confluence context is shown.' });
  }
  if (!descriptionText || descriptionText.length < 40) {
    signals.push({ level: 'warning', text: 'No real description, so the pack only has the summary to work with.' });
  }
  if (!rankedPrecedents.length) {
    signals.push({ level: 'info', text: 'No similar issues in the last 12 months. This may be genuinely new work.' });
  } else if (unresolved >= Math.ceil(rankedPrecedents.length / 2)) {
    signals.push({
      level: 'warning',
      text: `${unresolved} of ${rankedPrecedents.length} similar issues are still open. Check whether this is the same stuck problem.`,
    });
  }
  if (rankedPrecedents[0] && rankedPrecedents[0].score >= 0.9) {
    signals.push({ level: 'warning', text: `${rankedPrecedents[0].key} looks close enough to be a duplicate.` });
  }
  if (rankedPages.length) {
    signals.push({ level: 'success', text: `${rankedPages.length} Confluence pages in this space relate to this work.` });
  }
  if (experts.length) {
    signals.push({ level: 'info', text: `Similar work was handled by ${experts.map((e) => e.name).join(', ')}.` });
  }

  const topScore = rankedPrecedents[0] ? rankedPrecedents[0].score : 0;
  let confidence = 'low';
  if ((rankedPrecedents.length >= 3 && topScore >= 0.35) || (rankedPages.length >= 2 && rankedPrecedents.length >= 1)) {
    confidence = 'high';
  } else if (rankedPrecedents.length || rankedPages.length) {
    confidence = 'medium';
  }

  return {
    retrieval,
    errors,
    issue: {
      key: issue.key,
      summary: issue.summary,
      project: issue.projectName || issue.projectKey,
      status: issue.status || null,
      assignee: issue.assignee || null,
      created: issue.created || null,
      descriptionLength: descriptionText.length,
    },
    terms,
    decisions: rankedPages,
    precedents: rankedPrecedents,
    experts,
    signals,
    confidence,
    generatedAt: new Date(now).toISOString(),
  };
}

export function buildCommentMarkdown(pack) {
  const lines = [];
  lines.push(`*Context pack* for ${pack.issue.key}, generated ${pack.generatedAt.slice(0, 16).replace('T', ' ')} UTC.`);
  lines.push(
    pack.retrieval === 'jql'
      ? 'Matched with Jira text search.'
      : 'Jira text search returned little here, so similar issues were found by scanning recent project history.'
  );
  if (pack.precedents.length) {
    lines.push('', '*Similar past issues*');
    for (const p of pack.precedents) {
      lines.push(`* ${p.key} (${p.status}): ${p.summary}`);
    }
  }
  if (pack.decisions.length) {
    lines.push('', '*Related Confluence pages*');
    for (const d of pack.decisions) {
      lines.push(`* ${d.title}${d.space ? ` (${d.space})` : ''}`);
    }
  }
  if (pack.experts.length) {
    lines.push('', `*People who handled similar work:* ${pack.experts.map(expertLabel).join(', ')}`);
  }
  if (pack.signals.length) {
    lines.push('', '*Signals*');
    for (const s of pack.signals) lines.push(`* ${s.text}`);
  }
  lines.push('', `Confidence: ${pack.confidence}. Built by ContextPack from this Jira project and its Confluence pages.`);
  return lines.join('\n');
}

/** Storage-format HTML for a Confluence page holding the pack. */
export function buildConfluenceStorage(pack) {
  const escape = (value) =>
    String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const parts = [];
  parts.push(`<p>Context pack for <strong>${escape(pack.issue.key)}</strong>: ${escape(pack.issue.summary)}</p>`);
  parts.push(`<p>Generated ${escape(pack.generatedAt.slice(0, 16).replace('T', ' '))} UTC. Confidence: ${escape(pack.confidence)}.</p>`);
  if (pack.signals.length) {
    parts.push('<h2>What to check</h2><ul>');
    for (const signal of pack.signals) parts.push(`<li>${escape(signal.text)}</li>`);
    parts.push('</ul>');
  }
  if (pack.precedents.length) {
    parts.push('<h2>Similar past issues</h2><ul>');
    for (const precedent of pack.precedents) {
      parts.push(
        `<li><strong>${escape(precedent.key)}</strong> (${escape(precedent.status)}): ${escape(precedent.summary)}` +
          (precedent.matched && precedent.matched.length ? ` &mdash; matched ${escape(precedent.matched.join(', '))}` : '') +
          '</li>'
      );
    }
    parts.push('</ul>');
  }
  if (pack.decisions.length) {
    parts.push('<h2>Related Confluence pages</h2><ul>');
    for (const decision of pack.decisions) parts.push(`<li>${escape(decision.title)}</li>`);
    parts.push('</ul>');
  }
  if (pack.experts.length) {
    parts.push(`<h2>Who has done this before</h2><p>${escape(pack.experts.map(expertLabel).join(', '))}</p>`);
  }
  parts.push('<p>Built by ContextPack from this project\'s Jira history and its Confluence pages. </p>');
  return parts.join('');
}
