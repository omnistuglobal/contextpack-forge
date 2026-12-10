import Resolver from '@forge/resolver';
import { buildPack, buildCommentMarkdown, buildConfluenceStorage } from '../lib/pack.mjs';
import {
  getIssue,
  searchIssues,
  searchPages,
  listRecentIssues,
  addComment,
  createConfluencePage,
  requestGraph,
} from '../lib/atlassian.mjs';
import { enrichExperts } from '../lib/graph.mjs';
import { cached, invalidate } from '../lib/cache.mjs';

const resolver = new Resolver();

function issueKeyFrom(req) {
  const fromPayload = req.payload && req.payload.issueKey;
  const fromContext = req.context && req.context.extension && req.context.extension.issue && req.context.extension.issue.key;
  const issueKey = fromPayload || fromContext;
  if (!issueKey) throw new Error('ContextPack could not work out which issue to look at.');
  return issueKey;
}

async function loadPack(issueKey, { force = false } = {}) {
  const cacheKey = `pack:${issueKey}`;
  if (force) await invalidate(cacheKey);
  const { value, cached: fromCache } = await cached(cacheKey, async () => {
    const pack = await buildPack({ issueKey, deps: { getIssue, searchIssues, searchPages, listRecentIssues } });
    // Team and goal context for the people the pack named, cached per person so repeat loads are free.
    return enrichExperts(pack, {
      requestGraph: async (query, variables) => {
        const accountId = String((variables && variables.userId) || '').split('/').pop();
        const { value: data } = await cached(`graph:${accountId}`, () => requestGraph(query, variables));
        return data;
      },
    });
  });
  return { ...value, fromCache };
}

resolver.define('getPack', async (req) => {
  const issueKey = issueKeyFrom(req);
  const force = Boolean(req.payload && req.payload.force);
  try {
    return await loadPack(issueKey, { force });
  } catch (error) {
    console.error('getPack failed', error);
    return { error: error.message, issue: { key: issueKey } };
  }
});

resolver.define('postComment', async (req) => {
  const issueKey = issueKeyFrom(req);
  const pack = await loadPack(issueKey);
  const paragraphs = buildCommentMarkdown(pack)
    .split('\n')
    .map((line) => line.replace(/^\* /, '- ').trim())
    .filter(Boolean);
  const result = await addComment(issueKey, paragraphs);
  return { ok: true, commentId: result.id };
});

resolver.define('saveToConfluence', async (req) => {
  const issueKey = issueKeyFrom(req);
  const requestedSpace = ((req.payload && req.payload.spaceKey) || '').trim().toUpperCase();
  if (!requestedSpace) throw new Error('Enter the Confluence space key to save into, for example MSD.');
  const pack = await loadPack(issueKey);
  // No space pre-check: reading a space needs its own Confluence scope, and the create call
  // already answers with a clear error when the space key is wrong. One fewer thing to grant.
  const title = `Context pack - ${pack.issue.key} - ${new Date().toISOString().slice(0, 10)}`;
  const page = await createConfluencePage({
    spaceKey: requestedSpace,
    title,
    storageHtml: buildConfluenceStorage(pack),
  });
  return { ok: true, title: page.title, href: page.href, id: page.id };
});

export const handler = resolver.getDefinitions();
