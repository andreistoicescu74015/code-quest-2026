// The HTTP and WebSocket interface of the server.

import { SocketAuth } from '@cq/protocol';
import type { SocketMessage } from '@cq/protocol';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import { recordRequests } from './audit.ts';
import { Challenges, tokenHash } from './auth.ts';
import { accountOfSession } from './db.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { Hub } from './realtime.ts';
import { accountRoutes } from './routes/accounts.ts';
import { authRoutes } from './routes/auth.ts';
import { groupRoutes } from './routes/groups.ts';
import { taskRoutes } from './routes/tasks.ts';

/** The browser client is served by the Expo development server on the laptop. */
const WEB_ORIGINS = ['http://localhost:8081', 'http://127.0.0.1:8081'];

/** The limit for every route but the two that take an event, which set their own in routes/tasks.ts. */
const BODY_LIMIT = 64 * 1024;
const PING_EVERY_MS = 25_000;
const AUTHENTICATE_WITHIN_MS = 5_000;
/** The only message a client sends on the socket is its session token, about 70 bytes. */
const SOCKET_MESSAGE_LIMIT = 1024;
/** The close code for a socket without an open session. Codes from 4000 to 4999 are left to applications, and this one follows HTTP 401. */
const NO_SESSION = 4401;
/**
 * The close code for a socket that presented nothing in time. It follows HTTP 408. Unlike NO_SESSION it says
 * nothing against the session, so a client that was only slow, a phone busy verifying signatures, connects again.
 */
const TOO_SLOW = 4408;

/** The hash of the session token that the first message of a socket carries, when it is an auth message. */
function sessionIn(message: string): Buffer | undefined {
  try {
    return tokenHash(SocketAuth.parse(JSON.parse(message)).token);
  } catch {
    return undefined;
  }
}

export async function buildApp(db: Db, auditKey: Buffer, options: { log: boolean } = { log: true }): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.log, bodyLimit: BODY_LIMIT });

  // Every route declares the schema of its request and of its answers. The same schemas
  // validate what comes in, shape what goes out and produce the API documentation.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // The audit log is set up before anything that can refuse a request, so that it records those refusals too.
  recordRequests(app, db, auditKey);

  // Until the server has a certificate it speaks plain HTTP inside the hotspot network,
  // so the two headers that tell a browser to insist on HTTPS are left out.
  await app.register(helmet, {
    hsts: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  // The plugin lets a browser send GET, HEAD and POST unless it is told more. A roster is replaced with a PUT.
  await app.register(cors, { origin: WEB_ORIGINS, methods: ['GET', 'HEAD', 'POST', 'PUT'] });
  await app.register(websocket, { options: { maxPayload: SOCKET_MESSAGE_LIMIT } });
  await app.register(swagger, {
    openapi: { info: { title: 'Code Quest 2026 API', version: '0.1.0' } },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  // Every refusal has the same shape, whatever caused it.
  app.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, request, reply) => {
    if (error instanceof ApiError) return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    if (error.validation) return reply.code(422).send({ error: { code: 'invalid_input', message: error.message } });
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: { code: 'invalid_request', message: error.message } });
    request.log.error(error);
    return reply.code(500).send({ error: { code: 'internal', message: 'The server could not handle the request.' } });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'There is no such route.' } }));

  app.get('/health', { schema: { hide: true } }, async (_request, reply) => {
    try {
      db.prepare('SELECT 1').get();
    } catch {
      return reply.code(503).send({ error: { code: 'database_unavailable', message: 'The database does not answer.' } });
    }
    return { status: 'ok', time: Date.now() };
  });

  const hub = new Hub();
  authRoutes(app, db, new Challenges());
  accountRoutes(app, db);
  groupRoutes(app, db);
  taskRoutes(app, db, hub);

  // The real-time channel. A socket presents its session in its first message and from then on
  // only listens: the hub tells it when its account has something new to synchronize.
  app.get('/v1/ws', { websocket: true, schema: { hide: true } }, (socket) => {
    let session: { accountId: string; hash: Buffer } | undefined;
    let answered = true;

    const deadline = setTimeout(() => {
      if (!session) socket.close(TOO_SLOW);
    }, AUTHENTICATE_WITHIN_MS);
    const ping = setInterval(() => {
      // A logout or an expiry ends the session without touching its socket, so every ping also checks that the session is still open.
      if (session && !accountOfSession(db, session.hash, Date.now())) return socket.close(NO_SESSION);
      if (!answered) return socket.terminate();
      answered = false;
      socket.ping();
    }, PING_EVERY_MS);

    socket.on('pong', () => {
      answered = true;
    });
    socket.on('close', () => {
      clearTimeout(deadline);
      clearInterval(ping);
      if (session) hub.remove(session.accountId, socket);
    });
    // Only the first message is read: the channel carries signals from the server and nothing else.
    socket.once('message', (data) => {
      const hash = sessionIn(data.toString());
      const account = hash && accountOfSession(db, hash, Date.now());
      if (!hash || !account) return socket.close(NO_SESSION);
      session = { accountId: account.id, hash };
      socket.send(JSON.stringify({ type: 'ready' } satisfies SocketMessage));
      hub.add(account.id, socket);
    });
  });

  return app;
}
