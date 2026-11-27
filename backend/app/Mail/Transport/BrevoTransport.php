<?php

namespace App\Mail\Transport;

use Illuminate\Support\Facades\Http;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\AbstractTransport;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\MessageConverter;

class BrevoTransport extends AbstractTransport
{
    public function __construct(
        private readonly string $apiKey,
        private readonly string $endpoint = 'https://api.brevo.com/v3/smtp/email',
        private readonly int $timeoutSeconds = 15,
    ) {
        parent::__construct();
    }

    protected function doSend(SentMessage $message): void
    {
        if ($this->apiKey === '') {
            throw new TransportException('Brevo API key is not configured.');
        }

        $email = MessageConverter::toEmail($message->getOriginalMessage());
        $fromAddresses = $email->getFrom();
        if ($fromAddresses === []) {
            throw new TransportException('Brevo email requires a From address.');
        }

        $sender = $this->formatAddress($fromAddresses[0]);
        $to = array_map(fn (Address $address) => $this->formatAddress($address), $email->getTo());
        if ($to === []) {
            throw new TransportException('Brevo email requires at least one recipient.');
        }

        $payload = array_filter([
            'sender' => $sender,
            'to' => $to,
            'cc' => array_map(fn (Address $address) => $this->formatAddress($address), $email->getCc()),
            'bcc' => array_map(fn (Address $address) => $this->formatAddress($address), $email->getBcc()),
            'replyTo' => ($replyTo = $email->getReplyTo()) !== [] ? $this->formatAddress($replyTo[0]) : null,
            'subject' => (string) ($email->getSubject() ?? ''),
            'htmlContent' => $email->getHtmlBody(),
            'textContent' => $email->getTextBody(),
        ], static fn ($value) => $value !== null && $value !== []);

        $response = Http::timeout($this->timeoutSeconds)
            ->acceptJson()
            ->withHeaders(['api-key' => $this->apiKey])
            ->post($this->endpoint, $payload);

        if ($response->failed()) {
            throw new TransportException(
                sprintf('Brevo API error (%d): %s', $response->status(), $response->body())
            );
        }
    }

    /** @return array{email: string, name?: string} */
    private function formatAddress(Address $address): array
    {
        $formatted = ['email' => $address->getAddress()];
        $name = trim($address->getName());
        if ($name !== '') {
            $formatted['name'] = $name;
        }

        return $formatted;
    }

    public function __toString(): string
    {
        return 'brevo';
    }
}
