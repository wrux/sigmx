import base from '../../playwright.config.mjs';

const url = 'http://127.0.0.1:8766';
export default {
  ...base,
  testDir: '.',
  use: { ...base.use, baseURL: url },
  webServer: {
    command: 'node ../../examples/express/server.js',
    env: { PORT: '8766' },
    url,
  },
};
