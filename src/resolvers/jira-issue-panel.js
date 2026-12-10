import Resolver from '@forge/resolver';
import { buildPack, buildCommentMarkdown, buildConfluenceStorage } from '../lib/pack.mjs';
import { getIssue, searchIssues, searchPages, listRecentIssues, addComment, createConfluencePage, spaceExists } from '../lib/atlassian.mjs';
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
  const { value, cached: fromCache } = await cached(cacheKey, () =>
    buildPack({ issueKey, deps: { getIssue, searchIssues, searchPages, listRecentIssues } })
  );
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
  if (!(await spaceExists(requestedSpace))) {
    throw new Error(`No Confluence space with the key ${requestedSpace}. Check the space key and try again.`);
  }
  const title = `Context pack - ${pack.issue.key} - ${new Date().toISOString().slice(0, 10)}`;
  const page = await createConfluencePage({
    spaceKey: requestedSpace,
    title,
    storageHtml: buildConfluenceStorage(pack),
  });
  return { ok: true, title: page.title, href: page.href, id: page.id };
});

export const handler = resolver.getDefinitions();
