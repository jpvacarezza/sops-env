// The config `pnpm try` runs: the fixture's own, with every platform destination
// pointed at the fake provider. try.mjs writes this over the copy's secrets.config.mjs
// and keeps the fixture's file beside it as secrets.fixture.mjs.
import fixture from './secrets.fixture.mjs';

const FAKE = './try-provider.mjs';

const apps = Object.fromEntries(
  Object.entries(fixture.apps).map(([name, app]) => [
    name,
    app.destination
      ? { ...app, destination: { ...app.destination, provider: FAKE } }
      : app,
  ]),
);

export default { ...fixture, apps };
