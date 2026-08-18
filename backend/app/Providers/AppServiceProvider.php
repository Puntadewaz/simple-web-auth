<?php

namespace App\Providers;

use App\Actions\Passkeys\EnforceSinglePasskeyStore;
use Illuminate\Support\ServiceProvider;
use Laravel\Passkeys\Actions\StorePasskey;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // One passkey per account — see EnforceSinglePasskeyStore for why.
        $this->app->bind(StorePasskey::class, EnforceSinglePasskeyStore::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        //
    }
}
