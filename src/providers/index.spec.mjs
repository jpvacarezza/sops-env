import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { fixtureCtx, registryCtx } from '../../test/helpers/ctx.mjs';
import { BUILTIN_PROVIDERS, destinationFor, providerFor } from './index.mjs';
import * as railway from './railway.mjs';
import * as vercel from './vercel.mjs';

describe('providerFor / destinationFor', () => {
  const ctx = fixtureCtx();

  it('returns the builtin module named by the destination', () => {
    expect(providerFor(ctx, 'api')).toBe(BUILTIN_PROVIDERS.railway);
    expect(providerFor(ctx, 'web')).toBe(BUILTIN_PROVIDERS.vercel);
  });

  it('labels byte for byte as the original in-repo tool printed them', () => {
    expect(destinationFor(ctx, 'api')).toBe('railway/api');
    expect(destinationFor(ctx, 'web')).toBe('vercel/web');
  });

  it('is null for an app with no destination', () => {
    const without = registryCtx(
      { shared: [], ingest: [] },
      { nonDeployable: ['ingest'] },
    );
    expect(providerFor(without, 'ingest')).toBeNull();
    expect(destinationFor(without, 'ingest')).toBeNull();
  });

  it('uses an inline provider from the config', () => {
    const fly = {
      name: 'fly',
      label: (_ctx, { app }) => `fly/${app}`,
      resolve: () => ({}),
      upsert: async () => ({}),
    };
    const custom = fixtureCtx({
      apps: {
        api: { scopes: ['shared', 'api'], destination: { provider: fly } },
        web: { scopes: ['shared', 'web'] },
      },
    });
    expect(destinationFor(custom, 'api')).toBe('fly/api');
  });
});

describe('vercel.resolve', () => {
  const ctx = fixtureCtx();
  const base = {
    EXAMPLE_HOST_A_TOKEN: 'tok',
    EXAMPLE_HOST_A_TEAM: 'team',
    EXAMPLE_HOST_A_PROJECT_WEB: 'prj_web',
  };

  it('reads the names from config and the values from env; staging goes to preview', () => {
    expect(
      vercel.resolve(ctx, { app: 'web', environment: 'staging', env: base }),
    ).toEqual({
      token: 'tok',
      teamId: 'team',
      projectId: 'prj_web',
      targets: ['preview'],
    });
  });

  it('defaults production to the production target and team to undefined', () => {
    const { EXAMPLE_HOST_A_TEAM, ...noTeam } = base;
    expect(
      vercel.resolve(ctx, {
        app: 'web',
        environment: 'production',
        env: noTeam,
      }),
    ).toMatchObject({ teamId: undefined, targets: ['production'] });
  });

  it('names the missing variable', () => {
    expect(() =>
      vercel.resolve(ctx, { app: 'web', environment: 'staging', env: {} }),
    ).toThrow(/Missing EXAMPLE_HOST_A_TOKEN\. Set it in the environment/);
    expect(() =>
      vercel.resolve(ctx, {
        app: 'web',
        environment: 'staging',
        env: { EXAMPLE_HOST_A_TOKEN: 't' },
      }),
    ).toThrow(/Missing EXAMPLE_HOST_A_PROJECT_WEB/);
  });

  it('takes renamed variables from providerConfig', () => {
    const renamed = fixtureCtx({
      providers: {
        vercel: {
          token: 'VC_TOKEN',
          team: 'VC_TEAM',
          targets: {
            staging: ['preview', 'development'],
            production: ['production'],
          },
        },
      },
    });
    expect(
      vercel.resolve(renamed, {
        app: 'web',
        environment: 'staging',
        env: { VC_TOKEN: 't', EXAMPLE_HOST_A_PROJECT_WEB: 'p' },
      }),
    ).toEqual({
      token: 't',
      teamId: undefined,
      projectId: 'p',
      targets: ['preview', 'development'],
    });
  });
});

describe('railway.resolve', () => {
  const ctx = fixtureCtx();
  const base = {
    EXAMPLE_HOST_B_TOKEN: 'tok',
    EXAMPLE_HOST_B_PROJECT: 'proj',
    EXAMPLE_HOST_B_SERVICE_API_STAGING: 'svc_s',
    EXAMPLE_HOST_B_SERVICE_API_PRODUCTION: 'svc_p',
    EXAMPLE_HOST_B_ENVIRONMENT_STAGING: 'env_s',
    EXAMPLE_HOST_B_ENVIRONMENT_PRODUCTION: 'env_p',
  };

  it('selects the per-environment service and environment ids', () => {
    expect(
      railway.resolve(ctx, { app: 'api', environment: 'staging', env: base }),
    ).toEqual({
      token: 'tok',
      projectId: 'proj',
      serviceId: 'svc_s',
      environmentId: 'env_s',
    });
    expect(
      railway.resolve(ctx, {
        app: 'api',
        environment: 'production',
        env: base,
      }),
    ).toMatchObject({ serviceId: 'svc_p', environmentId: 'env_p' });
  });

  it('refuses a production sync when only the staging service id is set', () => {
    const { EXAMPLE_HOST_B_SERVICE_API_PRODUCTION, ...onlyStaging } = base;
    expect(() =>
      railway.resolve(ctx, {
        app: 'api',
        environment: 'production',
        env: onlyStaging,
      }),
    ).toThrow(/EXAMPLE_HOST_B_SERVICE_API_PRODUCTION/);
  });

  it('refuses an environment the destination has no service for', () => {
    expect(() =>
      railway.resolve(ctx, { app: 'api', environment: 'local', env: base }),
    ).toThrow(/apps\.api\.destination\.service has no entry for "local"/);
  });
});

describe('import direction', () => {
  // config/resolve.mjs imports BUILTIN_PROVIDERS; an import back into config
  // would be a cycle.
  it('no provider module imports from config/', () => {
    const dir = import.meta.dirname;
    const offenders = readdirSync(dir)
      .filter((file) => file.endsWith('.mjs') && !file.endsWith('.spec.mjs'))
      .filter((file) =>
        /from ['"]\.\.\/config\//.test(readFileSync(join(dir, file), 'utf8')),
      );

    expect(offenders).toEqual([]);
  });
});
