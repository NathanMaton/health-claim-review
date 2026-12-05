import { extractClaimsByRules, rateByRules, rewriteByRules, overreach, buildQuery } from './rules.mjs';

export async function checkClaims({ source, company, customers, pubmed, llm = null, log = () => {} }) {
  let mode = llm ? 'llm' : 'rules';
  let claims;
  if (llm) {
    try { claims = await llm.extractClaims(source.text, { company, customers }); }
    catch (error) { log(`LLM claim extraction failed (${error.message}); using rule-based mode.`); mode = 'rules'; }
  }
  if (!claims) claims = extractClaimsByRules(source.text);
  log(`Found ${claims.length} claims (${mode} mode).`);
  const results = [];
  for (const [index, claim] of claims.entries()) {
    log(`[${index + 1}/${claims.length}] ${claim.text.slice(0, 80)}`);
    let evidence = await pubmed.evidence(claim.query || buildQuery(claim.text));
    if (!evidence.total && mode === 'llm') {
      const fallback = buildQuery(claim.text, claim.kind);
      if (fallback && fallback !== evidence.query) evidence = await pubmed.evidence(fallback);
    }
    const rules = rateByRules(claim, evidence);
    let rated = { ...rules, citations: [], rewrite: rules.rating === 'supported' ? '' : rewriteByRules(claim.text) };
    if (mode === 'llm') {
      try {
        const abstracts = await pubmed.abstracts(evidence.studies.map(study => study.pmid));
        const judged = await llm.rateClaim(claim, evidence, abstracts);
        rated = { ...judged, flags: overreach(claim.text), rewrite: judged.rating === 'supported' ? '' : judged.rewrite || rewriteByRules(claim.text) };
      } catch (error) {
        log(`LLM rating failed (${error.message}); kept the rule-based rating for this claim.`);
      }
    }
    results.push({ ...claim, evidence, ...rated });
  }
  return { mode, results };
}
