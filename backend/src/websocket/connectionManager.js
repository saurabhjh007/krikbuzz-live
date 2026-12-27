import WebSocket from 'ws';

const safeSendJson = (ws, payload) => {
  if (ws.readyState !== WebSocket.OPEN) {
    return false;
  }
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
};

/**
 * Manages active WebSocket connections per match with gapless replay buffering.
 *
 * Replay lifecycle per client:
 *   1. register(matchId, ws, sinceSeq) -> mode = 'REPLAYING', buffer = [], lastSentSeq = sinceSeq
 *   2. Any live ball broadcast during replay is pushed to client.buffer
 *   3. finishReplay(client, replayedBalls) -> sends replayed balls in ascending seq,
 *      flushes buffered live events strictly > lastSentSeq (zero duplicates), switches mode = 'LIVE'
 */
export class ConnectionManager {
  constructor() {
    /** @type {Map<string, Set<object>>} */
    this.rooms = new Map();
  }

  register(matchId, ws, sinceSeq = 0) {
    const normalizedId = matchId.trim().toLowerCase();
    if (!this.rooms.has(normalizedId)) {
      this.rooms.set(normalizedId, new Set());
    }

    const client = {
      matchId: normalizedId,
      ws,
      mode: 'REPLAYING',
      lastSentSeq: sinceSeq,
      buffer: [],
      isAlive: true,
    };

    this.rooms.get(normalizedId).add(client);
    return client;
  }

  unregister(client) {
    if (!client) {
      return;
    }
    const room = this.rooms.get(client.matchId);
    if (!room) {
      return;
    }
    room.delete(client);
    client.buffer = [];
    if (room.size === 0) {
      this.rooms.delete(client.matchId);
    }
  }

  /**
   * Completes buffered replay atomically in a single synchronous turn:
   * sends persisted balls > lastSentSeq, merges & deduplicates buffered live events,
   * then transitions the client to LIVE mode.
   */
  finishReplay(client, replayedBalls = []) {
    if (!client || client.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const sortedReplay = [...replayedBalls].sort((a, b) => a.seq - b.seq);
    for (const ball of sortedReplay) {
      if (ball.seq > client.lastSentSeq) {
        const sent = safeSendJson(client.ws, {
          type: 'ball',
          seq: ball.seq,
          ball,
        });
        if (!sent) {
          this.unregister(client);
          return;
        }
        client.lastSentSeq = ball.seq;
      }
    }

    const buffered = client.buffer;
    client.buffer = [];
    buffered.sort((a, b) => a.seq - b.seq);

    for (const event of buffered) {
      if (event.type === 'ball') {
        if (event.seq > client.lastSentSeq) {
          const sent = safeSendJson(client.ws, event);
          if (!sent) {
            this.unregister(client);
            return;
          }
          client.lastSentSeq = event.seq;
        }
      } else {
        safeSendJson(client.ws, event);
      }
    }

    client.mode = 'LIVE';
  }

  /**
   * Broadcasts a newly persisted ball using the required wire contract:
   * { type: "ball", seq: <number>, ball: <object> }
   */
  broadcastBall(matchId, ball) {
    const normalizedId = matchId.trim().toLowerCase();
    const room = this.rooms.get(normalizedId);
    if (!room || room.size === 0) {
      return 0;
    }

    const event = {
      type: 'ball',
      seq: ball.seq,
      ball,
    };

    let delivered = 0;
    for (const client of Array.from(room)) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.unregister(client);
        continue;
      }

      if (client.mode === 'REPLAYING') {
        client.buffer.push(event);
        continue;
      }

      if (event.seq > client.lastSentSeq) {
        if (safeSendJson(client.ws, event)) {
          client.lastSentSeq = event.seq;
          delivered += 1;
        } else {
          this.unregister(client);
        }
      }
    }

    return delivered;
  }

  /**
   * Broadcasts non-ball live events (used by chat/predictions in Phase 6+).
   */
  broadcastEvent(matchId, payload) {
    const normalizedId = matchId.trim().toLowerCase();
    const room = this.rooms.get(normalizedId);
    if (!room || room.size === 0) {
      return 0;
    }

    let delivered = 0;
    for (const client of Array.from(room)) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.unregister(client);
        continue;
      }
      if (client.mode === 'REPLAYING') {
        client.buffer.push(payload);
        continue;
      }
      if (safeSendJson(client.ws, payload)) {
        delivered += 1;
      } else {
        this.unregister(client);
      }
    }
    return delivered;
  }

  getClientCount(matchId) {
    if (matchId) {
      const room = this.rooms.get(matchId.trim().toLowerCase());
      return room ? room.size : 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  forEachClient(callback) {
    for (const room of this.rooms.values()) {
      for (const client of Array.from(room)) {
        callback(client);
      }
    }
  }

  closeAll(code = 1001, reason = 'Server shutting down') {
    this.forEachClient((client) => {
      try {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.close(code, reason);
        }
      } finally {
        this.unregister(client);
      }
    });
  }
}

export const connectionManager = new ConnectionManager();
