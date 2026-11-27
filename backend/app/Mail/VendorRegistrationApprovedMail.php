<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class VendorRegistrationApprovedMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $storeName,
        public readonly string $applicantName,
        public readonly string $portalUrl,
    ) {
        $this->onQueue('notifications');
    }

    public function build(): self
    {
        return $this->subject('PRICE-Watch: vendor registration approved')
            ->view('mail.vendor-registration-approved')
            ->text('mail.vendor-registration-approved-text');
    }
}
