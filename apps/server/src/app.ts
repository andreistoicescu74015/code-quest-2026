// The HTTP and WebSocket interface of the server.

import { SocketAuth } from '@cq/protocol';
import type { SocketMessage } from '@cq/protocol';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import { recordRequests } from './audit.ts';
import { accountOfBearer, Challenges, tokenHash } from './auth.ts';
import { accountOfSession } from './db.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { Hub } from './realtime.ts';
import { accountRoutes } from './routes/accounts.ts';
import { authRoutes } from './routes/auth.ts';
import { groupRoutes } from './routes/groups.ts';
import { taskRoutes } from './routes/tasks.ts';

/** Where the browser client comes from unless the server is told otherwise: the Expo development server on the laptop. */
const WEB_ORIGINS = ['http://localhost:8081', 'http://127.0.0.1:8081'];

/**
 * The routes that a caller without a session can make expensive: a registration and a login each end in one scrypt computation,
 * and a challenge is what a login starts from. The three are counted together, for the address they come from.
 */
const AUTH_ROUTES = new Set(['/v1/auth/register', '/v1/auth/challenge', '/v1/auth/login']);
/**
 * The requests that one caller may send in one window: to the three routes above together, and to all the others together.
 * The first number holds scrypt back, not password guessing, which the signature of the device already stops. It leaves room
 * for the accounts of a demo that register and log in from behind one address.
 */
const LIMITS = { auth: 60, other: 300, windowMs: 60_000 };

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

/**
 * Whose count a request adds to. The token of an open session has a count of its own, so the accounts behind one address
 * do not use up each other's. A token that opens no session is counted for its address: a count for each made-up token would be no limit.
 */
function countedFor(db: Db, request: FastifyRequest): string {
  if (AUTH_ROUTES.has(request.routeOptions.url ?? '')) return `auth ${request.ip}`;
  const authorization = request.headers.authorization ?? '';
  const account = accountOfBearer(db, authorization, Date.now());
  if (account) return `account ${account.id}`;
  return `address ${request.ip}`;
}

export type AppOptions = {
  log: boolean;
  /** The certificate chain and its private key, as PEM. With them the server speaks HTTPS and WSS, without them plain HTTP. */
  tls?: { cert: Buffer; key: Buffer };
  /** The limits on requests. A test sets them to count a few requests in a short window. */
  limits?: typeof LIMITS;
  /** The origins that the browser client is served from. The same list decides the CORS answers and who may open the real-time channel. */
  webOrigins?: string[];
};

export async function buildApp(db: Db, auditKey: Buffer, options: AppOptions = { log: true }): Promise<FastifyInstance> {
  const { tls, limits = LIMITS, webOrigins = WEB_ORIGINS } = options;
  const app = Fastify({
    logger: options.log,
    bodyLimit: BODY_LIMIT,
    // The WebSocket is an upgrade of a request to this same listener, so the lowest version holds for both.
    ...(tls && { https: { ...tls, minVersion: 'TLSv1.3' as const } }),
  });

  // Every route declares the schema of its request and of its answers. The same schemas
  // validate what comes in, shape what goes out and produce the API documentation.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // CORS does not stop a browser from sending a request: a page of any site can POST a text/plain body, or ask to open a WebSocket,
  // and the browser names the page in the Origin header. Such a request is refused before it is counted or recorded, so that a page
  // the user opens cannot spend the count of the user's address. The server's own origin is what React Native on Android sends.
  const fromKnownOrigin = async (request: FastifyRequest): Promise<void> => {
    const { origin } = request.headers;
    if (origin === undefined || origin === `${tls ? 'https' : 'http'}://${request.headers.host}` || webOrigins.includes(origin)) return;
    request.log.warn(`Refused a request from the origin ${origin}. To allow it, add it to CQ_WEB_ORIGINS.`);
    throw new ApiError(403, 'origin_not_allowed', 'A page from this origin may not use this server.');
  };
  app.addHook('onRequest', fromKnownOrigin);

  // The audit log is set up before anything that can refuse a request, so that it records those refusals too.
  recordRequests(app, db, auditKey);

  // Two headers tell a browser to insist on HTTPS: Strict-Transport-Security, and the directive upgrade-insecure-requests
  // of Content-Security-Policy. They go out over TLS. Over plain HTTP, which the tests and a development machine use, they are left out.
  await app.register(helmet, tls ? {} : { hsts: false, contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } });
  // The plugin lets a browser send GET, HEAD and POST unless it is told more. A roster is replaced with a PUT.
  await app.register(cors, { origin: webOrigins, methods: ['GET', 'HEAD', 'POST', 'PUT'] });
  // The limit applies to every route declared from here on. A request over it is refused with an ApiError,
  // so it leaves through the error handler below, in the shape of every refusal, and reaches the audit log.
  await app.register(rateLimit, {
    timeWindow: limits.windowMs,
    keyGenerator: (request) => countedFor(db, request),
    max: (_request, key) => (key.startsWith('auth ') ? limits.auth : limits.other),
    errorResponseBuilder: () => new ApiError(429, 'rate_limited', 'Too many requests. Try again after the time in the Retry-After header.'),
  });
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

  // The self-test of a client and the checks of a running server poll this route, so it is left out of the limit on requests.
  app.get('/health', { schema: { hide: true }, config: { rateLimit: false } }, async (_request, reply) => {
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

  // CORS does not cover a WebSocket: a page of any site can ask a browser to open one, and the browser names the page
  // in the Origin header. The channel opens for the origins of the browser client, for the server's own origin, which is
  // what React Native on Android sends, made from the address it connects to, and for a client that is not a browser and sends none.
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
