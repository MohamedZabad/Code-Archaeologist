import './env.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { api } from './routes/api.js';

const app = express();
const prod = process.env.NODE_ENV === 'production';
const here = path.dirname(fileURLToPath(import.meta.url));

// Only trust X-Forwarded-* when told a proxy sits in front, otherwise anyone could spoof their IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.disable('x-powered-by');
app.set('query parser', 'simple');

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        styleSrcAttr: ["'unsafe-inline'"],
        fontSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://avatars.githubusercontent.com'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'", 'https://github.com'],
        // Only force https when the public address is https, so a local production build still loads.
        upgradeInsecureRequests: process.env.PUBLIC_URL?.startsWith('https://') ? [] : null,
      },
    },
  }),
);
app.use(express.json({ limit: '10kb' }));

const start = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many analyses started from this address. Wait a few minutes and try again.' } });
const read = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Slow down a little.' } });
app.use('/api/analyses', (req, res, next) => (req.method === 'POST' ? start(req, res, next) : read(req, res, next)));
app.use('/api', read);
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.use('/api', api);
app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found.' }));

if (prod) {
  const dist = path.resolve(here, '../../client/dist');
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err instanceof Error ? err.message : err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const port = Number(process.env.PORT ?? 4000);
const server = app.listen(port, () => {
  console.log(`Code Archaeologist API on :${port}`);
  console.log(`GitHub sign-in: ${process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET ? 'configured' : 'not configured (URL and ZIP still work)'}`);
});
server.headersTimeout = 20_000;
server.requestTimeout = 120_000;
