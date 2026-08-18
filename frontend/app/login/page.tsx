'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePasskeyVerify } from '@laravel/passkeys/react';
import { apiFetch, ensureCsrfCookie } from '@/lib/api';
import { loginRoutes } from '@/lib/passkeys';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    verify,
    isLoading: isPasskeyLoading,
    error: passkeyError,
    isSupported: passkeysSupported,
  } = usePasskeyVerify({
    routes: loginRoutes,
    onSuccess: () => router.push('/dashboard'),
  });

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setIsSubmitting(true);
    try {
      await ensureCsrfCookie();
      const res = await apiFetch('/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setPasswordError(body?.message ?? 'Login failed. Check your credentials.');
        return;
      }
      router.push('/dashboard');
    } catch {
      // Most commonly a CORS/network failure — the API is unreachable or
      // rejected the cross-origin request before it ever returned a response.
      setPasswordError('Could not reach the server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handlePasskeyLogin() {
    await ensureCsrfCookie();
    await verify();
  }

  return (
    <main className="mx-auto flex max-w-sm flex-col gap-6 p-8">
      <h1 className="text-xl font-semibold">Log in</h1>

      {/* Password stays the primary, always-available path — passkey is an
          equal alternative, never a forced default, per rollout policy. */}
      <form onSubmit={handlePasswordLogin} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded border px-3 py-2"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Password
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded border px-3 py-2"
          />
        </label>
        {passwordError && <p className="text-sm text-red-600">{passwordError}</p>}
        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
        >
          {isSubmitting ? 'Logging in…' : 'Log in with password'}
        </button>
      </form>

      {passkeysSupported && (
        <>
          <div className="text-center text-xs text-gray-500">or</div>
          <button
            type="button"
            onClick={handlePasskeyLogin}
            disabled={isPasskeyLoading}
            className="rounded border px-3 py-2 disabled:opacity-50"
          >
            {isPasskeyLoading ? 'Waiting for passkey…' : 'Log in with passkey'}
          </button>
          {passkeyError && <p className="text-sm text-red-600">{passkeyError}</p>}
        </>
      )}
    </main>
  );
}
