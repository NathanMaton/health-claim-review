// Optional LLM backend through Vercel AI Gateway's OpenAI-compatible API.
const endpoint = 'https://ai-gateway.vercel.sh/v1/chat/completions';

export function createLlm({ apiKey = process.env.AI_GATEWAY_API_KEY, model = process.env.CHECKER_MODEL || 'openai/gpt-5', fetchImpl = fetch } = {}) {
  if (!apiKey) return null;
  async function json(system, user) {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0, max_tokens: 32000, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`AI Gateway error: ${data.error?.message ?? `HTTP ${response.status}`}`);
    const content = data.choices?.[0]?.message?.content ?? '';
    if (!content.trim()) throw new Error(`AI Gateway returned no content (finish_reason: ${data.choices?.[0]?.finish_reason ?? 'unknown'})`);
    const match = content.match(/```(?:json)?\s*([\s\S]*?)```/) ?? [null, content];
    return JSON.parse(match[1].slice(match[1].search(/[[{]/)));
  }

  async function extractClaims(text, { company, customers } = {}) {
    const result = await json(
      'You find health claims in startup marketing copy for an evidence review. A health claim is any statement that a product measures, tracks, detects, improves, prevents or affects a health, fitness, sleep, metabolic or mental-health outcome, including implied claims. Skip prices, shipping, testimonials attributed to named people, and pure feature lists with no health outcome. Quote the copy exactly. Reply with JSON only.',
      `Company: ${company || 'unknown'}\nCustomers: ${customers || 'unknown'}\n\nReturn {"claims":[{"text":"exact quote","kind":"measurement|effect|disease","query":"PubMed query for the strongest evidence on this claim, using quoted phrases, OR groups and AND, no field tags beyond [tiab] or [pt]"}]}. At most 20 claims, most important first.\n\nCOPY:\n${text.slice(0, 60000)}`,
    );
    return (result.claims ?? []).filter(claim => claim?.text && claim?.query).map(claim => ({
      text: String(claim.text), kind: ['measurement', 'effect', 'disease'].includes(claim.kind) ? claim.kind : 'effect', query: String(claim.query),
    }));
  }

  async function rateClaim(claim, evidence, abstracts) {
    const studies = evidence.studies.map(study => `PMID ${study.pmid} (${study.year}, ${study.journal}; ${study.types.join(', ')}): ${study.title}\n${abstracts[study.pmid] || 'No abstract.'}`).join('\n\n');
    const result = await json(
      'You are drafting an evidence review of a startup health claim for a credentialed expert to edit and sign. Rate only on the studies given. supported = the studies directly back the claim as worded; weak = related evidence exists but the wording overstates it (causation, size of effect, population, product-specific accuracy); unsupported = the studies do not back it or there are none. Never give legal or regulatory conclusions. Cite only PMIDs from the list. Reply with JSON only.',
      `CLAIM: "${claim.text}" (kind: ${claim.kind})\nPubMed query: ${evidence.query}\nTotal results: ${evidence.total}; systematic reviews or RCTs: ${evidence.highQuality}\n\nSTUDIES:\n${studies || 'None found.'}\n\nReturn {"rating":"supported|weak|unsupported","reason":"one or two plain sentences on what the studies show and where the claim goes further","citations":["PMID", ...],"rewrite":"safer wording in the company's voice that the cited studies support, or empty string if supported"}`,
    );
    const known = new Set(evidence.studies.map(study => study.pmid));
    return {
      rating: ['supported', 'weak', 'unsupported'].includes(result.rating) ? result.rating : 'weak',
      reason: String(result.reason ?? ''),
      citations: (result.citations ?? []).map(String).filter(pmid => known.has(pmid)),
      rewrite: String(result.rewrite ?? ''),
    };
  }

  return { model, extractClaims, rateClaim };
}
