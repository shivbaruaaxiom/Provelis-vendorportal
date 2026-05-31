export class ApiError extends Error {
  status: number;
  payload: unknown;
  text: string;

  constructor(message: string, status: number, payload: unknown, text: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
    this.text = text;
  }
}

async function parseApiResponse(response: Response) {
  const text = await response.text();
  const trimmedText = text.trim();
  if (!trimmedText) {
    return { payload: null as unknown, text: '' };
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('application/json')) {
    return { payload: null as unknown, text: trimmedText };
  }

  try {
    return { payload: JSON.parse(trimmedText) as unknown, text: trimmedText };
  } catch {
    return { payload: null as unknown, text: trimmedText };
  }
}

function getErrorMessage(payload: unknown, text: string, fallback: string) {
  if (payload && typeof payload === 'object') {
    const detail = (payload as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.trim() !== '') {
      return detail;
    }

    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim() !== '') {
      return message;
    }
  }

  return text || fallback;
}

async function request<T>(path: string, init?: RequestInit, fallbackMessage?: string) {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...init,
    headers,
  });
  const { payload, text } = await parseApiResponse(response);

  if (!response.ok) {
    throw new ApiError(
      getErrorMessage(payload, text, fallbackMessage ?? 'Request failed.'),
      response.status,
      payload,
      text
    );
  }

  return payload as T;
}

export const apiClient = {
  get: <T>(path: string, init?: RequestInit, fallbackMessage?: string) =>
    request<T>(path, { ...init, method: init?.method ?? 'GET' }, fallbackMessage),
  post: <T>(path: string, body?: BodyInit | null, init?: RequestInit, fallbackMessage?: string) =>
    request<T>(path, { ...init, method: 'POST', body }, fallbackMessage),
  patch: <T>(path: string, body?: BodyInit | null, init?: RequestInit, fallbackMessage?: string) =>
    request<T>(path, { ...init, method: 'PATCH', body }, fallbackMessage),
  delete: <T>(path: string, init?: RequestInit, fallbackMessage?: string) =>
    request<T>(path, { ...init, method: 'DELETE' }, fallbackMessage),
};
