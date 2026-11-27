<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; padding: 24px 16px;">
  <div style="background: #1B365D; color: #ffffff; padding: 20px 24px; border-radius: 10px 10px 0 0;">
    <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #FCD34D; font-weight: 700;">DTI Antique Provincial Office</div>
    <h1 style="margin: 6px 0 0; font-size: 20px; font-weight: 700;">Action Needed: Vendor Registration Returned</h1>
  </div>

  <div style="border: 1px solid #e2e8f0; border-top: none; padding: 24px; border-radius: 0 0 10px 10px; background: #ffffff;">
    <p style="margin: 0 0 14px; line-height: 1.5;">Hello {{ $applicantName }},</p>

    <p style="margin: 0 0 14px; line-height: 1.5;">
      DTI Antique Provincial Office reviewed your registration for <strong>{{ $storeName }}</strong> and returned it for correction before your account can be activated.
    </p>

    <div style="background: #FEF2F2; border-left: 4px solid #DC2626; padding: 12px 14px; border-radius: 6px; margin: 0 0 18px;">
      <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #991B1B; margin-bottom: 4px;">DTI Reviewer Feedback</div>
      <div style="font-size: 14px; color: #7F1D1D; line-height: 1.5; white-space: pre-line;">{{ $rejectionReason }}</div>
    </div>

    <p style="margin: 0 0 20px; line-height: 1.5; color: #475569;">
      Please sign in to the Vendor Portal using your registered email and password to update your establishment details, storefront photo, or map pin and resubmit your application.
    </p>

    @if ($portalUrl !== '')
      <p style="margin: 0 0 20px;">
        <a href="{{ $portalUrl }}" style="display: inline-block; background: #1B365D; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 18px; border-radius: 8px;">Update &amp; Resubmit Application</a>
      </p>
    @endif

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      This is an automated notice from the PRICE-Watch Vendor Portal.
    </p>
  </div>
</div>
