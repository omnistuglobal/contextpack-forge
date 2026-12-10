# Privacy policy: ContextPack for Jira and Confluence

Last updated: 10 December 2026

ContextPack is a Forge app published by Omnistu Global for the Codegeist 2026 hackathon.
Questions or removal requests: open an issue at
https://github.com/omnistuglobal/contextpack-forge/issues

## The short version

ContextPack runs entirely inside Atlassian's Forge platform, in Atlassian's cloud, with the
permissions a site admin grants at install. It has no server of its own, sends nothing to a
third party, and calls no external AI service. The ranking is local code, not a model.

## What it reads

- The Jira issue you have open (summary, description, labels, components, status, assignees).
- Other issues in the same project, and for the project health view the 50 most recently
  updated issues in the project.
- Confluence pages and space information that the signed-in user can already open.

The app acts as the signed-in user, so it can never read anything that user could not
already read in Jira or Confluence.

## What it writes

Only when a user clicks the button:

- **Add to comments** posts the generated pack as a Jira comment on that issue.
- **Save to Confluence** creates a Confluence page in the space key the user types.

Nothing is written automatically.

## What is stored, and for how long

The app keeps a short read-through cache in Atlassian Forge key-value storage (`storage:app`):

- Key: the issue key, for example `contextpack:v1:pack:PROJ-123`.
- Value: the generated pack for that issue (issue keys, summaries, page titles, and the
  display names of people who worked on similar issues).
- Lifetime: 10 minutes. After that the entry is ignored and rewritten on the next request.

That cache lives in Atlassian's Forge storage for the site. It is not copied to any system
Omnistu Global operates, and the app has no database of its own. No account IDs, email
addresses or credentials are stored by the app.

Uninstalling the app removes its Forge storage for that site.

## Logs

Forge records app logs for the site. ContextPack writes an error entry when a call fails
(for example `getPack failed`), which can include an issue key and an error message. A site
admin can turn off vendor log access, or view and download the logs, at admin.atlassian.com.

## What we do not do

- No external servers, no third-party analytics, no tracking pixels.
- No LLM or external AI API. The matching and ranking run as plain code in the Forge function.
- No selling, sharing or profiling of data.
- No access to data outside the scopes listed on the install screen.

## Changes

If this policy changes, the change lands in this file in the public repository, with the date
above updated.
