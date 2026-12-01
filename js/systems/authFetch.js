// Attaches the signed-in player's Firebase ID token to every same-origin /api request.
// The server uses it to confirm that the uid (or admin email) a request names belongs
// to the caller. Installed once at boot.
import { auth } from "../firebase.js";

const originalFetch = window.fetch ? window.fetch.bind(window) : globalThis.fetch;

function isApiUrl(input) {
  try {
    const url = new URL(typeof input === "string" ? input : input.url, window.location.origin);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/");
  } catch (_) {
    return false;
  }
}

async function authFetch(input, init = {}) {
  if (isApiUrl(input)) {
    try {
      const user = auth?.currentUser;
      if (user && typeof user.getIdToken === "function") {
        const token = await user.getIdToken();
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
        init = { ...init, headers };
      }
    } catch (_) {
      // No token available: request proceeds unauthenticated.
    }
  }
  return originalFetch(input, init);
}

try {
  Object.defineProperty(window, "fetch", {
    value: authFetch,
    writable: true,
    configurable: true
  });
} catch (_) {
  try {
    window.apiFetch = authFetch;
  } catch (_) {}
}
