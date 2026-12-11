import { createApiClient } from './api-client.js';
import { ConfigError, loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createJudgeJob } from './judge-job.js';
import { createIsolateSandbox, createProcessSandbox } from './sandbox.js';
import { javaSettingsDirs } from './toolchains.js';
import { createWorker } from './worker.js';

async function start(): Promise<void> {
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
  const api = createApiClient({ baseUrl: config.apiUrl, token: config.judgeToken });
  const worker = createWorker({
    slots: config.slots,
    claim: () => api.claim(),
    handle: createJudgeJob({
      api,
      logger,
      sandbox:
        config.sandbox === 'isolate'
          ? createIsolateSandbox({ isolate: config.isolate, optDir: config.toolchains.opt })
          : createProcessSandbox(),
      toolchains: {
        ...config.toolchains,
        javaDirs: await javaSettingsDirs(config.toolchains.javaHome),
      },
    }),
    logger,
  });

  let stopping = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (stopping) {
      logger.warn({ signal }, 'Second signal: stopping now');
      process.exit(1);
    }
    stopping = true;
    logger.info({ signal }, 'Stopping: finishing running jobs');
    void worker.stop().then(() => {
      logger.info('Judge stopped');
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  if (config.sandbox !== 'isolate')
    logger.warn('JUDGE_SANDBOX=process: code runs without a sandbox. Local use only.');
  logger.info(
    { slots: config.slots, api: config.apiUrl, sandbox: config.sandbox },
    'Judge started',
  );
  worker.run().catch((error: unknown) => {
    logger.fatal({ err: error }, 'Judge crashed');
    process.exit(1);
  });
}

await start();
