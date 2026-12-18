import { z } from 'zod';

export const AppModeSchema = z.enum(['live', 'demo']);
export type AppMode = z.infer<typeof AppModeSchema>;

export const DeployEnvSchema = z.enum(['dev', 'test', 'demo', 'staging', 'production']);
export type DeployEnv = z.infer<typeof DeployEnvSchema>;

/** Environments where Demo mode may run (ADR-004 §2). */
export const DEMO_ALLOWED_ENVS: readonly DeployEnv[] = ['dev', 'test', 'demo'];

export interface Runtime {
  appMode: AppMode;
  deployEnv: DeployEnv;
  /** Dev-only sign-in stub; never allowed in production or staging. */
  devAuthStub: boolean;
  /** The GPS ride recorder for field tests (Phase 5). Never in production or staging. */
  rideRecorder: boolean;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Reads and validates runtime settings. Throws (so the process refuses to start)
 * if Demo mode is requested in an environment that must only serve real data.
 */
export function resolveRuntime(env: Record<string, string | undefined> = process.env): Runtime {
  const appMode = AppModeSchema.safeParse(env.APP_MODE ?? 'live');
  if (!appMode.success) {
    throw new ConfigError(`APP_MODE must be "live" or "demo", got "${env.APP_MODE}"`);
  }
  const deployEnv = DeployEnvSchema.safeParse(env.DEPLOY_ENV ?? 'dev');
  if (!deployEnv.success) {
    throw new ConfigError(
      `DEPLOY_ENV must be one of ${DeployEnvSchema.options.join(', ')}, got "${env.DEPLOY_ENV}"`,
    );
  }
  if (appMode.data === 'demo' && !DEMO_ALLOWED_ENVS.includes(deployEnv.data)) {
    throw new ConfigError(
      `Refusing to start: APP_MODE=demo is not allowed when DEPLOY_ENV=${deployEnv.data}. ` +
        `Demo mode runs only on ${DEMO_ALLOWED_ENVS.join(', ')} deployments.`,
    );
  }
  const stubRequested = env.AUTH_DEV_STUB === '1';
  if (stubRequested && (deployEnv.data === 'production' || deployEnv.data === 'staging')) {
    throw new ConfigError(
      `Refusing to start: AUTH_DEV_STUB=1 is not allowed when DEPLOY_ENV=${deployEnv.data}.`,
    );
  }
  const rideRecorder = env.RIDE_RECORDER === '1';
  if (rideRecorder && (deployEnv.data === 'production' || deployEnv.data === 'staging')) {
    throw new ConfigError(
      `Refusing to start: RIDE_RECORDER=1 is not allowed when DEPLOY_ENV=${deployEnv.data}.`,
    );
  }
  return {
    appMode: appMode.data,
    deployEnv: deployEnv.data,
    devAuthStub: stubRequested || deployEnv.data === 'dev',
    rideRecorder,
  };
}
