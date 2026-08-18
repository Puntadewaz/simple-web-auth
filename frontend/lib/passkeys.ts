import { Passkeys, defaultRoutes } from '@laravel/passkeys';
import { API_URL, ensureCsrfCookie } from './api';

// The client library fetches relative paths ('/user/passkeys/options', ...) with
// no base-URL option, which is only safe when frontend and API share an origin.
// We're on separate origins (app.passkey.test vs api.passkey.test), so every
// call must override `routes` with absolute URLs against the Laravel API.
Passkeys.configure({ fetch: { credentials: 'include' } });

function absolute(path: string) {
  return `${API_URL}${path}`;
}

export const registerRoutes = {
  options: absolute(defaultRoutes.registerOptions),
  submit: absolute(defaultRoutes.registerStore),
};

export const loginRoutes = {
  options: absolute(defaultRoutes.verifyOptions),
  submit: absolute(defaultRoutes.verifySubmit),
};

export const confirmRoutes = {
  options: absolute('/passkeys/confirm/options'),
  submit: absolute('/passkeys/confirm'),
};

/** Call before any passkey ceremony — Sanctum needs a fresh XSRF cookie. */
export { ensureCsrfCookie };
