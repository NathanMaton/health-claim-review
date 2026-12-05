import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../lib/request.mjs';

function request(fields = {}, { headers = {}, method = 'POST', body } = {}) {
  return new Request('https://example.com/api/request', {
    method,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', Origin: 'https://example.com', ...headers },
    ...(!['GET', 'HEAD'].includes(method) ? { body: body ?? new URLSearchParams({ name: ' Alex Morgan ', email: 'alex+test@example.com', link: 'acme-health.example/sleep', customers: 'Sleep clinics', website: '', ...fields }).toString() } : {}),
  });
}

test('valid submissions are written durably before confirmation, with links normalized', async () => {
  const links = [
    ['acme-health.example/sleep', 'https://acme-health.example/sleep'],
    ['https://docs.google.com/presentation/d/abc/edit', 'https://docs.google.com/presentation/d/abc/edit'],
    ['http://acme.example', 'http://acme.example/'],
  ];
  for (const [link, expected] of links) {
    let saved;
    const response = await handleRequest(request({ link }), { saveLead: async lead => { saved = lead; } });
    assert.equal(response.status, 201);
    const confirmation = await response.json();
    assert.equal(confirmation.saved, true);
    assert.equal(saved.name, 'Alex Morgan');
    assert.equal(saved.email, 'alex+test@example.com');
    assert.equal(saved.link, expected);
    assert.equal(saved.customers, 'Sleep clinics');
    assert.equal(saved.priceUSD, 500);
    assert.equal(saved.id, confirmation.id);
    assert.ok(Number.isFinite(Date.parse(saved.createdAt)));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('does not confirm a pending or failed storage write', async () => {
  let resolve;
  let confirmed = false;
  const pending = handleRequest(request(), { saveLead: () => new Promise(done => { resolve = done; }) }).then(response => { confirmed = true; return response; });
  await new Promise(done => setImmediate(done));
  assert.equal(confirmed, false);
  resolve();
  assert.equal((await pending).status, 201);
  const failed = await handleRequest(request(), { saveLead: async () => { throw new Error('storage unavailable'); } });
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).saved, false);
});

test('native HTML submissions redirect with 303 only after persistence', async () => {
  let saved = false;
  const response = await handleRequest(request({}, { headers: { Accept: 'text/html' } }), { saveLead: async () => { saved = true; } });
  assert.equal(saved, true);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/thank-you.html');
  const failed = await handleRequest(request({}, { headers: { Accept: 'text/html' } }), { saveLead: async () => { throw new Error(); } });
  assert.equal(failed.status, 503);
  assert.match(failed.headers.get('content-type'), /text\/html/);
  assert.match(await failed.text(), /Return to the request form/);
});

test('invalid input and honeypot never reach storage', async () => {
  const cases = [
    { name: '' }, { name: ' '.repeat(10) }, { name: 'a'.repeat(121) }, { name: 'line\nbreak' },
    { email: '' }, { email: 'bad-email' }, { email: 'x'.repeat(255) + '@example.com' },
    { link: '' }, { link: 'not a link' }, { link: 'javascript:alert(1)' }, { link: 'ftp://acme.example' }, { link: 'localhost' },
    { link: 'x'.repeat(501) + '.com' }, { customers: 'x'.repeat(501) }, { website: 'spam.invalid' },
  ];
  for (const fields of cases) {
    let called = false;
    const response = await handleRequest(request(fields), { saveLead: async () => { called = true; } });
    assert.equal(response.status, 400, JSON.stringify(fields));
    assert.equal(called, false);
  }
});

test('rejects cross-site writes, duplicate fields, large bodies and unsupported methods/content types', async () => {
  const cases = [
    [request({}, { headers: { Origin: 'https://evil.example' } }), 403],
    [request({}, { headers: { 'sec-fetch-site': 'cross-site' } }), 403],
    [request({}, { body: 'name=A&name=B&email=a%40example.com&link=acme.example' }), 400],
    [request({}, { body: 'name=A&email=a%40example.com&link=acme.example&customers=a&customers=b' }), 400],
    [request({}, { body: 'name=A&email=a%40example.com' }), 400],
    [request({}, { body: 'x'.repeat(4097) }), 413],
    [request({}, { headers: { 'Content-Length': '4097' } }), 413],
    [request({}, { method: 'GET' }), 405],
    [request({}, { headers: { 'Content-Type': 'application/json' } }), 415],
  ];
  for (const [req, status] of cases) {
    let called = false;
    const response = await handleRequest(req, { saveLead: async () => { called = true; } });
    assert.equal(response.status, status);
    assert.equal(called, false);
  }
});

test('optional customers note can be omitted', async () => {
  let saved;
  const response = await handleRequest(request({}, { body: 'name=A&email=a%40example.com&link=acme.example' }), { saveLead: async lead => { saved = lead; } });
  assert.equal(response.status, 201);
  assert.equal(saved.customers, '');
});
