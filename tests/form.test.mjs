import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const script = await readFile(new URL('../public/form.js', import.meta.url), 'utf8');

function browser(fetch) {
  let submit;
  const button = { disabled: false };
  const status = { textContent: '' };
  const navigation = [];
  const form = {
    action: 'https://example.com/api/request',
    addEventListener(name, callback) { assert.equal(name, 'submit'); submit = callback; },
    querySelector() { return button; },
  };
  vm.runInNewContext(script, {
    document: { getElementById: id => id === 'review-form' ? form : status },
    fetch,
    FormData: class { *[Symbol.iterator]() {
      yield ['website', ''];
      yield ['name', 'Alex & Morgan'];
      yield ['email', 'alex+review@example.com'];
      yield ['link', 'https://acme-health.example/sleep'];
      yield ['customers', 'Sleep clinics'];
    } },
    URLSearchParams,
    window: { location: { assign: path => navigation.push(path) } },
  });
  return { button, status, navigation, submit: () => submit({ preventDefault() {} }) };
}

test('submits all request details URL-encoded and confirms only after the server accepts', async () => {
  let request;
  const page = browser(async (url, options) => { request = { url, ...options }; return { ok: true, json: async () => ({ saved: true }) }; });
  await page.submit();
  assert.equal(request.url, 'https://example.com/api/request');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['Content-Type'], 'application/x-www-form-urlencoded');
  const data = new URLSearchParams(request.body);
  assert.equal(data.get('name'), 'Alex & Morgan');
  assert.equal(data.get('email'), 'alex+review@example.com');
  assert.equal(data.get('link'), 'https://acme-health.example/sleep');
  assert.equal(data.get('customers'), 'Sleep clinics');
  assert.deepEqual(page.navigation, ['/thank-you.html']);
});

for (const statusCode of [400, 404, 429, 500]) {
  test(`does not show confirmation for HTTP ${statusCode}; allows retry`, async () => {
    const page = browser(async () => ({ ok: false, status: statusCode }));
    await page.submit();
    assert.deepEqual(page.navigation, []);
    assert.equal(page.button.disabled, false);
    assert.match(page.status.textContent, /could not be sent/);
  });
}

test('shows the server validation message for HTTP 400', async () => {
  const page = browser(async () => ({ ok: false, status: 400, json: async () => ({ saved: false, error: 'Please enter a link to your website or deck.' }) }));
  await page.submit();
  assert.deepEqual(page.navigation, []);
  assert.equal(page.button.disabled, false);
  assert.equal(page.status.textContent, 'Please enter a link to your website or deck.');
});

test('network failures preserve a visible fallback and allow retry', async () => {
  let fail = true;
  const page = browser(async () => { if (fail) throw new TypeError('offline'); return { ok: true, json: async () => ({ saved: true }) }; });
  await page.submit();
  assert.deepEqual(page.navigation, []);
  assert.match(page.status.textContent, /nathan@basalcapital.xyz/);
  fail = false;
  await page.submit();
  assert.deepEqual(page.navigation, ['/thank-you.html']);
});

test('duplicate clicks cannot create parallel submissions', async () => {
  let resolve;
  let requests = 0;
  const page = browser(() => { requests++; return new Promise(done => { resolve = done; }); });
  const first = page.submit();
  assert.equal(page.button.disabled, true);
  await page.submit();
  assert.equal(requests, 1);
  resolve({ ok: true, json: async () => ({ saved: true }) });
  await first;
  assert.deepEqual(page.navigation, ['/thank-you.html']);
});

test('native form submits directly to Vercel endpoint without JavaScript', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const form = html.match(/<form\b[^>]*>([\s\S]*?)<\/form>/)[0];
  assert.match(form, /name="review-requests"/);
  assert.match(form, /method="POST"/);
  assert.match(form, /action="\/api\/request"/);
  assert.match(form, /name="website"/);
  for (const name of ['name', 'email', 'link']) {
    assert.match(form, new RegExp(`<input[^>]*name="${name}"[^>]*required`));
  }
  assert.match(form, /<textarea[^>]*name="customers"/);
  assert.doesNotMatch(form, /<textarea[^>]*name="customers"[^>]*required/);
});

test('an HTTP 200 without explicit saved confirmation never displays success', async () => {
  for (const result of [{ saved: false }, {}]) {
    const page = browser(async () => ({ ok: true, json: async () => result }));
    await page.submit();
    assert.deepEqual(page.navigation, []);
    assert.equal(page.button.disabled, false);
  }
  const page = browser(async () => ({ ok: true, json: async () => { throw new SyntaxError('HTML response'); } }));
  await page.submit();
  assert.deepEqual(page.navigation, []);
});
