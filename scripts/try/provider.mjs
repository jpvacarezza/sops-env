// The provider `pnpm try` uses in place of Vercel and Railway. No network and no
// tokens: each destination is named `fake/<app>`, and the upsert reports key names
// only, like the real providers (ADR-0002). try.mjs copies it into the throwaway project.

export const name = 'fake';

export const label = (_ctx, { app }) => `fake/${app}`;

export function resolve(_ctx, { app, environment }) {
  return { app, environment };
}

export async function upsert(_credentials, { keys }) {
  return { destination: 'fake', keys };
}
