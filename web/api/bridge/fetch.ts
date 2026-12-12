import type { IncomingMessage, ServerResponse } from 'node:http';
import { isYouTubeHost, parseAllowedUrl, setCorsHeaders, YT_BROWSER_UA } from '../_shared.js';

type ReqWithBody = IncomingMessage & { body?: unknown };

async function readJsonBody(req: ReqWithBody): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') return req.body as Record<string, unknown>;
  if (typeof req.body === 'string') return JSON.parse(req.body) as Record<string, unknown>;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export default async function handler(req: ReqWithBody, res: ServerResponse): Promise<void> {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  try {
    const payload = await readJsonBody(req);
    const targetUrl = parseAllowedUrl(payload.url);
    if (!targetUrl) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Invalid or disallowed target URL' }));
      return;
    }

    const method = typeof payload.method === 'string' ? payload.method.toUpperCase() : 'GET';
    const outHeaders = new Headers();
    if (isYouTubeHost(targetUrl.hostname)) {
      outHeaders.set('Origin', 'https://music.youtube.com');
      outHeaders.set('Referer', 'https://music.youtube.com/');
      outHeaders.set('User-Agent', YT_BROWSER_UA);
    } else {
      outHeaders.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
    }

    if (payload.headers && typeof payload.headers === 'object') {
      for (const [k, v] of Object.entries(payload.headers as Record<string, unknown>)) {
        if (typeof v !== 'string') continue;
        const lower = k.toLowerCase();
        if (lower === 'origin' || lower === 'referer' || lower === 'host' || lower === 'content-length') continue;
        outHeaders.set(k, v);
      }
    }

    let body: BodyInit | undefined;
    if (typeof payload.body === 'string' && method !== 'GET' && method !== 'HEAD') {
      body = payload.bodyEncoding === 'base64' ? Buffer.from(payload.body, 'base64') : payload.body;
    }

    const upstream = await fetch(targetUrl.toString(), {
      method,
      headers: outHeaders,
      ...(body !== undefined ? { body } : {}),
      signal: AbortSignal.timeout(20_000),
    });

    const buf = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get('content-type') ?? '';
    const isText =
      contentType.includes('json') ||
      contentType.includes('text') ||
      contentType.includes('javascript') ||
      contentType.includes('xml');

    const respHeaders: Record<string, string> = {};
    upstream.headers.forEach((value, key) => {
      respHeaders[key.toLowerCase()] = value;
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(
      JSON.stringify({
        status: upstream.status,
        headers: respHeaders,
        url: upstream.url || targetUrl.toString(),
        bodyEncoding: isText ? 'text' : 'base64',
        body: isText ? buf.toString('utf8') : buf.toString('base64'),
      }),
    );
  } catch (error) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
}
