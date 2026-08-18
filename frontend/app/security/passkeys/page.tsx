'use client';

import { useEffect, useState } from 'react';
import { usePasskeyRegister } from '@laravel/passkeys/react';
import { apiFetch, ensureCsrfCookie } from '@/lib/api';
import { registerRoutes } from '@/lib/passkeys';

/**
 * Fortify's `RequirePassword` middleware (from `Features::passkeys(['confirmPassword'
 * => true])`) rejects /user/passkeys/* with 423 Locked unless the session was
 * recently password-confirmed — this is the server-side enforcement of "re-auth
 * before registering a passkey," not something this page has to re-implement.
 * We just need to detect the 423 and route the user through confirmation first.
 *
 * Accounts are limited to one passkey (locked to a single device) — the
 * backend enforces this in EnforceSinglePasskeyStore. Moving to a new device
 * means resetting (deleting) the old passkey first, which reuses the same
 * password-confirm gate as registration.
 */
type ExistingPasskey = { id: number; name: string; last_used_at: string | null; created_at: string };
type Step = 'loading' | 'has-passkey' | 'confirm' | 'name-device' | 'confirm-reset';

export default function AddPasskeyPage() {
  const [step, setStep] = useState<Step>('loading');
  const [existing, setExisting] = useState<ExistingPasskey | null>(null);
  const [password, setPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [registered, setRegistered] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const {
    register,
    isLoading: isRegistering,
    error: registerError,
    isSupported,
  } = usePasskeyRegister({
    routes: registerRoutes,
    onSuccess: () => setRegistered(deviceName),
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch('/user/passkeys')
      .then((res) => (res.ok ? res.json() : { passkeys: [] }))
      .then(({ passkeys }: { passkeys: ExistingPasskey[] }) => {
        if (cancelled) return;
        setExisting(passkeys[0] ?? null);
        setStep(passkeys[0] ? 'has-passkey' : 'confirm');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function confirmPassword() {
    setConfirmError(null);
    setIsConfirming(true);
    try {
      await ensureCsrfCookie();
      const res = await apiFetch('/user/confirm-password', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setConfirmError(body?.message ?? 'Incorrect password.');
        return false;
      }
      return true;
    } finally {
      setIsConfirming(false);
    }
  }

  async function handleConfirmPassword(e: React.FormEvent) {
    e.preventDefault();
    if (await confirmPassword()) setStep('name-device');
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    await ensureCsrfCookie();
    await register(deviceName);
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    if (!existing) return;
    if (!(await confirmPassword())) return;

    setResetError(null);
    setIsResetting(true);
    try {
      const res = await apiFetch(`/user/passkeys/${existing.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setResetError(body?.message ?? 'Could not reset the passkey.');
        return;
      }
      setExisting(null);
      setPassword('');
      setStep('confirm');
    } finally {
      setIsResetting(false);
    }
  }

  if (!isSupported) {
    return <p className="p-8 text-sm text-gray-500">This browser doesn't support passkeys.</p>;
  }

  if (step === 'loading') {
    return <p className="p-8 text-sm text-gray-500">Loading…</p>;
  }

  if (registered) {
    return (
      <main className="mx-auto max-w-sm p-8">
        <p className="text-sm">
          Passkey <strong>{registered}</strong> added. You can still sign in with your password.
        </p>
      </main>
    );
  }

  if (step === 'has-passkey' && existing) {
    return (
      <main className="mx-auto flex max-w-sm flex-col gap-6 p-8">
        <h1 className="text-xl font-semibold">Your passkey</h1>
        <p className="text-sm text-gray-600">
          This account is locked to a single passkey, registered on{' '}
          <strong>{existing.name}</strong>. To use a different device, reset it below — you'll need
          to set up a new passkey on the new device afterward.
        </p>
        <button
          type="button"
          onClick={() => setStep('confirm-reset')}
          className="rounded border border-red-600 px-3 py-2 text-red-600"
        >
          Reset passkey
        </button>
      </main>
    );
  }

  if (step === 'confirm-reset') {
    return (
      <main className="mx-auto flex max-w-sm flex-col gap-6 p-8">
        <h1 className="text-xl font-semibold">Reset passkey</h1>
        <form onSubmit={handleConfirmReset} className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">
            Confirm your password to remove <strong>{existing?.name}</strong> and register a new
            device.
          </p>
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
          {resetError && <p className="text-sm text-red-600">{resetError}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isConfirming || isResetting}
              className="rounded bg-red-600 px-3 py-2 text-white disabled:opacity-50"
            >
              {isConfirming || isResetting ? 'Resetting…' : 'Confirm reset'}
            </button>
            <button
              type="button"
              onClick={() => setStep('has-passkey')}
              className="rounded border px-3 py-2"
            >
              Cancel
            </button>
          </div>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto flex max-w-sm flex-col gap-6 p-8">
      <h1 className="text-xl font-semibold">Add a passkey</h1>

      {step === 'confirm' && (
        <form onSubmit={handleConfirmPassword} className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">Confirm your password to continue.</p>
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
          {confirmError && <p className="text-sm text-red-600">{confirmError}</p>}
          <button
            type="submit"
            disabled={isConfirming}
            className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
          >
            {isConfirming ? 'Confirming…' : 'Confirm'}
          </button>
        </form>
      )}

      {step === 'name-device' && (
        <form onSubmit={handleRegister} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Name this device
            <input
              type="text"
              required
              placeholder="e.g. Work MacBook Pro"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="rounded border px-3 py-2"
            />
          </label>
          {registerError && <p className="text-sm text-red-600">{registerError}</p>}
          <button
            type="submit"
            disabled={isRegistering || deviceName.trim().length === 0}
            className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
          >
            {isRegistering ? 'Creating passkey…' : 'Create passkey'}
          </button>
        </form>
      )}
    </main>
  );
}
