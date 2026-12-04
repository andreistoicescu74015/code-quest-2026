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

  let response: Response;
  try {
    response = await fetch(`${apiUrl()}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiFailure(0, 'network', 'The server cannot be reached.');
  }

  const data: unknown = response.status === 204 ? null : await response.json().catch(() => null);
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
