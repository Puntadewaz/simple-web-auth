<?php

namespace App\Providers;

use Illuminate\Auth\Events\Failed;
use Illuminate\Auth\Events\Login;
use Illuminate\Auth\Events\Logout;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\ServiceProvider;
use Laravel\Passkeys\Events\PasskeyVerified;

class AuditLogServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        // $guard->login() fires the standard Login event for both password and
        // passkey sign-ins (passkey login ultimately calls the same guard), so
        // one listener covers both. PasskeyVerified fires alongside it and
        // additionally tells us which specific passkey was used.
        Event::listen(function (Login $event) {
            Log::channel('audit')->info('auth.login', [
                'user_id' => $event->user->getAuthIdentifier(),
                'guard' => $event->guard,
                'ip' => request()->ip(),
            ]);
        });

        Event::listen(function (Failed $event) {
            Log::channel('audit')->warning('auth.failed', [
                'user_id' => $event->user?->getAuthIdentifier(),
                'guard' => $event->guard,
                'ip' => request()->ip(),
            ]);
        });

        Event::listen(function (Logout $event) {
            Log::channel('audit')->info('auth.logout', [
                'user_id' => $event->user?->getAuthIdentifier(),
                'guard' => $event->guard,
                'ip' => request()->ip(),
            ]);
        });

        Event::listen(function (PasskeyVerified $event) {
            Log::channel('audit')->info('auth.login.passkey', [
                'user_id' => $event->user->getAuthIdentifier(),
                'passkey_id' => $event->passkey->id,
                'passkey_name' => $event->passkey->name,
                'ip' => request()->ip(),
            ]);
        });
    }
}
