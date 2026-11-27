import { API_BASE_URL } from '../config/api';
import { errorText } from './meetings';

export type ApiResult = { ok: true; data: unknown } | { ok: false; status: number; error: string };

const GENERIC_ERROR = 'Não foi possível concluir a operação. Tente novamente.';
const NO_CONNECTION = 'Não foi possível conectar ao servidor. Tente novamente.';
/** A change can reach the server even when the answer is lost, so trying again could repeat it. */
export const NO_ANSWER = 'Sem resposta do servidor. Confira se a ação foi feita antes de tentar de novo.';
/** On an unstable network a request can stay open for minutes; after this the app stops waiting. */
export const REQUEST_TIMEOUT_MS = 30000;

/** fetch that gives up after REQUEST_TIMEOUT_MS. */
export async function fetchWithin(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Authenticated call to the server that answers with the parsed body or the message to show. */
export async function apiRequest(token: string | null, path: string, method: 'GET' | 'POST' | 'PUT' = 'GET', body?: unknown): Promise<ApiResult> {
  try {
    const res = await fetchWithin(`${API_BASE_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, status: res.status, error: errorText(res.status, text, GENERIC_ERROR) };
    try { return { ok: true, data: text ? JSON.parse(text) as unknown : null }; } catch { return { ok: true, data: null }; }
  } catch {
    return { ok: false, status: 0, error: method === 'GET' ? NO_CONNECTION : NO_ANSWER };
  }
}
