<?php

namespace App\Services;

use Illuminate\Mail\Mailable;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

class VendorRegistrationMailer
{
    public function portalUrl(): string
    {
        return rtrim((string) config('app.vendor_pwa_url'), '/');
    }

    public function queue(string $email, Mailable $mail, int $registrationId, string $event): string
    {
        try {
            Mail::to($email)->queue($mail);

            return 'queued';
        } catch (Throwable $error) {
            Log::warning("Vendor registration {$event} email could not be queued.", [
                'registration_id' => $registrationId,
                'error_type' => $error::class,
            ]);

            return 'unavailable';
        }
    }
}
