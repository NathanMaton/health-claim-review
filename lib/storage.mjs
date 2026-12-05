export async function saveLead(lead) {
  const { put } = await import('@vercel/blob');
  // PRIVATE Blob store connected to the Vercel project. SDK uses project OIDC
  // credentials, or BLOB_READ_WRITE_TOKEN outside Vercel. Never a public token.
  await put(`review-requests/${lead.createdAt.slice(0, 10)}/${lead.id}.json`, JSON.stringify(lead), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: false,
  });
}
