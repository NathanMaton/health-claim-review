const labels = { supported: 'Supported', weak: 'Weak', unsupported: 'Unsupported' };

function cite(study) {
  const authors = study.authors.length ? `${study.authors[0]}${study.authors.length > 1 ? ' et al.' : ''}. ` : '';
  const type = study.highQuality ? ` *(${study.types.find(t => /meta|systematic|randomized/i.test(t)) ?? 'review or trial'})*` : '';
  return `${authors}${study.title}. *${study.journal}*, ${study.year}. [PMID ${study.pmid}](${study.url})${type}`;
}

export function renderMemo({ source, company, customers, results, mode, model, date = new Date() }) {
  const counts = { supported: 0, weak: 0, unsupported: 0 };
  for (const result of results) counts[result.rating]++;
  const day = date.toISOString().slice(0, 10);
  const lines = [
    `# Health claim review: ${company || source.title || source.url}`,
    '',
    `**Draft for expert review.** Prepared ${day}. Reviewer: [Expert name, credential].`,
    '',
    `- **Source reviewed:** ${source.url ? `[${source.url}](${source.url})` : 'Provided text'}${source.title ? ` (${source.title})` : ''}`,
    customers ? `- **Customers:** ${customers}` : null,
    `- **Claims found:** ${results.length}: ${counts.supported} supported, ${counts.weak} weak, ${counts.unsupported} unsupported`,
    `- **Method:** each claim was searched in PubMed (NCBI E-utilities). Systematic reviews, meta-analyses and randomized controlled trials count as the strongest evidence. ${mode === 'llm' ? `Claims were extracted and rated with ${model}, citing only the PubMed records retrieved.` : 'Claims were extracted and rated with rule-based checks of the wording and the number and type of studies found.'} Ratings describe published research on the underlying effect or measurement, not tests of this company's product, unless a cited study names it.`,
    '',
    '## Summary',
    '',
    '| # | Claim | Rating |',
    '|---|---|---|',
    ...results.map((result, index) => `| ${index + 1} | ${result.text.replace(/\|/g, '\\|')} | ${labels[result.rating]} |`),
    '',
    '## Claims',
    '',
  ];
  results.forEach((result, index) => {
    const cited = result.citations?.length ? result.evidence.studies.filter(study => result.citations.includes(study.pmid)) : result.evidence.studies;
    lines.push(
      `### ${index + 1}. ${labels[result.rating]}`,
      '',
      `> ${result.text}`,
      '',
      `**Why:** ${result.reason}`,
      ...(result.flags?.length ? ['', `**Wording flags:** ${result.flags.join(' ')}`] : []),
      '',
      `**Evidence:** PubMed search \`${result.evidence.query}\` returned ${result.evidence.total} results, ${result.evidence.highQuality} of them systematic reviews, meta-analyses or randomized trials.`,
      '',
      ...(cited.length ? cited.map(study => `- ${cite(study)}`) : ['- No matching studies found.']),
      '',
    );
    if (result.rating !== 'supported' && result.rewrite) lines.push(`**Safer wording:** “${result.rewrite}”`, '');
  });
  lines.push(
    '## Reviewer sign-off',
    '',
    'I have reviewed the claims, ratings and citations above and edited them where my expertise differed from the draft.',
    '',
    '_____________________________  ',
    '[Expert name, credential]  ',
    'Date: __________',
    '',
    '---',
    '',
    '*This is an evidence review, not legal, medical or regulatory advice. For FDA or FTC questions, talk to a regulatory lawyer.*',
    '',
  );
  return lines.filter(line => line !== null).join('\n');
}
