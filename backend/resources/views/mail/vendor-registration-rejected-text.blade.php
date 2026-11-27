Hello {{ $applicantName }},

Your establishment registration for {{ $storeName }} was returned for correction before your account can be activated.

Reviewer feedback:
{{ $rejectionReason }}

Please sign in to the PRICE-Watch Vendor Portal using your registered email and password to update your details and resubmit.
@if ($portalUrl !== '')
Portal link: {{ $portalUrl }}
@endif

PRICE-Watch Vendor Portal
