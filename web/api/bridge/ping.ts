import type { IncomingMessage, ServerResponse } from 'node:http';
import { setCorsHeaders } from '../_shared.js';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      version: '0.4.4',
      protocol: 1,
      browser: 'chromium',
      capabilities: ['yt', 'lyrics'],
    }),
  );
}
