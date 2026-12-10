// Thin adapters over the Atlassian REST APIs used by ContextPack.
// Everything runs as the signed-in user (asUser) so the app never sees data the user cannot see.

import { asUser, route } from '@forge/api';
import { adfToText } from './text.mjs';

const ISSUE_FIELDS = [
  'summary',
  'description',
  'status',
  'labels',
  'components',
  'project',
  'assignee',
  'reporter',
  'created',
  'updated',
  'resolution',
  'resolutiondate',
];

/** Confluence returns web UI links without the /wiki prefix; the app runs on the Jira host, so add it. */
function confluenceHref(webui) {
  if (!webui) return null;
  return webui.startsWith('/wiki') ? webui : `/wiki${webui}`;
}

async function readJson(response, what) {
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${what} failed with ${response.status}: ${body.slice(0, 300)}`);
  }
  return response.json();
}

function mapIssue(issue) {
  const fields = issue.fields || {};
  const descriptionText = adfToText(fields.description).slice(0, 8000);
  return {
    key: issue.key,
    summary: fields.summary || '(no summary)',
    description: fields.description || null,
    descriptionText,
    status: fields.status ? fields.status.name : null,
    statusCategory: fields.status && fields.status.statusCategory ? fields.status.statusCategory.key : null,
    resolved: Boolean(fields.resolution) || (fields.status && fields.status.statusCategory && fields.status.statusCategory.key === 'done'),
    resolution: fields.resolution ? fields.resolution.name : null,
    assignee: fields.assignee ? fields.assignee.displayName : null,
    assigneeAccountId: fields.assignee ? fields.assignee.accountId || null : null,
    reporter: fields.reporter ? fields.reporter.displayName : null,
    reporterAccountId: fields.reporter ? fields.reporter.accountId || null : null,
    labels: fields.labels || [],
    components: (fields.components || []).map((component) => component.name),
    projectKey: fields.project ? fields.project.key : null,
    projectName: fields.project ? fields.project.name : null,
    created: fields.created || null,
    updated: fields.updated || null,
  };
}

export async function getIssue(issueKey) {
  const response = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=${ISSUE_FIELDS.join(',')}`);
  const issue = await readJson(response, 'Reading the issue');
  return mapIssue(issue);
}

export async function searchIssues(jql, limit = 50) {
  const response = await asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jql, maxResults: limit, fields: ISSUE_FIELDS }),
  });
  const data = await readJson(response, 'Searching Jira');
  return (data.issues || []).map(mapIssue);
}


/**
 * Bounded fallback when JQL text search returns nothing.
 * Some sites (fresh imports, partially indexed instances) answer `project = X` but not
 * `text ~ "..."`. In that case read the most recently updated issues and rank them locally,
 * so the feature still works instead of silently returning an empty pack.
 */
export async function listRecentIssues(projectKey, limit = 100) {
  const issues = [];
  let nextPageToken;
  while (issues.length < limit) {
    const pageSize = Math.min(100, limit - issues.length);
    const response = await asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jql: `project = "${projectKey}" ORDER BY updated DESC`,
        maxResults: pageSize,
        fields: ISSUE_FIELDS,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    const data = await readJson(response, 'Listing recent issues');
    const page = (data.issues || []).map(mapIssue);
    issues.push(...page);
    if (!data.nextPageToken || !page.length) break;
    nextPageToken = data.nextPageToken;
  }
  return issues;
}

export async function searchPages(cql, limit = 10) {
  const response = await asUser().requestConfluence(
    route`/wiki/rest/api/search?cql=${cql}&limit=${limit}&expand=content.space,content.version`
  );
  const data = await readJson(response, 'Searching Confluence');
  return (data.results || []).map((result) => {
    const content = result.content || {};
    const links = content._links || {};
    return {
      id: content.id,
      title: content.title || '(untitled)',
      href: confluenceHref(links.webui),
      space: content.space ? content.space.name || content.space.key : null,
      lastModified: content.version ? content.version.when : null,
      excerpt: (result.excerpt || '').replace(/\s+/g, ' ').slice(0, 400),
    };
  });
}

export async function addComment(issueKey, paragraphs) {
  const body = {
    body: {
      type: 'doc',
      version: 1,
      content: paragraphs.map((text) => ({
        type: 'paragraph',
        content: [{ type: 'text', text }],
      })),
    },
  };
  const response = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await readJson(response, 'Posting the comment');
  return { id: data.id };
}

/** Check whether a Confluence space key exists, so the save action can fail clearly. */
export async function spaceExists(spaceKey) {
  const response = await asUser().requestConfluence(route`/wiki/rest/api/space/${spaceKey}`);
  if (response.status === 404) return false;
  await readJson(response, 'Reading the space');
  return true;
}

/** Find the numeric id of a Confluence space by key. Confluence v2 pages need the id, not the key. */
export async function findSpaceId(spaceKey) {
  const response = await asUser().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}&limit=1`);
  const data = await readJson(response, 'Looking up the Confluence space');
  const space = data.results && data.results[0];
  return space ? String(space.id) : null;
}

/** Create a Confluence page holding the context pack, and return where it landed. */
export async function createConfluencePage({ spaceKey, title, storageHtml }) {
  const spaceId = await findSpaceId(spaceKey);
  if (!spaceId) throw new Error(`No Confluence space with the key ${spaceKey}. Check the space key and try again.`);
  // Confluence Cloud answers 410 Gone on the v1 content endpoint for Forge apps, so create via v2.
  const create = (pageTitle) =>
    asUser().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        spaceId,
        status: 'current',
        title: pageTitle,
        body: { representation: 'storage', value: storageHtml },
      }),
    });

  let response = await create(title);
  if (response.status === 400) {
    // Confluence refuses a second page with the same title. Save again with a short time suffix
    // instead of making the user rename it by hand.
    const body = await response.text();
    if (!/already exi/i.test(body)) {
      throw new Error(`Creating the Confluence page failed with 400: ${body.slice(0, 300)}`);
    }
    const stamp = new Date().toISOString().slice(11, 16).replace(':', '');
    response = await create(`${title} ${stamp}`);
  }
  const page = await readJson(response, 'Creating the Confluence page');
  return { id: page.id, title: page.title, href: confluenceHref(page._links && page._links.webui) };
}

/**
 * Teamwork Graph read as the signed-in user. Only Forge functions can call this, so the issue panel,
 * the Rovo action and the MCP tool all go through here. Missing graph scopes return empty data
 * instead of an error, which is why callers treat an empty result as "no graph context".
 */
export async function requestGraph(query, variables) {
  // The panel runs inside an issue context, and the runtime would attach that context ARI, which
  // routes the query to the legacy Cypher resolver. Send an explicit (empty) context header so the
  // curated-query fields resolve normally.
  // requestTeamworkGraph posts to the documented /graphql/twg gateway. Curated queries are not
  // resolvable from this site yet (see GRAPH_ENRICHMENT_ENABLED in graph.mjs), so this path is
  // wired but not called in the default build.
  const response = await asUser().requestTeamworkGraph(query, variables);
  const json = await readJson(response, 'Reading the Teamwork Graph');
  if (json.errors && json.errors.length) {
    throw new Error(json.errors.map((error) => error.message).join('; ').slice(0, 300));
  }
  return json.data || {};
}
