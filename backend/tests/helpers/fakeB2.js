// In-memory stand-in for a Backblaze bucket: checks the v4 signature and keeps versions.
import crypto from 'node:crypto';
import http from 'node:http';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

export async function startFakeB2({ bucket, keyId, secret, port = 0 }) {
  const files = new Map(); // key -> [{ id, body, type, hidden }]
  let nextId = 1;

  function signatureOk(req, body) {
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d+)\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=(\w+)$/.exec(req.headers.authorization || '');
    if (!m || m[1] !== keyId || req.headers['x-amz-content-sha256'] !== sha(body)) return false;
    const [, , day, region, signed, signature] = m;
    const url = new URL(req.url, 'http://x');
    const qs = [...url.searchParams].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join('&');
    const headers = signed.split(';').map((h) => `${h}:${req.headers[h]}\n`).join('');
    const canonical = [req.method, url.pathname, qs, headers, signed, sha(body)].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], `${day}/${region}/s3/aws4_request`, sha(canonical)].join('\n');
    const key = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), 's3'), 'aws4_request');
    return hmac(key, toSign).toString('hex') === signature;
  }

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const end = (status, data, headers = {}) => res.writeHead(status, headers).end(data);
    if (!signatureOk(req, body)) return end(403, '<Error><Code>SignatureDoesNotMatch</Code></Error>');
    const url = new URL(req.url, 'http://x');
    const [, name, ...rest] = url.pathname.split('/');
    if (name !== bucket) return end(404, '<Error><Code>NoSuchBucket</Code></Error>');
    const key = rest.join('/');
    if (!key) return end(200, '<ListBucketResult/>');
    const versions = files.get(key) || [];
    const current = versions.at(-1);
    if (req.method === 'PUT') {
      const id = `v${nextId++}`;
      files.set(key, [...versions, { id, body, type: req.headers['content-type'] }]);
      return end(200, '', { 'x-amz-version-id': id });
    }
    if (req.method === 'DELETE') {
      const id = url.searchParams.get('versionId');
      const left = id ? versions.filter((v) => v.id !== id) : [...versions, { id: `v${nextId++}`, hidden: true }];
      if (left.length) files.set(key, left);
      else files.delete(key);
      return end(204);
    }
    if (!current || current.hidden) return end(404, '<Error><Code>NoSuchKey</Code></Error>');
    return end(200, req.method === 'HEAD' ? undefined : current.body, { 'content-type': current.type, 'x-amz-version-id': current.id });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { files, endpoint: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
