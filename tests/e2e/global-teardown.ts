import { FullConfig } from '@playwright/test';

import { cleanupE2EUsers, resolveApiURL } from './e2e-users';

async function globalTeardown(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL?.toString()
    || process.env.BASE_URL
    || 'http://localhost:3007';
  const removed = await cleanupE2EUsers(resolveApiURL(baseURL));

  console.log(`🧹 Removed ${removed} generated E2E profile(s)`);
}

export default globalTeardown;
