<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * IT recovery path for a lost/stolen device: revoke the user's passkeys and
 * kill any live sessions on that device, without touching the password —
 * this is not a password reset, so it doesn't weaken the account down to
 * "email possession = account takeover".
 */
class RevokeUserPasskeys extends Command
{
    protected $signature = 'passkeys:revoke
        {email : Email of the user whose passkeys should be revoked}
        {--passkey= : Revoke only this passkey ID; omit to revoke all}
        {--keep-sessions : Do not also invalidate the user\'s active sessions}';

    protected $description = "Revoke a user's passkey(s), e.g. after a lost or stolen device";

    public function handle(): int
    {
        $user = User::where('email', $this->argument('email'))->first();

        if (! $user) {
            $this->error('No user found with that email.');

            return self::FAILURE;
        }

        $query = $user->passkeys();

        if ($passkeyId = $this->option('passkey')) {
            $query->where('id', $passkeyId);
        }

        $passkeys = $query->get();

        if ($passkeys->isEmpty()) {
            $this->warn('No matching passkeys found for this user.');

            return self::FAILURE;
        }

        if (! $this->confirm(sprintf(
            'Revoke %d passkey(s) for %s (%s)?',
            $passkeys->count(),
            $user->email,
            $passkeys->pluck('name')->implode(', '),
        ))) {
            return self::SUCCESS;
        }

        DB::transaction(function () use ($user, $passkeys) {
            foreach ($passkeys as $passkey) {
                $passkey->delete();

                Log::channel('audit')->warning('passkey.revoked', [
                    'user_id' => $user->id,
                    'passkey_id' => $passkey->id,
                    'passkey_name' => $passkey->name,
                    'revoked_by' => 'artisan:passkeys:revoke',
                ]);
            }

            if (! $this->option('keep-sessions')) {
                $deleted = DB::table('sessions')->where('user_id', $user->id)->delete();

                Log::channel('audit')->warning('sessions.invalidated', [
                    'user_id' => $user->id,
                    'session_count' => $deleted,
                    'reason' => 'passkey_revocation',
                ]);
            }
        });

        $this->info(sprintf('Revoked %d passkey(s) for %s.', $passkeys->count(), $user->email));

        return self::SUCCESS;
    }
}
