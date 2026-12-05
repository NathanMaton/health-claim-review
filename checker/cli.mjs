#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fetchSource, htmlToText } from './fetch-source.mjs';
import { createPubMed } from './pubmed.mjs';
import { createLlm } from './llm.mjs';
import { checkClaims } from './check.mjs';
import { renderMemo } from './memo.mjs';

const usage = `Usage: npm run check -- (--url <url> [--url <url>...] | --file <path> | --text "<copy>") [options]

Options:
  --company <name>     Company name for the memo title
  --customers <text>   Who the company sells to
  --out <path>         Write the memo here (default: print to stdout)
  --json <path>        Also write the raw results as JSON
  --mode auto|llm|rules  auto uses the LLM when AI_GATEWAY_API_KEY is set (default auto)

Environment: AI_GATEWAY_API_KEY (optional LLM), CHECKER_MODEL, NCBI_API_KEY, NCBI_EMAIL`;

const { values } = parseArgs({ options: {
  url: { type: 'string', multiple: true }, file: { type: 'string' }, text: { type: 'string' },
  company: { type: 'string' }, customers: { type: 'string' }, out: { type: 'string' }, json: { type: 'string' },
  mode: { type: 'string', default: 'auto' }, help: { type: 'boolean' },
} });

if (values.help || (!values.url && !values.file && !values.text)) { console.log(usage); process.exit(values.help ? 0 : 1); }
const log = message => console.error(message);

let source;
if (values.url) {
  const pages = [];
  for (const url of values.url) pages.push(await fetchSource(url));
  source = { url: pages.map(page => page.url).join(', '), title: pages[0].title, text: pages.map(page => page.text).join('\n') };
} else if (values.file) {
  const raw = await readFile(values.file, 'utf8');
  source = { url: '', title: values.file, ...( /\.html?$/i.test(values.file) ? htmlToText(raw) : { text: raw }) };
} else {
  source = { url: '', title: 'Provided text', text: values.text };
}

let llm = null;
if (values.mode !== 'rules') {
  llm = createLlm();
  if (!llm && values.mode === 'llm') { log('Set AI_GATEWAY_API_KEY to use --mode llm.'); process.exit(1); }
}

const { mode, results } = await checkClaims({ source, company: values.company, customers: values.customers, pubmed: createPubMed(), llm, log });
const memo = renderMemo({ source, company: values.company, customers: values.customers, results, mode, model: llm?.model });
if (values.out) { await writeFile(values.out, memo); log(`Memo written to ${values.out}`); } else console.log(memo);
if (values.json) await writeFile(values.json, JSON.stringify({ source: { url: source.url, title: source.title }, mode, results }, null, 2));
