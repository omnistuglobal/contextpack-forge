import test from 'node:test';
import assert from 'node:assert/strict';
import {
  userAri,
  parseExpertGraph,
  attachExpertGraph,
  expertLabel,
  enrichExperts,
  EXPERT_GRAPH_QUERY,
} from '../src/lib/graph.mjs';

const graphData = {
  teams: {
    edges: [
      { node: { __typename: 'AtlassianTeam', id: 'ari:cloud:identity::team/1', displayName: 'Reporting Platform' } },
      { node: { __typename: 'AtlassianTeam', id: 'ari:cloud:identity::team/2', displayName: 'Reporting Platform' } },
    ],
  },
  goals: {
    edges: [
      { node: { __typename: 'AtlassianGoal', id: 'ari:cloud:townsquare:x:goal/1', name: 'Ship the reporting system', key: 'G-1' } },
      { node: { __typename: 'AtlassianProject', id: 'ari:cloud:townsquare:x:project/2', name: 'Back-office integration', key: 'P-2' } },
    ],
  },
};

test('userAri builds an Atlassian user ARI and passes an ARI through', () => {
  assert.equal(userAri('60ad2d2a06bf0c006a42fa84'), 'ari:cloud:identity::user/60ad2d2a06bf0c006a42fa84');
  assert.equal(userAri('ari:cloud:identity::user/abc'), 'ari:cloud:identity::user/abc');
  assert.equal(userAri(''), null);
  assert.equal(userAri(null), null);
});

test('parseExpertGraph splits teams, goals and projects and de-duplicates', () => {
  const graph = parseExpertGraph(graphData);
  assert.deepEqual(graph.teams, ['Reporting Platform']);
  assert.deepEqual(graph.goals, ['Ship the reporting system']);
  assert.deepEqual(graph.projects, ['Back-office integration']);
});

test('parseExpertGraph survives an empty or partial response', () => {
  assert.deepEqual(parseExpertGraph({}), { teams: [], goals: [], projects: [] });
  assert.deepEqual(parseExpertGraph(null), { teams: [], goals: [], projects: [] });
  assert.deepEqual(parseExpertGraph({ teams: { edges: [{}] } }).teams, []);
});

test('expertLabel adds the team and goal only when the graph had something', () => {
  const plain = { name: 'Ravi', count: 2 };
  assert.equal(expertLabel(plain), 'Ravi (2)');
  assert.equal(expertLabel({ ...plain, graph: parseExpertGraph(graphData) }), 'Ravi (2) - Team: Reporting Platform, Goal: Ship the reporting system');
  assert.equal(expertLabel({ ...plain, graph: { teams: [], goals: [], projects: ['Back-office integration'] } }), 'Ravi (2) - Project: Back-office integration');
});

test('attachExpertGraph enriches only the experts the graph answered for and adds one signal', () => {
  const pack = {
    experts: [
      { name: 'Ravi', count: 2, accountId: 'acct-1' },
      { name: 'Asha', count: 1, accountId: 'acct-2' },
    ],
    signals: [{ level: 'info', text: 'existing' }],
  };
  const enriched = attachExpertGraph(pack, { 'acct-1': parseExpertGraph(graphData), 'acct-2': { teams: [], goals: [], projects: [] } });
  assert.equal(enriched.experts[0].graph.teams[0], 'Reporting Platform');
  assert.equal(enriched.experts[1].graph, undefined);
  assert.equal(enriched.graphExperts, 1);
  assert.equal(enriched.signals.length, 2);
  assert.match(enriched.signals[1].text, /Teamwork Graph: Ravi is on the Reporting Platform team/);
  // The original pack is untouched.
  assert.equal(pack.experts[0].graph, undefined);
});

test('enrichExperts bounds the number of lookups and never throws on a failed one', async () => {
  const calls = [];
  const pack = {
    experts: [
      { name: 'A', count: 3, accountId: 'a' },
      { name: 'B', count: 2, accountId: 'b' },
      { name: 'C', count: 1, accountId: 'c' },
    ],
    signals: [],
  };
  const requestGraph = async (query, variables) => {
    calls.push(variables.userId);
    assert.match(query, /atlassianUserInTeams/);
    if (variables.userId.endsWith('/a')) throw new Error('graph said no');
    return { teams: { edges: [{ node: { displayName: 'Team B' } }] }, goals: { edges: [] } };
  };
  const enriched = await enrichExperts(pack, { requestGraph, maxExperts: 2, enabled: true });
  assert.equal(calls.length, 2);
  assert.equal(enriched.experts[0].graph, undefined);
  assert.equal(enriched.experts[1].graph.teams[0], 'Team B');
  assert.equal(enriched.experts[2].graph, undefined);
});

test('enrichExperts is a no-op without an account id or a graph client', async () => {
  const pack = { experts: [{ name: 'A', count: 1 }], signals: [] };
  const off = await enrichExperts(pack, { requestGraph: async () => ({}) });
  assert.equal(off, pack);
  const noIds = await enrichExperts(pack, { requestGraph: async () => ({}), enabled: true });
  assert.deepEqual(noIds.experts, pack.experts);
  assert.equal(noIds.graphDebug.skipped, 'no account ids');
  const noClient = await enrichExperts({ experts: [{ name: 'A', count: 1, accountId: 'a' }], signals: [] }, { enabled: true });
  assert.equal(noClient.graphDebug.skipped, 'no client');
  assert.match(EXPERT_GRAPH_QUERY, /atlassianUserGoalsAndProjects/);
});
