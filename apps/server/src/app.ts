// The HTTP and WebSocket interface of the server.

import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';

import type { Db } from './db.ts';

/** The browser client is served by the Expo development server on the laptop. */
const WEB_ORIGINS = ['http://localhost:8081', 'http://127.0.0.1:8081'];

const BODY_LIMIT = 64 * 1024;
const PING_EVERY_MS = 25_000;

export async function buildApp(db: Db, options: { log: boolean } = { log: true }): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.log, bodyLimit: BODY_LIMIT });

  // Until the server has a certificate it speaks plain HTTP inside the hotspot network,
  // so the two headers that tell a browser to insist on HTTPS are left out.
  await app.register(helmet, {
    hsts: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  await app.register(cors, { origin: WEB_ORIGINS });
  await app.register(websocket);

  app.get('/health', async (_request, reply) => {
    try {
      db.prepare('SELECT 1').get();
    } catch {
      return reply.code(503).send({ error: { code: 'database_unavailable', message: 'The database does not answer.' } });
    }
    return { status: 'ok', time: Date.now() };
  });

  // For now the socket only answers a greeting and stays open, which is what the self-test
  // of the client needs. Authentication and the "changed" signal come with the next slices.
  app.get('/v1/ws', { websocket: true }, (socket) => {
    let answered = true;
    const timer = setInterval(() => {
      if (!answered) return socket.terminate();
      answered = false;
      socket.ping();
    }, PING_EVERY_MS);
    socket.on('pong', () => {
      answered = true;
    });
    socket.on('close', () => clearInterval(timer));
    socket.on('message', () => socket.send(JSON.stringify({ type: 'ready', time: Date.now() })));
  });

  return app;
}
