import { WebSocketServer } from 'ws';
import { Match } from '../models/Match.js';
import { getBallsSince, onBallPersisted } from '../services/cricketEngine.js';
import { connectionManager as defaultConnectionManager } from './connectionManager.js';

const MATCH_ID_REGEX = /^[a-z0-9][a-z0-9-_]{0,63}$/;
const NON_NEG_INT_REGEX = /^\d+$/;
const HEARTBEAT_INTERVAL_MS = 30_000;

const rejectUpgrade = (socket, statusCode, message) => {
  const statusText = statusCode === 404 ? 'Not Found' : 'Bad Request';
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      'Content-Type: text/plain\r\n' +
      `Content-Length: ${Buffer.byteLength(message)}\r\n` +
      'Connection: close\r\n\r\n' +
      message
  );
  socket.destroy();
};

const parseWsParams = (requestUrl) => {
  const parsed = new URL(requestUrl, 'http://localhost');
  if (parsed.pathname !== '/ws') {
    return { notWs: true };
  }

  const rawMatchId = (parsed.searchParams.get('matchId') || '').trim().toLowerCase();
  if (!MATCH_ID_REGEX.test(rawMatchId)) {
    return { error: 'Invalid or missing matchId query parameter.', status: 400 };
  }

  const rawSince = parsed.searchParams.get('since');
  let since = 0;
  if (rawSince !== null && rawSince.trim() !== '') {
    if (!NON_NEG_INT_REGEX.test(rawSince.trim())) {
      return { error: 'Query parameter "since" must be a non-negative integer.', status: 400 };
    }
    since = Number.parseInt(rawSince.trim(), 10);
  }

  return { matchId: rawMatchId, since };
};

/**
 * Attaches the native WebSocket server at /ws?matchId=<id>&since=<seq>
 * to an existing Node HTTP server.
 */
export function attachWebSocketServer(
  httpServer,
  {
    connectionManager = defaultConnectionManager,
    fetchBallsSince = getBallsSince,
    checkMatchExists = (matchId) => Match.exists({ matchId }),
    heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS,
  } = {}
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  // Fan out every newly persisted delivery immediately to match subscribers
  const unsubscribeBall = onBallPersisted((ball) => {
    connectionManager.broadcastBall(ball.matchId, ball);
  });

  const handleUpgrade = (req, socket, head) => {
    const params = parseWsParams(req.url || '/');
    if (params.notWs) {
      socket.destroy();
      return;
    }
    if (params.error) {
      rejectUpgrade(socket, params.status || 400, params.error);
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, params);
    });
  };

  httpServer.on('upgrade', handleUpgrade);

  wss.on('connection', async (ws, _req, { matchId, since }) => {
    // CRITICAL: Register the client in REPLAYING mode BEFORE any await,
    // so live deliveries persisted during DB lookup/replay are buffered safely.
    const client = connectionManager.register(matchId, ws, since);

    const cleanup = () => {
      connectionManager.unregister(client);
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });
    ws.on('close', cleanup);
    ws.on('error', cleanup);

    try {
      const exists = await checkMatchExists(matchId);
      if (!exists) {
        cleanup();
        if (ws.readyState === ws.OPEN) {
          ws.close(1008, `Match not found: ${matchId}`);
        }
        return;
      }

      const missedBalls = await fetchBallsSince(matchId, since);
      if (ws.readyState !== ws.OPEN) {
        cleanup();
        return;
      }

      connectionManager.finishReplay(client, missedBalls);
    } catch (error) {
      console.error('[ws] Replay failed:', error.message);
      cleanup();
      if (ws.readyState === ws.OPEN) {
        ws.close(1011, 'Failed to synchronize match stream');
      }
    }
  });

  const heartbeatTimer = setInterval(() => {
    connectionManager.forEachClient((client) => {
      if (!client.isAlive) {
        connectionManager.unregister(client);
        client.ws.terminate();
        return;
      }
      client.isAlive = false;
      if (client.ws.readyState === client.ws.OPEN) {
        client.ws.ping();
      }
    });
  }, heartbeatIntervalMs);
  heartbeatTimer.unref?.();

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeatTimer);
      unsubscribeBall();
      httpServer.off('upgrade', handleUpgrade);
      connectionManager.closeAll(1001, 'Server shutting down');
      wss.close(() => resolve());
    });

  return {
    wss,
    connectionManager,
    close,
  };
}
