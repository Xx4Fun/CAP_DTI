Hello {{ $applicantName }},

@if ($isResubmission)
Your updated establishment registration for {{ $storeName }} has been received by the DTI Antique Provincial Office for review.
@else
Your establishment registration for {{ $storeName }} has been received by the DTI Antique Provincial Office and is queued for verification.
@endif

You will receive an email update once the review is complete. You can also sign in to the PRICE-Watch Vendor Portal to check your status anytime.
@if ($portalUrl !== '')
Portal link: {{ $portalUrl }}
@endif

If you did not submit this application, you may ignore this message.
