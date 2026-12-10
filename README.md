# ContextPack for Jira and Confluence

A Forge app that answers the question every work item raises: **what context already exists for this?**

ContextPack reads the issue, finds the similar issues already solved in the same project, finds the Confluence
pages that explain the decisions behind them, works out who has done this kind of work before, and shows the
risks worth checking before anyone starts. Everything runs as the signed-in user, so nobody sees data they
could not already open in Jira or Confluence.

Built for Codegeist 2026 (Apps for Software Teams).

## What it does

- **Issue panel.** A collapsible "Context pack" panel on the issue view shows confidence, similar past issues,
  related Confluence pages, the people who handled similar work, and plain-language signals
  (thin description, a cluster of still-open similar issues, a probable duplicate).
- **Why each item is there.** Every similar issue and page shows the terms it matched, so a judge or a user can
  see the reasoning instead of trusting a black box.
- **Write the context back.** One click posts the pack as a Jira comment, so the context stays with the work.
  Another saves the pack as a Confluence page in a space you name, so the next person finds it in search.
- **Take it with you.** Copy as Markdown puts the whole pack on the clipboard for a doc, a ticket or a chat.
- **Project context health (global page).** Scans the 50 most recently updated issues in a project and reports
  how many have no real description, how many are unassigned, the recurring terms, and the biggest gaps.
- **Rovo agent and action.** The app ships a `get-context-pack` Rovo action and a "ContextPack Guide" Rovo agent,
  so a Rovo agent can answer "what context exists for PROJ-123?" using the same pack. The manifest also declares a
  `rovo:mcp` module exposing that action as an MCP tool.

## How the matching works

1. Tokenise the summary and description (stop words removed, labels and components boosted).
2. Ask Jira for similar issues in the same project (`text ~` on the top terms, last 12 months).
3. Ask Confluence for pages mentioning those terms (CQL, last 180 days).
4. Rank both candidate sets locally with BM25, keeping the summary match worth more than a body mention.
5. Turn the results into a pack: precedents, decisions, experts, signals, confidence.

No LLM is called. No data leaves Atlassian. The ranking is deterministic and unit tested.

## Honest limits

- **JQL text search can be empty.** On a freshly imported site the search index may answer `project = X` but
  return nothing for any `text ~` query. When text search returns fewer than three hits, ContextPack falls back
  to scanning the 100 most recently updated issues in the project and ranking them locally, and the panel says
  which path it used. The fallback is bounded on purpose: it reads recent history, not the whole project.
- **Confluence search is scoped to what the user can read**, and newly created pages can take a few minutes to
  appear in search results.
- **Confidence is a heuristic**, not a probability. High means at least three close precedents or a mix of
  precedents and pages; medium means some context; low means almost nothing was found.
- **The save-to-Confluence and post-comment actions write as the user**, so they need the user's own write
  permission on that project or space.
- **First use asks for consent.** Because the app calls Atlassian APIs on the user's behalf, the first call may
  show Atlassian's "Allow access" prompt once; after that the pack loads normally. Scopes are granted at install.
- **Rovo agent testing is limited**: the agent and action modules deploy and pass lint, but were not exercised
  in Rovo Chat during the build, and the MCP tool was not invoked from an MCP client.
- **Teamwork Graph enrichment is wired but off.** `src/lib/graph.mjs` can add each expert's team and goal to the
  pack, but this site's Teamwork Graph gateway answers a curated query with a `/graphStore/cypherQueryV2` error,
  so `GRAPH_ENRICHMENT_ENABLED` is false and the pack is built without graph context.

## Privacy and terms

- Privacy policy: [PRIVACY.md](PRIVACY.md)
- Terms of service: [TERMS.md](TERMS.md)

In one line: the app runs entirely inside Forge, stores nothing outside Atlassian, and keeps a
10 minute cache of the pack per issue key. No external AI service is called.

## Scopes

`read:jira-work`, `write:jira-work`, `search:confluence`, `read:space:confluence`, `write:page:confluence`, `storage:app`, plus `read:graph:user:atlassian`, `read:graph:team:atlassian`, `read:graph:goal:atlassian`, `read:graph:project:atlassian` for the Teamwork Graph read described below.

## Develop

```bash
npm install
npm test          # node --test, no Atlassian account needed
forge lint
forge deploy -e development
forge install --site <your-site>.atlassian.net --product Jira --product Confluence
```

`forge site provision` gives you a free development site with seeded Jira, Confluence and Rovo data.

## Layout

```
manifest.yml                      modules: jira:issueContext, jira:globalPage, action, rovo:agent
src/lib/text.mjs                  tokenising, ADF to text, key terms
src/lib/rank.mjs                  BM25 ranking and match explanation
src/lib/pack.mjs                  pack building, JQL/CQL construction, comment and page rendering
src/lib/atlassian.mjs             asUser() adapters over Jira and Confluence REST
src/lib/cache.mjs                 Forge KVS read-through cache
src/resolvers/                    issue panel and global page resolvers
src/frontend/main-ui-kit/         UI Kit 2 views
test/                             unit tests for the pure logic
```

## Licence

Apache-2.0. See LICENSE.
