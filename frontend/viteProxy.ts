import type { ProxyOptions } from 'vite';

const DEFAULT_API_PROXY_TARGET = 'http://127.0.0.1:3007';

const getProxyTarget = (envName: string, fallback: string): string => {
  const value = process.env[envName]?.trim();
  return value || fallback;
};

export const createDevProxy = (): Record<string, string | ProxyOptions> => {
  const apiTarget = getProxyTarget('WORDBRIDGE_API_PROXY_TARGET', DEFAULT_API_PROXY_TARGET);

  return {
    '/api': {
      target: apiTarget,
      changeOrigin: true,
    },
    '/health': {
      target: apiTarget,
      changeOrigin: true,
    },
  };
};
