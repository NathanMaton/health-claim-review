const base = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
export const highQualityFilter = '(systematic[sb] OR meta-analysis[pt] OR randomized controlled trial[pt])';

const sleep = ms => new Promise(done => setTimeout(done, ms));

export function createPubMed({ fetchImpl = fetch, apiKey = process.env.NCBI_API_KEY, email = process.env.NCBI_EMAIL, delayMs } = {}) {
  const wait = delayMs ?? (apiKey ? 110 : 360);
  let last = 0;
  async function call(endpoint, params) {
    const pause = last + wait - Date.now();
    if (pause > 0) await sleep(pause);
    last = Date.now();
    const query = new URLSearchParams({ db: 'pubmed', tool: 'health-claim-review', ...params });
    if (apiKey) query.set('api_key', apiKey);
    if (email) query.set('email', email);
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetchImpl(`${base}/${endpoint}?${query}`);
      if (response.ok) return endpoint === 'efetch.fcgi' ? response.text() : response.json();
      if (response.status !== 429 && response.status < 500) throw new Error(`PubMed ${endpoint} failed: HTTP ${response.status}`);
      await sleep(1000 * (attempt + 1));
    }
    throw new Error(`PubMed ${endpoint} failed after retries`);
  }

  async function search(term, { retmax = 5 } = {}) {
    const data = await call('esearch.fcgi', { term, retmode: 'json', retmax: String(retmax), sort: 'relevance' });
    return { count: Number(data.esearchresult?.count ?? 0), ids: data.esearchresult?.idlist ?? [] };
  }

  async function summaries(ids) {
    if (!ids.length) return [];
    const data = await call('esummary.fcgi', { id: ids.join(','), retmode: 'json' });
    return ids.map(id => data.result?.[id]).filter(Boolean).map(item => ({
      pmid: item.uid,
      title: (item.title ?? '').replace(/\.$/, ''),
      journal: item.source ?? '',
      year: (item.pubdate ?? '').slice(0, 4),
      authors: (item.authors ?? []).slice(0, 3).map(author => author.name),
      types: item.pubtype ?? [],
      url: `https://pubmed.ncbi.nlm.nih.gov/${item.uid}/`,
    }));
  }

  async function abstracts(ids) {
    if (!ids.length) return {};
    const xml = await call('efetch.fcgi', { id: ids.join(','), rettype: 'abstract', retmode: 'xml' });
    const result = {};
    for (const article of xml.split('</PubmedArticle>')) {
      const pmid = article.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1];
      if (!pmid) continue;
      result[pmid] = [...article.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)]
        .map(match => match[1].replace(/<[^>]+>/g, '')).join(' ').slice(0, 1800);
    }
    return result;
  }

  async function evidence(term, { retmax = 4 } = {}) {
    const [all, strong] = [await search(term, { retmax }), await search(`(${term}) AND ${highQualityFilter}`, { retmax })];
    const ids = [...new Set([...strong.ids, ...all.ids])].slice(0, retmax + 1);
    const studies = await summaries(ids);
    for (const study of studies) study.highQuality = strong.ids.includes(study.pmid);
    return { query: term, total: all.count, highQuality: strong.count, studies };
  }

  return { search, summaries, abstracts, evidence };
}
