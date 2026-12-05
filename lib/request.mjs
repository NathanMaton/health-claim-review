import { randomUUID } from 'node:crypto';

const maxBytes = 4096;
const contactEmail = 'nathan@basalcapital.xyz';

function failure(request, message, status, headers = {}) {
  const common = { 'Cache-Control': 'no-store', ...headers };
  if (request.headers.get('accept')?.includes('application/json')) {
    return Response.json({ saved: false, error: message }, { status, headers: common });
  }
  // Only fixed server-authored messages are rendered, never submitted values.
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Request not sent</title><link rel="stylesheet" href="/styles.css"><main class="wrap simple-page"><h1>Let’s try that again.</h1><p>${message}</p><p>You haven’t been charged. <a href="/#request">Return to the request form</a> or email <a href="mailto:${contactEmail}">${contactEmail}</a>.</p></main></html>`, {
    status, headers: { ...common, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function normalizeLink(value) {
  const raw = value.trim();
  if (!raw || raw.length > 500 || /\s/.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

export async function handleRequest(request, { saveLead }) {
  if (request.method !== 'POST') return failure(request, 'Please submit the request form.', 405, { Allow: 'POST' });
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return failure(request, 'Please submit from this website.', 403);
  if (request.headers.get('sec-fetch-site') === 'cross-site') return failure(request, 'Please submit from this website.', 403);
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
    return failure(request, 'Please use the request form.', 415);
  }
  if (Number(request.headers.get('content-length')) > maxBytes) return failure(request, 'Your request is too large.', 413);
  let body;
  try { body = await request.text(); } catch { return failure(request, 'Your request could not be read. Please try again.', 400); }
  if (Buffer.byteLength(body) > maxBytes) return failure(request, 'Your request is too large.', 413);
  const data = new URLSearchParams(body);
  if (data.get('website')?.trim()) return failure(request, 'Your request could not be accepted. Please email us directly.', 400);
  for (const field of ['name', 'email', 'link']) {
    if (data.getAll(field).length !== 1) return failure(request, 'Please complete each field once.', 400);
  }
  if (data.getAll('customers').length > 1) return failure(request, 'Please complete each field once.', 400);
  const name = data.get('name').trim();
  const email = data.get('email').trim();
  const link = normalizeLink(data.get('link'));
  const customers = (data.get('customers') ?? '').trim();
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) return failure(request, 'Please enter your name.', 400);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failure(request, 'Please enter a valid email address.', 400);
  if (!link) return failure(request, 'Please enter a link to your website or deck.', 400);
  if (customers.length > 500) return failure(request, 'Please keep the note about your customers under 500 characters.', 400);
  const id = randomUUID();
  const lead = { id, createdAt: new Date().toISOString(), name, email, link, customers, offer: 'Expert-signed health claim review', priceUSD: 500 };
  try {
    await saveLead(lead);
  } catch {
    // Do not log submitted personal details or storage credentials.
    return failure(request, 'Your request could not be saved. Please try again or email us directly.', 503);
  }
  if (request.headers.get('accept')?.includes('application/json')) {
    return Response.json({ saved: true, id }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(null, { status: 303, headers: { Location: '/thank-you.html', 'Cache-Control': 'no-store' } });
}
