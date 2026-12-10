// Teamwork Graph enrichment: turns the experts a pack already found into people with a team and a
// goal, using the Atlassian Teamwork Graph API. Pure parsing and merging live here so they are unit
// tested; the network call is injected.

/**
 * Teamwork Graph enrichment is wired but disabled in the shipped build: see enrichExperts for why.
 * Flip this to true once curated queries resolve on the site.
 */
export const GRAPH_ENRICHMENT_ENABLED = false;

/** ARIs for Atlassian users take the account id as it comes back from Jira. */
export function userAri(accountId) {
  const id = String(accountId || '').trim();
  if (!id) return null;
  return id.startsWith('ari:') ? id : `ari:cloud:identity::user/${id}`;
}

/**
 * One request per expert, two curated queries in it: the teams they belong to and the goals or
 * projects they own or contribute to. Curated queries are fixed Atlassian traversals, so there is
 * no Cypher to register and no propagation delay.
 */
export const EXPERT_GRAPH_QUERY = `query contextpack_expertGraph($userId: ID!) {
  teams: atlassianUserInTeams(userId: $userId, first: 5) {
    edges { node { ... on AtlassianTeam { id displayName } } }
  }
  goals: atlassianUserGoalsAndProjects(userId: $userId, first: 5, roles: [OWNS, CONTRIBUTES]) {
    edges {
      node {
        __typename
        ... on AtlassianGoal { id name key }
        ... on AtlassianProject { id name key }
      }
    }
  }
}`;

function collect(list, pick, typename) {
  const out = [];
  for (const edge of (list && list.edges) || []) {
    const node = edge && edge.node;
    if (!node) continue;
    if (typename && node.__typename !== typename) continue;
    const value = pick(node);
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Normalise the GraphQL response into the three lists the pack renders. */
export function parseExpertGraph(data) {
  const teams = collect(data && data.teams, (node) => node.displayName);
  const goals = collect(data && data.goals, (node) => node.name, 'AtlassianGoal');
  const projects = collect(data && data.goals, (node) => node.name, 'AtlassianProject');
  return { teams, goals, projects };
}

export function hasGraph(entry) {
  return Boolean(
    entry &&
      ((entry.teams && entry.teams.length) || (entry.goals && entry.goals.length) || (entry.projects && entry.projects.length))
  );
}

/** "Ravi (2) - Team: Platform, Goal: Ship reporting" - the line shown everywhere the pack is rendered. */
export function expertLabel(expert) {
  const base = `${expert.name} (${expert.count})`;
  const graph = expert.graph;
  if (!hasGraph(graph)) return base;
  const bits = [];
  if (graph.teams.length) bits.push(`Team: ${graph.teams[0]}`);
  if (graph.goals.length) bits.push(`Goal: ${graph.goals[0]}`);
  else if (graph.projects.length) bits.push(`Project: ${graph.projects[0]}`);
  return bits.length ? `${base} - ${bits.join(', ')}` : base;
}

/** Merge graph facts into a built pack. Pure: same input, same output. */
export function attachExpertGraph(pack, byAccountId) {
  const experts = (pack.experts || []).map((expert) => {
    const graph = expert.accountId ? byAccountId[expert.accountId] : null;
    return hasGraph(graph) ? { ...expert, graph } : expert;
  });
  const enriched = experts.filter((expert) => expert.graph);
  const signals = [...(pack.signals || [])];
  if (enriched.length) {
    const first = enriched[0];
    const bits = [];
    if (first.graph.teams.length) bits.push(`on the ${first.graph.teams[0]} team`);
    if (first.graph.goals.length) bits.push(`contributing to the goal "${first.graph.goals[0]}"`);
    else if (first.graph.projects.length) bits.push(`working in the ${first.graph.projects[0]} project`);
    if (bits.length) {
      signals.push({ level: 'info', text: `Teamwork Graph: ${first.name} is ${bits.join(' and ')}.` });
    }
  }
  return { ...pack, signals, experts, graphExperts: enriched.length };
}

/**
 * Look up graph context for the people the pack already named. Bounded to two experts so a slow
 * graph never stalls the panel, and a failure here never breaks the pack.
 */
export async function enrichExperts(pack, { requestGraph, maxExperts = 2, enabled = GRAPH_ENRICHMENT_ENABLED } = {}) {
  // Off in the shipped build. The read is implemented and unit tested, but this site's Teamwork
  // Graph gateway answers a curated query with "The field at path '/graphStore/cypherQueryV2' was
  // declared as a non null type..." - it routes curated queries into the retired Cypher resolver.
  // requestGraph (/graphql) returns nothing usable either. Until the routing works, the pack is
  // built without graph context rather than paying two failed calls on every panel load.
  if (!enabled) return pack;
  const targets = (pack.experts || []).filter((expert) => expert.accountId).slice(0, maxExperts);
  if (!requestGraph || !targets.length) {
    return {
      ...pack,
      graphDebug: {
        skipped: !requestGraph ? 'no client' : 'no account ids',
        hasClient: Boolean(requestGraph),
        experts: (pack.experts || []).map((expert) => ({ name: expert.name, accountId: expert.accountId || null })),
      },
    };
  }
  const byAccountId = {};
  const debug = { attempted: targets.length, ok: [], errors: [] };
  await Promise.all(
    targets.map(async (expert) => {
      try {
        const data = await requestGraph(EXPERT_GRAPH_QUERY, { userId: userAri(expert.accountId) });
        byAccountId[expert.accountId] = parseExpertGraph(data);
        debug.ok.push(`${expert.accountId}=${JSON.stringify(byAccountId[expert.accountId])}`);
      } catch (error) {
        console.warn('teamwork graph lookup failed', expert.accountId, error.message);
        debug.errors.push(`${expert.accountId}: ${error.message}`);
      }
    })
  );
  return { ...attachExpertGraph(pack, byAccountId), graphDebug: debug };
}
