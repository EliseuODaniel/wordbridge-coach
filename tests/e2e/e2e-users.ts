import { request } from '@playwright/test';

export const E2E_USER_PREFIX = 'E2E_';

type UserSummary = {
  id: string;
  username: string;
};

export function e2eUsername(label: string): string {
  const nonce = Math.random().toString(36).slice(2, 8);
  return `${E2E_USER_PREFIX}${label}_${Date.now()}_${nonce}`;
}

export function resolveApiURL(baseURL: string): string {
  if (process.env.API_URL) {
    return process.env.API_URL.replace(/\/$/, '');
  }

  const url = new URL(baseURL);
  if (url.port === '3007') {
    url.port = '8000';
  }
  url.pathname = '';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export async function cleanupE2EUsers(apiURL: string): Promise<number> {
  const apiClient = await request.newContext();

  try {
    const response = await apiClient.get(`${apiURL}/api/v1/users/`);
    if (!response.ok()) {
      throw new Error(`Could not list E2E users: HTTP ${response.status()}`);
    }

    const users = await response.json() as UserSummary[];
    const generatedUsers = users.filter((user) => user.username.startsWith(E2E_USER_PREFIX));

    for (const user of generatedUsers) {
      const deletion = await apiClient.delete(`${apiURL}/api/v1/users/${user.id}`);
      if (!deletion.ok()) {
        throw new Error(`Could not delete E2E user ${user.id}: HTTP ${deletion.status()}`);
      }
    }

    return generatedUsers.length;
  } finally {
    await apiClient.dispose();
  }
}
