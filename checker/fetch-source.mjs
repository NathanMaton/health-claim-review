const blockTags = /<\/?(p|div|section|article|header|footer|li|ul|ol|h[1-6]|br|tr|td|th|table|blockquote|figcaption|main|nav|aside|button|a)\b[^>]*>/gi;
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', reg: '®', trade: '™', deg: '°' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : match;
    }
    return entities[code.toLowerCase()] ?? match;
  });
}

export function htmlToText(html) {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '';
  const description = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i)?.[1] ?? '';
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|title)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(blockTags, '\n')
    .replace(/<[^>]+>/g, ' ');
  const lines = decodeEntities(`${description}\n${body}`)
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return { title: decodeEntities(title), text: [...new Set(lines)].join('\n') };
}

export async function fetchSource(url, { fetchImpl = fetch } = {}) {
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HealthClaimReview/1.0; evidence review)', Accept: 'text/html,text/plain' },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`Could not fetch ${url}: HTTP ${response.status}`);
  const body = await response.text();
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('html') || /<html|<body/i.test(body.slice(0, 2000))) return { url, ...htmlToText(body) };
  return { url, title: url, text: body };
}
