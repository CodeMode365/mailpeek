// Minimal JSON-RPC 2.0 dispatcher for the MCP stdio transport. Transport-agnostic: it takes a
// parsed message and returns the response to send, or null when nothing must be sent.

export type JsonRpcId = string | number;

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** Standard JSON-RPC error codes, plus MCP's resource-not-found. */
export const ErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  ResourceNotFound: -32002,
} as const;

/** Throw from a handler to answer with a JSON-RPC error. */
export class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.data = data;
  }
}

export type Handler = (params: unknown) => unknown;

const isId = (v: unknown): v is JsonRpcId => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

function failure(id: JsonRpcId | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: data === undefined ? { code, message } : { code, message, data } };
}

/**
 * Returns a function that handles one parsed JSON-RPC message (or a batch). Requests get a
 * response; notifications and stray responses get null. Handlers may be async.
 */
export function createDispatcher(
  handlers: Record<string, Handler>,
  onInternalError: (error: unknown) => void = () => {},
): (message: unknown) => Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  async function one(message: unknown): Promise<JsonRpcResponse | null> {
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      return failure(null, ErrorCode.InvalidRequest, 'Invalid Request');
    }
    const { jsonrpc, id, method, params } = message as Record<string, unknown>;
    // A response (to a request this server never sends): responses are never answered.
    if (typeof method !== 'string' && ('result' in message || 'error' in message)) return null;
    const hasId = 'id' in message;
    if (jsonrpc !== '2.0' || (hasId && !isId(id)) || typeof method !== 'string') {
      return failure(isId(id) ? id : null, ErrorCode.InvalidRequest, 'Invalid Request');
    }
    const handler = Object.hasOwn(handlers, method) ? handlers[method] : undefined;
    if (!hasId) {
      // Notification: run it if known, never reply, never let it fail the process.
      if (handler) {
        try {
          await handler(params);
        } catch (e) {
          onInternalError(e);
        }
      }
      return null;
    }
    const requestId = id as JsonRpcId;
    if (!handler) return failure(requestId, ErrorCode.MethodNotFound, `Method not found: ${method}`);
    try {
      return { jsonrpc: '2.0', id: requestId, result: (await handler(params)) ?? {} };
    } catch (e) {
      if (e instanceof RpcError) return failure(requestId, e.code, e.message, e.data);
      onInternalError(e);
      return failure(requestId, ErrorCode.InternalError, 'Internal error');
    }
  }

  return async (message) => {
    if (!Array.isArray(message)) return one(message);
    if (message.length === 0) return failure(null, ErrorCode.InvalidRequest, 'Invalid Request');
    const responses = (await Promise.all(message.map(one))).filter((r): r is JsonRpcResponse => r !== null);
    return responses.length ? responses : null;
  };
}
