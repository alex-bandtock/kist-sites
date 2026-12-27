import { Hono } from 'hono';
import type { SiteStore } from '../db/index.js';

export function createHealthRoutes(deps: { store: SiteStore }) {
  const router = new Hono();

  router.get('/healthz', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ status: 'ok', service: 'kist-sites' }, 200);
  });

  router.get('/readyz', async (c) => {
    c.header('Cache-Control', 'no-store');
    const dbOk = await deps.store.ping();
    if (!dbOk) {
      return c.json({ status: 'degraded', db: false }, 503);
    }
    return c.json({ status: 'ready', db: true }, 200);
  });

  return router;
}
