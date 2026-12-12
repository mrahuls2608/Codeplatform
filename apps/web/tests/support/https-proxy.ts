/**
 * Test only: serves the web app over HTTPS, as Caddy does in production, so
 * WebKit keeps the Secure session cookie (WebKit on Linux drops it on plain
 * HTTP, even on localhost). Used by the nightly WebKit run.
 *
 * HTTPS_PROXY_PORT (default 3443) → http://127.0.0.1:WEB_PORT (default 3100),
 * with the certificate and key in TLS_CERT and TLS_KEY.
 */
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';

const target = Number(process.env.WEB_PORT ?? 3100);
const port = Number(process.env.HTTPS_PROXY_PORT ?? 3443);

createServer(
  { cert: readFileSync(process.env.TLS_CERT ?? ''), key: readFileSync(process.env.TLS_KEY ?? '') },
  (req, res) => {
    const upstream = request(
      {
        host: '127.0.0.1',
        port: target,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, 'x-forwarded-proto': 'https' },
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  },
).listen(port, '127.0.0.1');
