// Trim the base URL so request paths join cleanly in every environment.
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

function getUrl(path: string) {
  return `${API_BASE_URL}${path}`;
}

// Keep backend-facing error handling in one place so the rest of the UI stays tidy.
function getErrorMessage(status: number, fallback: string, payload: unknown) {
  // Prefer the backend's own message when it is available.
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = payload.message;

    if (typeof message === 'string') {
      return message;
    }
  }

  if (typeof payload === 'string' && payload.trim()) {
    return payload;
  }

  return `Request failed (${status}): ${fallback}`;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);

  // Default JSON requests still allow callers to override headers when needed.
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;

  try {
    response = await fetch(getUrl(path), {
      ...init,
      headers,
    });
  } catch (error) {
    throw new Error(
      `Unable to reach the SAT backend. Start \`cd backend && npm start\` on port 8000 or set \`VITE_API_BASE_URL\` / \`VITE_PROXY_TARGET\` to the correct server.`,
    );
  }

  // Read once, then interpret the payload as JSON when possible.
  const text = await response.text();
  let payload: unknown = null;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    throw new Error(getErrorMessage(response.status, response.statusText, payload));
  }

  return payload as T;
}
