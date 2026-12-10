import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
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

const CONFIDENCE_APPEARANCE = { high: 'success', medium: 'info', low: 'warning' };

// UI Kit serialises input events, so read the value defensively.
function valueOf(event) {
  if (!event) return '';
  if (typeof event === 'string') return event;
  if (event.target && typeof event.target.value === 'string') return event.target.value;
  if (typeof event.value === 'string') return event.value;
  return '';
}

function Why({ matched }) {
  if (!matched || !matched.length) return null;
  return <Text>{`Matched: ${matched.join(', ')}`}</Text>;
}

const App = () => {
  const [pack, setPack] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [spaceKey, setSpaceKey] = useState('');

  const load = useCallback(async (force) => {
    setLoading(true);
    setNotice(null);
    try {
      const result = await invoke('getPack', force ? { force: true } : {});
      setPack(result);
      if (result && result.issue && result.issue.key && !spaceKey) {
        setSpaceKey(String(result.issue.key).split('-')[0]);
      }
    } catch (error) {
      setPack({ error: error.message });
    } finally {
      setLoading(false);
    }
  }, [spaceKey]);

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const postComment = async () => {
    setBusy('comment');
    setNotice(null);
    try {
      await invoke('postComment', {});
      setNotice({ appearance: 'success', text: 'Context pack posted as a comment on this issue.' });
    } catch (error) {
      setNotice({ appearance: 'error', text: `Could not post the comment: ${error.message}` });
    } finally {
      setBusy(null);
    }
  };

  const saveToConfluence = async () => {
    setBusy('confluence');
    setNotice(null);
    try {
      const result = await invoke('saveToConfluence', { spaceKey });
      setNotice({
        appearance: 'success',
        text: 'Saved to Confluence.',
        href: result.href,
      });
    } catch (error) {
      setNotice({ appearance: 'error', text: error.message });
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <Box padding="space.100">
        <Spinner size="small" />
        <Text>Gathering context from Jira and Confluence...</Text>
      </Box>
    );
  }

  if (!pack || pack.error) {
    return (
      <Box padding="space.100">
        <SectionMessage appearance="error" title="Could not build a pack">
          <Text>{pack && pack.error ? pack.error : 'Unknown error'}</Text>
        </SectionMessage>
        <Box paddingBlockStart="space.100">
          <Button appearance="subtle" onClick={() => load(true)}>
            Try again
          </Button>
        </Box>
      </Box>
    );
  }

  const hasContext = pack.precedents.length > 0 || pack.decisions.length > 0;

  return (
    <Box padding="space.100">
      <Stack space="space.150">
        <Text>{`${pack.issue.key} - ${pack.issue.project}${pack.fromCache ? ' (cached)' : ''}`}</Text>

        <SectionMessage appearance={CONFIDENCE_APPEARANCE[pack.confidence] || 'info'} title={`${pack.confidence} confidence`}>
          <Text>
            {hasContext
              ? `${pack.precedents.length} similar issues, ${pack.decisions.length} Confluence pages.`
              : 'Nothing similar found. This looks like new ground.'}
          </Text>
        </SectionMessage>

        <Text>
          {pack.retrieval === 'jql'
            ? 'Matched with Jira text search.'
            : 'Jira text search returned little, so similar issues came from recent project history.'}
        </Text>

        {pack.signals.length > 0 && (
          <Box>
            <Heading as="h5">What to check</Heading>
            <Stack space="space.025">
              {pack.signals.map((signal, index) => (
                <Text key={index}>{`- ${signal.text}`}</Text>
              ))}
            </Stack>
          </Box>
        )}

        {pack.precedents.length > 0 && (
          <Box>
            <Heading as="h5">Similar past issues</Heading>
            <Stack space="space.100">
              {pack.precedents.map((precedent) => (
                <Box key={precedent.key}>
                  <Inline space="space.050" alignBlock="center">
                    <Link href={`/browse/${precedent.key}`} openNewTab>
                      {precedent.key}
                    </Link>
                    <Text>{precedent.status}</Text>
                  </Inline>
                  <Text>{precedent.summary}</Text>
                  <Why matched={precedent.matched} />
                </Box>
              ))}
            </Stack>
          </Box>
        )}

        {pack.decisions.length > 0 && (
          <Box>
            <Heading as="h5">Related Confluence pages</Heading>
            <Stack space="space.100">
              {pack.decisions.map((decision) => (
                <Box key={decision.title}>
                  <Link href={decision.href || '#'} openNewTab>
                    {decision.title}
                  </Link>
                  {decision.space && <Text>{decision.space}</Text>}
                  <Why matched={decision.matched} />
                </Box>
              ))}
            </Stack>
          </Box>
        )}

        {pack.experts.length > 0 && (
          <Box>
            <Heading as="h5">Who has done this before</Heading>
            <Text>{pack.experts.map((expert) => `${expert.name} (${expert.count})`).join(', ')}</Text>
          </Box>
        )}

        <Text>{`Terms used: ${pack.terms.join(', ')}`}</Text>

        {notice && (
          <SectionMessage appearance={notice.appearance} title={notice.appearance === 'success' ? 'Done' : 'Problem'}>
            <Text>{notice.text}</Text>
            {notice.href && (
              <Link href={notice.href} openNewTab>
                Open the page
              </Link>
            )}
          </SectionMessage>
        )}

        <Inline space="space.050">
          <Button appearance="primary" onClick={postComment} isDisabled={busy !== null || !hasContext}>
            {busy === 'comment' ? 'Posting...' : 'Comment'}
          </Button>
          <Button appearance="subtle" onClick={() => load(true)} isDisabled={busy !== null}>
            Refresh
          </Button>
        </Inline>

        <Box>
          <Textfield
            name="spaceKey"
            placeholder="Confluence space key"
            value={spaceKey}
            onChange={(event) => setSpaceKey(valueOf(event).toUpperCase())}
          />
          <Box paddingBlockStart="space.050">
            <Button appearance="subtle" onClick={saveToConfluence} isDisabled={busy !== null || !spaceKey || !hasContext}>
              {busy === 'confluence' ? 'Saving...' : 'Save pack as Confluence page'}
            </Button>
          </Box>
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
