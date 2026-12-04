// One function for every call to the server.

import { ErrorResponse } from '@cq/protocol';

import { apiUrl } from '@/lib/config';

/** A call that did not succeed. `code` is the error code of the server, or `network` when it could not be reached. */
export class ApiFailure extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Schema<T> = { parse: (data: unknown) => T };

/**
 * How long a call waits for its answer. The phone sets no limit of its own, and the synchronizations
 * run one after another, so one call without an answer would hold back every later one.
 */
const ANSWER_WITHIN_MS = 20_000;

/**
 * Calls a route and reads the answer with its schema, so that nothing the server sends
 * is used before its shape has been checked. A route that answers with no content takes `null`.
 */
export async function call<T>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  schema: Schema<T> | null,
  options: { token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;

  // The limit covers the body too: an answer that starts and never ends counts as no answer.
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), ANSWER_WITHIN_MS);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`${apiUrl()}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: limit.signal,
    });
    data = response.status === 204 ? null : await response.json().catch(() => null);
  } catch {
    throw new ApiFailure(0, 'network', 'The server cannot be reached.');
  } finally {
    clearTimeout(timer);
  }
  // A body cut off by the limit reads as null, like one that is not JSON, so the limit is asked again here.
  if (limit.signal.aborted) throw new ApiFailure(0, 'network', 'The server cannot be reached.');

  if (!response.ok) {
    const refusal = ErrorResponse.safeParse(data);
    if (refusal.success) throw new ApiFailure(response.status, refusal.data.error.code, refusal.data.error.message);
    throw new ApiFailure(response.status, 'unknown', `HTTP ${response.status}`);
  }
  try {
    return schema ? schema.parse(data) : (null as T);
  } catch {
    throw new ApiFailure(response.status, 'bad_answer', 'The answer of the server does not have the expected shape.');
  }
}
