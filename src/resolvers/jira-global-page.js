import Resolver from '@forge/resolver';
import { buildPack, buildCommentMarkdown } from '../lib/pack.mjs';
import { getIssue, searchIssues, searchPages, listRecentIssues } from '../lib/atlassian.mjs';
import { keyTerms } from '../lib/text.mjs';

const resolver = new Resolver();

const deps = { getIssue, searchIssues, searchPages, listRecentIssues };

resolver.define('getPackByKey', async (req) => {
  const issueKey = ((req.payload && req.payload.issueKey) || '').trim().toUpperCase();
  if (!issueKey) throw new Error('Enter an issue key, for example PROJ-123.');
  try {
    const pack = await buildPack({ issueKey, deps });
    return { pack, markdown: buildCommentMarkdown(pack) };
  } catch (error) {
    console.error('getPackByKey failed', error);
    return { error: error.message };
  }
});

/**
 * Project-level view: how much context exists for the work, and where it is missing.
 * Reads the 50 most recently updated issues so it stays cheap and always current.
 */
resolver.define('scanProject', async (req) => {
  const projectKey = ((req.payload && req.payload.projectKey) || '').trim().toUpperCase();
  if (!projectKey) throw new Error('Enter a project key, for example PROJ.');
  try {
    const issues = await searchIssues(`project = "${projectKey}" ORDER BY updated DESC`, 50);
    const missingDescription = issues.filter((issue) => issue.descriptionText.length < 40);
    const unassigned = issues.filter((issue) => !issue.assignee);
    const open = issues.filter((issue) => !issue.resolved);
    const terms = keyTerms({ text: issues.map((issue) => issue.summary).join(' '), limit: 8 });
    return {
      projectKey,
      scanned: issues.length,
      open: open.length,
      missingDescription: missingDescription.length,
      unassigned: unassigned.length,
      topTerms: terms,
      gaps: missingDescription.slice(0, 8).map((issue) => ({ key: issue.key, summary: issue.summary, status: issue.status })),
    };
  } catch (error) {
    console.error('scanProject failed', error);
    return { error: error.message };
  }
});

export const handler = resolver.getDefinitions();
