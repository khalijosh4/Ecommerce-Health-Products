import crypto from 'node:crypto';
import { AwsClient } from 'aws4fetch';

/**
 * Small client for a PRIVATE Backblaze B2 bucket, through its S3-compatible API.
 * Visitors never talk to Backblaze: our server fetches the images and serves them.
 */
export function createBackblaze({ endpoint, bucket, keyId, applicationKey }) {
  const base = (/^https?:\/\//.test(endpoint) ? endpoint : `https://${endpoint}`).replace(/\/+$/, '');
  const region = /s3\.([a-z0-9-]+)\.backblazeb2\.com/.exec(base)?.[1] || 'us-east-1';
  const client = new AwsClient({ accessKeyId: keyId, secretAccessKey: applicationKey, service: 's3', region, retries: 2 });

  async function send(method, path, { body, headers = {}, okStatuses = [] } = {}) {
    const res = await client.fetch(`${base}/${bucket}${path}`, {
      method,
      body,
      headers: { ...headers, 'x-amz-content-sha256': crypto.createHash('sha256').update(body || '').digest('hex') },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok || okStatuses.includes(res.status)) return res;
    const text = await res.text().catch(() => '');
    const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1];
    throw new Error(`Backblaze ${method} failed: ${res.status}${code ? ` ${code}` : ''}`);
  }

  return {
    /** Throws when the bucket cannot be reached with these settings. */
    async check() {
      await send('GET', '?list-type=2&max-keys=1');
    },
    async put(key, body, contentType) {
      await send('PUT', `/${key}`, { body, headers: { 'content-type': contentType } });
    },
    async exists(key) {
      return (await send('HEAD', `/${key}`, { okStatuses: [404] })).status !== 404;
    },
    /** Returns a Buffer, or null when the file does not exist. */
    async get(key) {
      const res = await send('GET', `/${key}`, { okStatuses: [404] });
      if (res.status === 404) return null;
      return Buffer.from(await res.arrayBuffer());
    },
    /** Names the version, because a plain delete only hides the file and it keeps using storage. */
    async remove(key) {
      const head = await send('HEAD', `/${key}`, { okStatuses: [404] });
      if (head.status === 404) return;
      const version = head.headers.get('x-amz-version-id');
      await send('DELETE', `/${key}${version ? `?versionId=${encodeURIComponent(version)}` : ''}`);
    },
  };
}
