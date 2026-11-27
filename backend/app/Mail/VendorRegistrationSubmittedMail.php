<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class VendorRegistrationSubmittedMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $storeName,
        public readonly string $applicantName,
        public readonly string $portalUrl,
        public readonly bool $isResubmission = false,
    ) {
        $this->onQueue('notifications');
    }

    public function build(): self
    {
        $subject = $this->isResubmission
            ? 'PRICE-Watch: updated vendor registration received'
            : 'PRICE-Watch: vendor registration received';

        return $this->subject($subject)
            ->view('mail.vendor-registration-submitted')
            ->text('mail.vendor-registration-submitted-text');
    }
}
