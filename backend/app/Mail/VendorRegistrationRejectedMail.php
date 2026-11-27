<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class VendorRegistrationRejectedMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $storeName,
        public readonly string $applicantName,
        public readonly string $rejectionReason,
        public readonly string $portalUrl,
    ) {
        $this->onQueue('notifications');
    }

    public function build(): self
    {
        return $this->subject('PRICE-Watch: action needed on your vendor registration')
            ->view('mail.vendor-registration-rejected')
            ->text('mail.vendor-registration-rejected-text');
    }
}
