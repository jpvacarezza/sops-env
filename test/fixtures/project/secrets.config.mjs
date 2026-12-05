import { fileURLToPath } from 'node:url';

/** A path inside this fixture, absolute: a validator command runs elsewhere. */
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * A small consumer: two apps, three scopes, one pair, one
 * exemption of each kind, one app on Railway and one on Vercel.
 * @type {import('../../../src/config/types.d.ts').SecretsConfig}
 */
export default {
  store: { tracked: ['README.md'] },
  scopes: {
    shared: {
      keys: {
        LOG_LEVEL: 'Read by both apps; the one shared variable.',
      },
    },
    api: {
      keys: {
        DATABASE_URL: null,
        SERVICE_KEY_WEB:
          'Must equal web.SERVICE_KEY; web presents it on every BFF call.',
        PROXY_HOPS: 'Hop count behind the platform proxy. Defaults to false.',
        FEATURE_BETA: 'Boolean. The grid offers true / false to pick from.',
        WORKER_COUNT: 'Integer. The grid accepts digits only.',
        TRACE_SAMPLE_RATE:
          'Number. The grid accepts digits and one decimal point.',
      },
    },
    web: {
      keys: {
        API_URL: null,
        SERVICE_KEY: 'This app’s BFF→API secret.',
        MONITORING_DSN: null,
        NEXT_PUBLIC_SITE_URL: 'Inlined by Next; not parsed by the schema.',
      },
    },
  },
  apps: {
    api: {
      scopes: ['shared', 'api'],
      schema: {
        keys: 'apps/api/env.schema.json',
        command: [process.execPath, here('apps/api/validate-env.mjs')],
      },
      destination: {
        provider: 'railway',
        service: {
          staging: 'EXAMPLE_HOST_B_SERVICE_API_STAGING',
          production: 'EXAMPLE_HOST_B_SERVICE_API_PRODUCTION',
        },
      },
    },
    web: {
      scopes: ['shared', 'web'],
      schema: {
        keys: 'apps/web/env.schema.json',
        command: [process.execPath, here('apps/web/validate-env.mjs')],
      },
      destination: {
        provider: 'vercel',
        project: 'EXAMPLE_HOST_A_PROJECT_WEB',
      },
    },
  },
  // Generic names on purpose: a real platform token in the shell
  // must not be able to reach a platform from `pnpm try`.
  providers: {
    vercel: {
      token: 'EXAMPLE_HOST_A_TOKEN',
      team: 'EXAMPLE_HOST_A_TEAM',
    },
    railway: {
      token: 'EXAMPLE_HOST_B_TOKEN',
      project: 'EXAMPLE_HOST_B_PROJECT',
      environment: {
        staging: 'EXAMPLE_HOST_B_ENVIRONMENT_STAGING',
        production: 'EXAMPLE_HOST_B_ENVIRONMENT_PRODUCTION',
      },
    },
  },
  pairs: [
    {
      name: 'api ↔ web',
      left: { scope: 'api', key: 'SERVICE_KEY_WEB' },
      right: { scope: 'web', key: 'SERVICE_KEY' },
      relation: 'equal',
      why: 'web presents this key to the API on every BFF call; a mismatch is a blanket 401.',
    },
  ],
  exemptions: {
    undeclared: {
      NEXT_PUBLIC_SITE_URL:
        'Next only inlines literal process.env.NEXT_PUBLIC_X reads.',
    },
    platformProvided: { CI: 'Set by GitHub Actions.' },
    derived: { BUILD_ID: 'Assigned by the build from the commit SHA.' },
  },
  contract: { sourceRoots: ['apps/*/src'], extraFiles: [] },
};
