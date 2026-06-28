import { createApp } from './app.js';
import { config, reportConfig } from './config/env.js';

reportConfig();

const app = createApp();

app.listen(config.port, () => {
  console.log(`[api] listening on http://localhost:${config.port}`);
});
