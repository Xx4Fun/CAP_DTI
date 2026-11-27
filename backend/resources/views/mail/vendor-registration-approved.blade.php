<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; padding: 24px 16px;">
  <div style="background: #1B365D; color: #ffffff; padding: 20px 24px; border-radius: 10px 10px 0 0;">
    <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #FCD34D; font-weight: 700;">DTI Antique Provincial Office</div>
    <h1 style="margin: 6px 0 0; font-size: 20px; font-weight: 700;">Vendor Registration Approved</h1>
  </div>

  <div style="border: 1px solid #e2e8f0; border-top: none; padding: 24px; border-radius: 0 0 10px 10px; background: #ffffff;">
    <p style="margin: 0 0 14px; line-height: 1.5;">Hello {{ $applicantName }},</p>

    <p style="margin: 0 0 14px; line-height: 1.5;">
      Your establishment registration for <strong>{{ $storeName }}</strong> has been approved by DTI Antique Provincial Office, and your Vendor Portal account is now active.
    </p>

    <p style="margin: 0 0 20px; line-height: 1.5; color: #475569;">
      Sign in using the email address and password you created during registration to view official SRP advisories, DTI communications, and any regulatory notices for your establishment.
    </p>

    @if ($portalUrl !== '')
      <p style="margin: 0 0 20px;">
        <a href="{{ $portalUrl }}" style="display: inline-block; background: #1B365D; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 18px; border-radius: 8px;">Sign in to Vendor Portal</a>
      </p>
    @endif

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      This is an automated notice from the PRICE-Watch Vendor Portal.
    </p>
  </div>
</div>
