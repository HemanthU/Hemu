import type { IncomingMessage, ServerResponse } from 'node:http';
import { isYouTubeHost, parseAllowedUrl, setCorsHeaders, YT_BROWSER_UA } from './_shared.js';

async function readRawBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const reqUrl = new URL(req.url ?? '/', 'https://proxy.local');
    const targetUrl = parseAllowedUrl(reqUrl.searchParams.get('url'));
    if (!targetUrl) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Invalid or disallowed target URL');
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    const outHeaders = new Headers();
    if (isYouTubeHost(targetUrl.hostname)) {
      outHeaders.set('Origin', 'https://music.youtube.com');
      outHeaders.set('Referer', 'https://music.youtube.com/');
      outHeaders.set('User-Agent', YT_BROWSER_UA);
    }

    const contentType = req.headers['content-type'];
    if (typeof contentType === 'string') outHeaders.set('Content-Type', contentType);
    const range = req.headers['range'];
    if (typeof range === 'string') outHeaders.set('Range', range);

    const body = await readRawBody(req);
    const upstream = await fetch(targetUrl.toString(), {
      method,
      headers: outHeaders,
      ...(body !== undefined ? { body: new Uint8Array(body) } : {}),
      signal: AbortSignal.timeout(25_000),
    });

    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (method === 'HEAD') {
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.end();
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Length', String(buf.length));
    res.end(buf);
  } catch (error) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(`Proxy error: ${error instanceof Error ? error.message : String(error)}`);
  }
}
