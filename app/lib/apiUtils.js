/**
 * Thin helpers kept for existing imports; all requests go through apiFetch (lib/api.js).
 */
export { apiFetch, fetchAll, errorMessage } from './api';

export function buildApiUrl(endpoint) {
  if (endpoint.startsWith('http')) return endpoint;
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${process.env.NEXT_PUBLIC_API_URL || ''}${path}`;
}
