// Text helpers for ContextPack.
// Pure functions only (no Forge imports) so they can be unit tested with node --test.

const STOPWORDS = new Set([
  'the','a','an','and','or','but','if','then','than','that','this','these','those','is','are','was','were',
  'be','been','being','to','of','in','on','at','by','for','with','from','as','it','its','into','about','over',
  'after','before','when','while','can','cannot','could','should','would','will','may','might','must','do',
  'does','did','done','not','no','yes','we','our','you','your','they','their','them','he','she','his','her',
  'i','me','my','us','all','any','each','other','some','such','only','own','same','so','too','very','just',
  'also','more','most','up','down','out','off','again','further','once','here','there','why','how','what',
  'which','who','whom','per','via','using','use','used','get','gets','got','need','needs','new','old','one',
  'two','three','issue','ticket','bug','error','problem','fix','fixed','please','thanks','hi','hello','able',
  'when','where','both','between','during','under','above','below','because','been','being','been','have',
  'has','had','having','will','would','should','could','may','might','must','shall','like','make','makes',
  'made','take','takes','took','give','gives','gave','see','sees','saw','know','knows','knew','think','want',
  'wants','wanted','also','however','therefore','thus','hence','yet','still','even','ever','never','always'
]);

/** Lowercase, split on anything that is not a letter/digit, drop stopwords and 1-2 char noise. */
export function tokenize(input) {
  if (!input) return [];
  return String(input)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && t.length <= 32 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

/** Flatten an Atlassian Document Format (ADF) tree into plain text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join(' ');
  const parts = [];
  if (node.type === 'text' && typeof node.text === 'string') parts.push(node.text);
  if (node.type === 'hardBreak') parts.push(' ');
  if (node.content) parts.push(adfToText(node.content));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Count occurrences of each token. */
export function termFrequencies(tokens) {
  const tf = new Map();
  for (const token of tokens) tf.set(token, (tf.get(token) || 0) + 1);
  return tf;
}

/**
 * Pick the most representative terms of a document.
 * Frequency, plus a boost for terms that also appear in labels/components,
 * so domain vocabulary wins over incidental prose.
 */
export function keyTerms({ text, boosts = [], limit = 8 }) {
  const tf = termFrequencies(tokenize(text));
  const boostSet = new Set(boosts.flatMap((b) => tokenize(b)));
  const scored = [...tf.entries()].map(([term, count]) => ({
    term,
    score: count * (boostSet.has(term) ? 2.5 : 1),
  }));
  scored.sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
  return scored.slice(0, limit).map((s) => s.term);
}

/** Escape a string for use inside a JQL/CQL quoted value. */
export function quoteValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
