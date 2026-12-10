import React, { useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  Heading,
  Inline,
  Link,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// UI Kit serialises input events, so read the value defensively.
function valueOf(event) {
  if (!event) return '';
  if (typeof event === 'string') return event;
  if (event.target && typeof event.target.value === 'string') return event.target.value;
  if (typeof event.value === 'string') return event.value;
  return '';
}

const App = () => {
  const [issueKey, setIssueKey] = useState('');
  const [pack, setPack] = useState(null);
  const [packError, setPackError] = useState(null);
  const [packLoading, setPackLoading] = useState(false);

  const [projectKey, setProjectKey] = useState('');
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const buildPack = async () => {
    setPackLoading(true);
    setPackError(null);
    setPack(null);
    try {
      const result = await invoke('getPackByKey', { issueKey });
      if (result && result.error) setPackError(result.error);
      else setPack(result);
    } catch (error) {
      setPackError(error.message);
    } finally {
      setPackLoading(false);
    }
  };

  const scan = async () => {
    setHealthLoading(true);
    setHealthError(null);
    setHealth(null);
    try {
      const result = await invoke('scanProject', { projectKey });
      if (result && result.error) setHealthError(result.error);
      else setHealth(result);
    } catch (error) {
      setHealthError(error.message);
    } finally {
      setHealthLoading(false);
    }
  };

  return (
    <Box padding="space.400">
      <Stack space="space.400">
        <Box>
          <Heading as="h1">ContextPack</Heading>
          <Text>
            Build a context pack for any Jira issue: similar past issues, the Confluence pages that explain the
            decisions, and who has done this work before.
          </Text>
        </Box>

        <Box>
          <Heading as="h2">Look up an issue</Heading>
          <Inline space="space.100" alignBlock="end">
            <Textfield
              name="issueKey"
              placeholder="PROJ-123"
              value={issueKey}
              onChange={(event) => setIssueKey(valueOf(event).toUpperCase())}
            />
            <Button appearance="primary" onClick={buildPack} isDisabled={packLoading || !issueKey}>
              {packLoading ? 'Building...' : 'Build context pack'}
            </Button>
          </Inline>
          {packLoading && <Spinner size="small" />}
          {packError && (
            <Box paddingBlockStart="space.100">
              <SectionMessage appearance="error" title="Could not build the pack">
                <Text>{packError}</Text>
              </SectionMessage>
            </Box>
          )}
          {pack && (
            <Box paddingBlockStart="space.200">
              <Stack space="space.150">
                <Text>{`${pack.pack.issue.key}: ${pack.pack.issue.summary}`}</Text>
                <Text>{`Confidence: ${pack.pack.confidence}. ${pack.pack.precedents.length} similar issues, ${pack.pack.decisions.length} Confluence pages.`}</Text>
                {pack.pack.precedents.length > 0 && (
                  <Box>
                    <Heading as="h3">Similar past issues</Heading>
                    <Stack space="space.050">
                      {pack.pack.precedents.map((precedent) => (
                        <Text key={precedent.key}>
                          <Link href={`/browse/${precedent.key}`} openNewTab>
                            {precedent.key}
                          </Link>
                          {` ${precedent.status} - ${precedent.summary}`}
                        </Text>
                      ))}
                    </Stack>
                  </Box>
                )}
                {pack.pack.decisions.length > 0 && (
                  <Box>
                    <Heading as="h3">Related Confluence pages</Heading>
                    <Stack space="space.050">
                      {pack.pack.decisions.map((decision) => (
                        <Text key={decision.title}>
                          <Link href={decision.href || '#'} openNewTab>
                            {decision.title}
                          </Link>
                          {decision.space ? ` (${decision.space})` : ''}
                        </Text>
                      ))}
                    </Stack>
                  </Box>
                )}
                <Box>
                  <Heading as="h3">Ready to paste</Heading>
                  <CodeBlock language="markdown" text={pack.markdown} />
                </Box>
              </Stack>
            </Box>
          )}
        </Box>

        <Box>
          <Heading as="h2">Project context health</Heading>
          <Text>See how much context the work in a project actually carries.</Text>
          <Inline space="space.100" alignBlock="end">
            <Textfield
              name="projectKey"
              placeholder="PROJ"
              value={projectKey}
              onChange={(event) => setProjectKey(valueOf(event).toUpperCase())}
            />
            <Button appearance="primary" onClick={scan} isDisabled={healthLoading || !projectKey}>
              {healthLoading ? 'Scanning...' : 'Scan project'}
            </Button>
          </Inline>
          {healthLoading && <Spinner size="small" />}
          {healthError && (
            <Box paddingBlockStart="space.100">
              <SectionMessage appearance="error" title="Could not scan the project">
                <Text>{healthError}</Text>
              </SectionMessage>
            </Box>
          )}
          {health && (
            <Box paddingBlockStart="space.200">
              <Stack space="space.100">
                <Text>{`Scanned ${health.scanned} issues in ${health.projectKey}: ${health.open} still open.`}</Text>
                <Text>{`${health.missingDescription} have no real description, ${health.unassigned} have no assignee.`}</Text>
                {health.topTerms.length > 0 && <Text>{`Recurring terms: ${health.topTerms.join(', ')}`}</Text>}
                {health.gaps.length > 0 && (
                  <Box>
                    <Heading as="h3">Biggest context gaps</Heading>
                    <Stack space="space.050">
                      {health.gaps.map((gap) => (
                        <Text key={gap.key}>
                          <Link href={`/browse/${gap.key}`} openNewTab>
                            {gap.key}
                          </Link>
                          {` ${gap.status} - ${gap.summary}`}
                        </Text>
                      ))}
                    </Stack>
                  </Box>
                )}
              </Stack>
            </Box>
          )}
        </Box>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
