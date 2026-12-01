import { describe, it, expect } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import { claimLoopback } from '../setup-loopback.js';

/** Guards test/setup-loopback.ts: a supertest request must reach the app under test. */

function listenOn(server: Server, ...args: unknown[]): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', () => resolve(server.address() as AddressInfo));
    (server.listen as (...a: unknown[]) => Server)(...args);
  });
}

function get(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    import('node:http').then(({ get: httpGet }) =>
      httpGet(`http://127.0.0.1:${port}/`, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve(body));
      }).on('error', reject),
    );
  });
}

describe('test-server loopback (setup-loopback.ts)', () => {
  it('supertest reaches the app under test', async () => {
    const app = express();
    app.get('/whoami', (_req, res) => res.json({ me: 'ship-log-test' }));
    for (let i = 0; i < 20; i++) {
      const res = await request(app).get('/whoami');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ me: 'ship-log-test' });
    }
  });

  it('moves a test server off a port another program holds on 127.0.0.1', async (ctx) => {
    // The squatter: another program's listener on 127.0.0.1:<port>.
    const squatter = createServer((_q, r) => r.end('squatter'));
    const { port } = await listenOn(squatter, 0, '127.0.0.1');
    // The test server, bound the way supertest binds it (no host, so `::`).
    const ours = createServer((_q, r) => r.end('ours'));
    try {
      await listenOn(ours, port);
    } catch {
      // Linux refuses this double bind, so the collision cannot happen there.
      squatter.close();
      ctx.skip();
      return;
    }
    try {
      expect(await get(port)).toBe('squatter'); // the bug, reproduced
      const fixed = await claimLoopback(ours, 'squatter-test');
      expect(fixed).not.toBe(port);
      expect(await get(fixed)).toBe('ours');
    } finally {
      ours.close();
      squatter.close();
    }
  });
});
