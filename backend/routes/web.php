<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

// Fortify's ResetPassword notification generates its link via the `password.reset`
// named route regardless of `views => false`, so it must still exist — pointing at
// the Next.js reset-password screen rather than a Blade view.
Route::get('/reset-password/{token}', function (string $token) {
    return redirect(
        rtrim(config('app.frontend_url'), '/').'/reset-password/'.$token.'?email='.request('email')
    );
})->name('password.reset');

// laravel/passkeys exposes register/delete but no listing endpoint — the
// frontend needs this to know whether to show "Create passkey" or "Reset
// passkey" (accounts are limited to one passkey, see EnforceSinglePasskeyStore).
Route::middleware('auth')->get('/user/passkeys', function (Request $request) {
    return response()->json([
        'passkeys' => $request->user()->passkeys()
            ->select('id', 'name', 'last_used_at', 'created_at')
            ->get(),
    ]);
});
