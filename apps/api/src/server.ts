import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { createSmtpMailer } from './email/mailer.js';
import { createProviders } from './modules/auth/index.js';
import { razorpayGateway } from './modules/billing/index.js';
import { createLogger } from './logger.js';

const shutdownGraceMs = 10_000;

function start(): void {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config);
  const database = createDatabase({ url: config.databaseUrl, max: config.databasePoolMax });
  const mailer = createSmtpMailer({ url: config.smtpUrl, from: config.emailFrom });
  const oauthProviders = createProviders(config.oauth);
  logger.info({ providers: Object.keys(oauthProviders) }, 'Sign-in providers');
  const payments = config.razorpay ? razorpayGateway(config.razorpay) : undefined;
  logger.info({ payments: payments !== undefined }, 'Payments');
  const app = createApp({ config, database, logger, mailer, oauthProviders, payments });

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.env }, 'API listening');
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let stopping = false;
  const stop = (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Stopping API');
    const force = setTimeout(() => {
      logger.error('Forced stop after grace period');
      process.exit(1);
    }, shutdownGraceMs);
    force.unref();

    // Event streams never end on their own; close them so the server can stop.
    (app.locals.chatHub as { close: () => void }).close();
    server.close(() => {
      mailer.close();
      database.close().then(
        () => process.exit(0),
        (error: unknown) => {
          logger.error({ err: error }, 'Failed to close database');
          process.exit(1);
        },
      );
    });
    server.closeIdleConnections();
  };

  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'Unhandled promise rejection');
    process.exit(1);
  });
}

start();
