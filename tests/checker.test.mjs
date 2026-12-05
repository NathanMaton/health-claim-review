import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText } from '../checker/fetch-source.mjs';
import { extractClaimsByRules, classifyClaim, buildQuery, rateByRules, rewriteByRules } from '../checker/rules.mjs';
import { createPubMed } from '../checker/pubmed.mjs';
import { createLlm } from '../checker/llm.mjs';
import { checkClaims } from '../checker/check.mjs';
import { renderMemo } from '../checker/memo.mjs';

const copy = `Free shipping on all orders.
Our ring is clinically proven to improve deep sleep by 30%.
Track your resting heart rate and HRV every night.
Sign up for $20 off.
and optimize your sleep
Our patch detects atrial fibrillation before symptoms start.
Track your resting heart rate and HRV every single night!`;

test('html becomes readable text without scripts or styles', () => {
  const { title, text } = htmlToText('<title>Acme &amp; Co</title><style>p{}</style><script>alert(1)</script><p>Better&nbsp;sleep.</p><div>Track HRV</div>');
  assert.equal(title, 'Acme & Co');
  assert.equal(text, 'Better sleep.\nTrack HRV');
});

test('rule extraction finds health claims and skips promos, fragments and near-duplicates', () => {
  const claims = extractClaimsByRules(copy);
  assert.deepEqual(claims.map(claim => claim.text), [
    'Our ring is clinically proven to improve deep sleep by 30%.',
    'Track your resting heart rate and HRV every night.',
    'Our patch detects atrial fibrillation before symptoms start.',
  ]);
  assert.deepEqual(claims.map(claim => claim.kind), ['effect', 'measurement', 'disease']);
  assert.match(claims[1].query, /heart rate variability/);
  assert.match(claims[1].query, /validation/);
});

test('ratings follow evidence strength and cap overreaching wording at weak', () => {
  const effect = { text: 'Cooling helps you fall asleep.', kind: classifyClaim('Cooling helps you fall asleep.') };
  assert.equal(rateByRules(effect, { total: 200, highQuality: 12 }).rating, 'supported');
  assert.equal(rateByRules({ ...effect, text: 'Clinically proven to help you fall asleep 2x faster.' }, { total: 200, highQuality: 12 }).rating, 'weak');
  assert.equal(rateByRules(effect, { total: 3, highQuality: 0 }).rating, 'unsupported');
  const disease = { text: 'Detects sleep apnea.', kind: 'disease' };
  assert.equal(rateByRules(disease, { total: 900, highQuality: 40 }).rating, 'weak');
  assert.equal(rateByRules(disease, { total: 2, highQuality: 0 }).rating, 'unsupported');
  assert.equal(rateByRules({ text: 'Tracks heart rate.', kind: 'measurement' }, { total: 0, highQuality: 0 }).rating, 'unsupported');
});

test('rewrites soften proof, numbers and disease wording', () => {
  assert.equal(rewriteByRules('Our ring is clinically proven to improve deep sleep by 30%.'), 'Our ring is designed to support deep sleep.');
  assert.equal(rewriteByRules('The world’s first device to accurately measure metabolism.'), 'A device to measure metabolism.');
  assert.match(rewriteByRules('Our patch detects atrial fibrillation.'), /tracks signals associated with atrial fibrillation/);
  assert.match(rewriteByRules('Nadia lost 3% body fat with Acme'), /individual results vary/);
  assert.equal(buildQuery('Cooling helps you fall asleep faster.'), 'sleep AND (temperature OR cooling OR "bed climate")');
});

function fakeResponse(body, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body, text: async () => body };
}

test('PubMed evidence counts all and high-quality studies and returns citations', async () => {
  const urls = [];
  const pubmed = createPubMed({ delayMs: 0, apiKey: '', fetchImpl: async url => {
    urls.push(url);
    if (url.includes('esearch')) return fakeResponse({ esearchresult: { count: url.includes('systematic') ? '2' : '40', idlist: url.includes('systematic') ? ['1'] : ['1', '2'] } });
    return fakeResponse({ result: { 1: { uid: '1', title: 'Meta-analysis of HRV.', source: 'Sleep', pubdate: '2021 Jan', authors: [{ name: 'Lee A' }], pubtype: ['Meta-Analysis'] }, 2: { uid: '2', title: 'HRV study', source: 'J Med', pubdate: '2019', authors: [], pubtype: ['Journal Article'] } } });
  } });
  const evidence = await pubmed.evidence('"heart rate variability"');
  assert.equal(evidence.total, 40);
  assert.equal(evidence.highQuality, 2);
  assert.deepEqual(evidence.studies.map(study => [study.pmid, study.highQuality, study.title]), [['1', true, 'Meta-analysis of HRV'], ['2', false, 'HRV study']]);
  assert.ok(urls.every(url => url.startsWith('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/')));
});

const evidence = { query: 'q', total: 40, highQuality: 2, studies: [{ pmid: '11', title: 'Trial', journal: 'Sleep', year: '2020', authors: ['Lee A'], types: ['Randomized Controlled Trial'], url: 'https://pubmed.ncbi.nlm.nih.gov/11/', highQuality: true }] };
const pubmed = { evidence: async () => evidence, abstracts: async () => ({ 11: 'Abstract.' }) };

test('LLM ratings may only cite retrieved PMIDs, and failures fall back to rules', async () => {
  const replies = [
    { claims: [{ text: 'Improves deep sleep.', kind: 'effect', query: '"slow-wave sleep"' }] },
    { rating: 'weak', reason: 'Small trials only.', citations: ['11', '99999'], rewrite: 'May support deep sleep.' },
  ];
  const llm = createLlm({ apiKey: 'test', fetchImpl: async () => fakeResponse({ choices: [{ message: { content: '```json\n' + JSON.stringify(replies.shift()) + '\n```' } }] }) });
  const { mode, results } = await checkClaims({ source: { text: 'x' }, pubmed, llm });
  assert.equal(mode, 'llm');
  assert.deepEqual(results[0].citations, ['11']);
  assert.equal(results[0].rewrite, 'May support deep sleep.');

  const broken = createLlm({ apiKey: 'test', fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'no credit' } }) }) });
  const logs = [];
  const fallback = await checkClaims({ source: { text: 'Our ring is clinically proven to improve deep sleep by 30%.' }, pubmed, llm: broken, log: line => logs.push(line) });
  assert.equal(fallback.mode, 'rules');
  assert.equal(fallback.results[0].rating, 'weak');
  assert.ok(logs.some(line => line.includes('no credit')));
  assert.equal(createLlm({ apiKey: '' }), null);
});

test('memo lists every claim with rating, citations, safer wording and the expert placeholder', () => {
  const results = [
    { text: 'Improves deep sleep by 30%.', rating: 'weak', reason: 'Small trials.', flags: [], citations: [], rewrite: 'May support deep sleep.', evidence },
    { text: 'Tracks heart rate.', rating: 'supported', reason: 'Validated.', flags: [], citations: [], rewrite: '', evidence },
  ];
  const memo = renderMemo({ source: { url: 'https://acme.example', title: 'Acme' }, company: 'Acme', results, mode: 'rules', date: new Date('2026-12-04') });
  assert.match(memo, /# Health claim review: Acme/);
  assert.match(memo, /2 claims|Claims found:\*\* 2: 1 supported, 1 weak, 0 unsupported/);
  assert.match(memo, /\[PMID 11\]\(https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/11\/\)/);
  assert.match(memo, /\*\*Safer wording:\*\* “May support deep sleep\.”/);
  assert.equal(memo.match(/Safer wording/g).length, 1);
  assert.match(memo, /\[Expert name, credential\]/);
  assert.match(memo, /not legal, medical or regulatory advice/);
});
