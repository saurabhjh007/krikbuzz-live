import http from 'node:http';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env, validateEnv } from './config/env.js';

let server;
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

  // Created explicitly so the native WebSocket server (ws) can attach in Phase 5
  server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.port, () => {
      server.off('error', reject);
      resolve();
    });
  });

  console.log(`[server] Krikbuzz Live backend listening on port ${env.port} (${env.nodeEnv})`);
};

startServer().catch((error) => {
  console.error('[server] Failed to start server:', error.message);
  process.exit(1);
});
