import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { ServerType } from "@hono/node-server";
import { Effect, Runtime } from "effect";
import WebSocket, { WebSocketServer } from "ws";
import { z } from "zod";
import { joinBasePath } from "../../lib/base-path/basePath.ts";
import { CcvOptionsService } from "../core/platform/services/CcvOptionsService.ts";
import { TerminalService } from "../core/terminal/TerminalService.ts";
import { AuthMiddleware } from "../hono/middleware/auth.middleware.ts";
import { isAllowedUpgradeRequest, resolveAllowedHosts } from "../hono/middleware/hostValidation.ts";

type ServerMessage =
  | { type: "hello"; sessionId: string; seq: number }
  | { type: "output"; seq: number; data: string }
  | { type: "snapshot"; seq: number; data: string }
  | { type: "exit"; code: number }
  | { type: "pong" };

type ClientMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "signal"; name: string }
  | { type: "sync"; lastSeq: number }
  | { type: "ping" };

const parseCookies = (cookieHeader: string | undefined) => {
  const result: Record<string, string> = {};
  if (cookieHeader === undefined || cookieHeader === "") return result;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === undefined || rawKey === "") continue;
    result[rawKey] = rest.join("=");
  }
  return result;
};

const clientMessageSchema = z.union([
  z.object({ type: z.literal("input"), data: z.string() }),
  z.object({ type: z.literal("resize"), cols: z.number(), rows: z.number() }),
  z.object({ type: z.literal("signal"), name: z.string() }),
  z.object({ type: z.literal("sync"), lastSeq: z.number() }),
  z.object({ type: z.literal("ping") }),
]);

const parseClientMessage = (payload: string): ClientMessage | undefined => {
  try {
    const result = clientMessageSchema.safeParse(JSON.parse(payload));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
};

const sendJson = (client: WebSocket, payload: ServerMessage) => {
  if (client.readyState !== WebSocket.OPEN) return;
  client.send(JSON.stringify(payload));
};

const baseUrlForRequest = (req: IncomingMessage) => {
  const host = req.headers.host ?? "localhost";
  return `http://${host}`;
};

export const setupTerminalWebSocket = (server: ServerType) =>
  Effect.gen(function* () {
    const ccvOptionsService = yield* CcvOptionsService;
    const basePath = yield* ccvOptionsService.getCcvOptions("basePath");
    const terminalPath = joinBasePath(basePath, "/ws/terminal");
    const allowedHosts = resolveAllowedHosts({
      hostname: yield* ccvOptionsService.getCcvOptions("hostname"),
      allowedHosts: yield* ccvOptionsService.getCcvOptions("allowedHosts"),
    });
    const terminalService = yield* TerminalService;
    const { getAuthState } = yield* AuthMiddleware;
    const { authEnabled, validSessionToken } = yield* getAuthState;
    const runtime = yield* Effect.runtime<TerminalService>();
    const runPromise = Runtime.runPromise(runtime);

    const wss = new WebSocketServer({ noServer: true });

    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? "/", baseUrlForRequest(req));
      if (url.pathname !== terminalPath) return;

      if (
        !isAllowedUpgradeRequest(
          { host: req.headers.host, origin: req.headers.origin },
          allowedHosts,
        )
      ) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }

      if (authEnabled) {
        const cookies = parseCookies(req.headers.cookie);
        if (cookies["ccv-session"] !== validSessionToken) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }
      }

      wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        wss.emit("connection", ws, req);
      });
    });

    wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
      const url = new URL(req.url ?? "/", baseUrlForRequest(req));
      const sessionIdParam = url.searchParams.get("sessionId");
      const requestedSessionId =
        sessionIdParam !== null && sessionIdParam.length > 0 ? sessionIdParam : undefined;
      const cwdParam = url.searchParams.get("cwd");
      const cwd = cwdParam !== null && cwdParam.length > 0 ? cwdParam : undefined;

      runPromise(terminalService.getOrCreateSession(requestedSessionId, cwd))
        .then((session) => {
          sendJson(ws, {
            type: "hello",
            sessionId: session.id,
            seq: session.seq,
          });
          return runPromise(terminalService.registerClient(session.id, ws)).then(() => session);
        })
        .then((session) => {
          ws.on("message", (data: WebSocket.RawData) => {
            const text =
              typeof data === "string"
                ? data
                : data instanceof Buffer
                  ? data.toString("utf8")
                  : undefined;
            if (text === undefined || text === "") return;
            const message = parseClientMessage(text);
            if (!message) return;
            if (message.type === "input") {
              void runPromise(terminalService.writeInput(session.id, message.data));
              return;
            }
            if (message.type === "resize") {
              void runPromise(terminalService.resize(session.id, message.cols, message.rows));
              return;
            }
            if (message.type === "signal") {
              void runPromise(terminalService.signal(session.id, message.name));
              return;
            }
            if (message.type === "sync") {
              void runPromise(terminalService.snapshotSince(session.id, message.lastSeq)).then(
                (snapshot) => {
                  if (!snapshot) return;
                  sendJson(ws, {
                    type: "snapshot",
                    seq: snapshot.seq,
                    data: snapshot.data,
                  });
                },
              );
              return;
            }
            if (message.type === "ping") {
              sendJson(ws, { type: "pong" });
            }
          });

          ws.on("close", () => {
            void runPromise(terminalService.unregisterClient(session.id, ws));
          });
        })
        .catch(() => {
          ws.close(1011, "Session initialization failed");
        });
    });
  });
