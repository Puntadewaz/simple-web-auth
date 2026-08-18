<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Here you may configure your settings for cross-origin resource sharing
    | or "CORS". This determines what cross-origin operations may execute
    | in web browsers. You are free to adjust these settings as needed.
    |
    | To learn more: https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
    |
    */

    // Must cover every route the SPA calls cross-origin — not just /api/*.
    // Fortify's own routes (/login, /logout, /register, /user/*, /passkeys/*,
    // /forgot-password, /reset-password) live outside the /api prefix, and a
    // missing path here means the browser's CORS preflight silently fails
    // (no Access-Control-Allow-Origin header) while curl/Postman still "work"
    // since CORS is a browser-only enforcement, not a server-side block.
    'paths' => [
        'api/*',
        'sanctum/csrf-cookie',
        'login',
        'logout',
        'register',
        'forgot-password',
        'reset-password',
        'user/*',
        'passkeys/*',
        'two-factor-challenge',
    ],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_filter(explode(',', env('CORS_ALLOWED_ORIGINS', ''))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 0,

    'supports_credentials' => true,

];
