import http from 'node:http';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env, validateEnv } from './config/env.js';
import { onBallPersisted } from './services/cricketEngine.js';
import { getLeaderboard } from './services/leaderboardService.js';
import { handleBallForPredictions } from './services/predictionService.js';
import { startDemoSimulator, stopAllSimulators } from './simulator/matchSimulator.js';
import { connectionManager } from './websocket/connectionManager.js';
import { attachWebSocketServer } from './websocket/websocketServer.js';

let server;
let wsController;
let isShuttingDown = false;

const shutdown = async (signal, exitCode = 0) => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`[server] Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[server] Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    stopAllSimulators();

    if (wsController) {
      await wsController.close();
      console.log('[ws] WebSocket server closed');
    }

    if (server && server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            return reject(error);
          }
          return resolve();
        });
      });
      console.log('[server] HTTP server closed');
    }

    await disconnectDB();
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (error) {
    console.error('[server] Error during shutdown:', error.message);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
};

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
  void shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[server] Uncaught exception:', error);
  void shutdown('uncaughtException', 1);
});

const startServer = async () => {
  const { warnings } = validateEnv();
  for (const warning of warnings) {
    console.warn(`[env] ${warning}`);
  }

  if (env.mongodbUri) {
    await connectDB(env.mongodbUri);
  } else {
    console.warn('[db] Skipping MongoDB connection because MONGODB_URI is not configured yet.');
  }

  const app = createApp();

  // Created explicitly so the native WebSocket server (ws) attaches cleanly to /ws
  server = http.createServer(app);
  wsController = attachWebSocketServer(server);

  // Lock & score over predictions automatically whenever a ball is persisted
  onBallPersisted((ball) => {
    void handleBallForPredictions(ball)
      .then(async (scored) => {
        if (scored && scored.scoredCount > 0) {
          const leaderboard = await getLeaderboard(ball.matchId);
          connectionManager.broadcastEvent(ball.matchId, {
            type: 'leaderboard',
            matchId: ball.matchId,
            over: ball.over,
            innings: ball.innings,
            actualRuns: scored.actualRuns,
            actualBucket: scored.actualBucket,
            leaderboard,
          });
        }
      })
      .catch((error) => {
        console.error('[predictions] Failed to lock/score over:', error.message);
      });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.port, () => {
      server.off('error', reject);
      resolve();
    });
  });

  console.log(`[server] Krikbuzz Live backend listening on port ${env.port} (${env.nodeEnv})`);

  if (env.mongodbUri && !env.isTest) {
    await startDemoSimulator();
  }
};

startServer().catch((error) => {
  console.error('[server] Failed to start server:', error.message);
  process.exit(1);
});
