<?php

declare(strict_types=1);

namespace App\Actions\Passkeys;

use Illuminate\Contracts\Auth\Authenticatable;
use Laravel\Passkeys\Actions\StorePasskey;
use Laravel\Passkeys\Contracts\PasskeyUser;
use Laravel\Passkeys\Exceptions\InvalidPasskeyException;
use Laravel\Passkeys\Passkey;
use RuntimeException;
use Webauthn\PublicKeyCredential;
use Webauthn\PublicKeyCredentialCreationOptions;

/**
 * Product rule: one account may only ever have one passkey bound to it, so a
 * passkey is tied to a single physical device. Moving to a new device means
 * explicitly resetting (deleting) the old passkey first — see
 * PasskeyRegistrationController::destroy, which already requires a fresh
 * password confirmation via the `password.confirm` management middleware.
 */
class EnforceSinglePasskeyStore extends StorePasskey
{
    public function __invoke(
        Authenticatable $user,
        string $name,
        PublicKeyCredential $credential,
        PublicKeyCredentialCreationOptions $options
    ): Passkey {
        if (! $user instanceof PasskeyUser) {
            throw new RuntimeException('User model must implement the PasskeyUser contract.');
        }

        if ($user->passkeys()->exists()) {
            throw InvalidPasskeyException::make(
                'This account already has a passkey. Reset it before registering a new device.'
            );
        }

        return parent::__invoke($user, $name, $credential, $options);
    }
}
