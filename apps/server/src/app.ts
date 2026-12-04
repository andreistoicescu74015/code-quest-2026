// The HTTP and WebSocket interface of the server.

import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import { Challenges } from './auth.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { accountRoutes } from './routes/accounts.ts';
import { authRoutes } from './routes/auth.ts';
import { taskRoutes } from './routes/tasks.ts';

/** The browser client is served by the Expo development server on the laptop. */
const WEB_ORIGINS = ['http://localhost:8081', 'http://127.0.0.1:8081'];

const BODY_LIMIT = 64 * 1024;
const PING_EVERY_MS = 25_000;

export async function buildApp(db: Db, options: { log: boolean } = { log: true }): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.log, bodyLimit: BODY_LIMIT });

  // Every route declares the schema of its request and of its answers. The same schemas
  // validate what comes in, shape what goes out and produce the API documentation.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Until the server has a certificate it speaks plain HTTP inside the hotspot network,
  // so the two headers that tell a browser to insist on HTTPS are left out.
  await app.register(helmet, {
    hsts: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  await app.register(cors, { origin: WEB_ORIGINS });
  await app.register(websocket);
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

  authRoutes(app, db, new Challenges());
  accountRoutes(app, db);
  taskRoutes(app, db);

  // For now the socket only answers a greeting and stays open, which is what the self-test
  // of the client needs. Authentication and the "changed" signal come with the next slices.
  app.get('/v1/ws', { websocket: true, schema: { hide: true } }, (socket) => {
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
