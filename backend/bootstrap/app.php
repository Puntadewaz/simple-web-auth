<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->append(\App\Http\Middleware\SecurityHeaders::class);

        $middleware->statefulApi();

        // Headless JSON API: there is no 'login' view route to redirect guests
        // to (views => false in fortify.php, and Fortify names its login route
        // 'login.store', not 'login'). Without this, Laravel's default guest
        // redirect falls back to route('login'), which doesn't exist and
        // crashes with a RouteNotFoundException for any non-JSON request to a
        // protected route. Always return null so guests get a clean 401 JSON.
        $middleware->redirectGuestsTo(fn () => null);

        // Trusting '*' would let a client spoof X-Forwarded-* headers (fake HTTPS/IP) if this
        // app is ever reached directly. Restrict to your actual load balancer/reverse proxy IPs
        // in production; leave unset in local dev where there is no proxy in front of PHP.
        // $middleware->trustProxies(at: [/* LB/reverse-proxy IPs or CIDR ranges */]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
