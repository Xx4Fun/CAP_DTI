import { describe, expect, it } from 'vitest';
import {
  analyzeReference,
  cleanCommodityTitle,
  formatClassification,
  formatVariance,
  initials,
  needsVendorAction,
  noticeStatusLabel,
  responseBlockedReason,
} from './rules';
import type { LegalNotice, SrpReference } from './types';

const reference = (type: SrpReference['type'], value: number): SrpReference => ({
  status: 'available', type, value, label: 'Reference', source: null, effective_date: null,
});

describe('price self-check centavo boundaries', () => {
  it('reviews the first centavo strictly above SRP plus 10%', () => {
    const srp = reference('standard_srp', 10.05);
    expect(analyzeReference(11.05, srp).forReview).toBe(false);
    expect(analyzeReference(11.06, srp)).toMatchObject({ forReview: true, reviewFrom: 11.06 });
    expect(analyzeReference(11.01, reference('standard_srp', 10))).toMatchObject({ forReview: true, reviewFrom: 11.01 });
  });

  it('reviews the first centavo strictly above an emergency ceiling', () => {
    const ceiling = reference('emergency_ceiling', 10.05);
    expect(analyzeReference(10.05, ceiling).forReview).toBe(false);
    expect(analyzeReference(10.06, ceiling)).toMatchObject({ forReview: true, reviewFrom: 10.06 });
  });
});

const notice = (changes: Partial<LegalNotice>): LegalNotice => ({
  id: 1, store_id: 1, control_number: 'LOI-2026-000001', notice_type: 'LOI', status: 'issued', issued_at: '2026-09-28T01:00:00Z', intended_delivery_method: 'portal',
  delivery_state: 'received', delivered_at: '2026-09-28T01:00:00Z', due_date_timestamp: '2026-10-01T01:00:00Z', response_text: null, response_reason_category: null,
  response_certified_at: null, response_received_at: null, closed_at: null, store: null, monitoring_date: null, flagged_items: [], attachments: [], ...changes,
});

describe('notice status wording', () => {
  const now = Date.parse('2026-09-29T00:00:00Z');
  const later = Date.parse('2026-10-02T00:00:00Z');

  it('names the outcome DTI recorded instead of a bare "Closed"', () => {
    expect(noticeStatusLabel(notice({ status: 'closed', outcome: 'explanation_accepted' }), now)).toBe('Closed: Explanation accepted');
    expect(noticeStatusLabel(notice({ status: 'closed', outcome: 'escalated_to_sco' }), now)).toBe('Escalated to a Show Cause Order');
    expect(noticeStatusLabel(notice({ status: 'closed' }), now)).toBe('Closed');
    expect(noticeStatusLabel(notice({ status: 'cancelled', outcome: 'withdrawn' }), now)).toBe('Withdrawn by DTI');
  });

  it('says the period ended once an unanswered deadline passes, and an unopened portal notice is not yet opened', () => {
    expect(noticeStatusLabel(notice({}), now)).toBe('Response due');
    expect(noticeStatusLabel(notice({}), later)).toBe('Response period ended');
    expect(noticeStatusLabel(notice({ delivery_state: 'not_recorded', delivered_at: null, due_date_timestamp: null }), now)).toBe('Not yet opened');
  });

  it('explains why a withdrawn notice cannot be answered', () => {
    expect(responseBlockedReason(notice({ status: 'cancelled' }), now)).toBe('This notice was withdrawn by DTI.');
    // A portal notice starts on the vendor's own open; DTI never records its delivery.
    expect(responseBlockedReason(notice({ delivery_state: 'not_recorded', delivered_at: null, due_date_timestamp: null }), now))
      .toBe('Open the official document to receive this notice; your response period starts then.');
  });
});

describe('notices that still need the vendor', () => {
  const now = Date.parse('2026-09-29T00:00:00Z');
  const later = Date.parse('2026-10-02T00:00:00Z');
  const unopened = { delivery_state: 'not_recorded' as const, delivered_at: null, due_date_timestamp: null };

  it('counts a response that is due and a portal notice that has not been opened', () => {
    expect(needsVendorAction(notice({}), now)).toBe(true);
    expect(needsVendorAction(notice(unopened), now)).toBe(true);
  });

  it('leaves out notices the vendor can no longer act on', () => {
    expect(needsVendorAction(notice({}), later)).toBe(false);
    expect(needsVendorAction(notice({ status: 'response_received' }), now)).toBe(false);
    expect(needsVendorAction(notice({ status: 'closed' }), now)).toBe(false);
    expect(needsVendorAction(notice({ status: 'cancelled' }), now)).toBe(false);
    // Hand delivery is recorded by DTI; the vendor has nothing to open in the portal.
    expect(needsVendorAction(notice({ ...unopened, intended_delivery_method: 'hand_copy' }), now)).toBe(false);
  });
});

describe('initials', () => {
  it('uses the first two words and ignores extra spacing', () => {
    expect(initials('Maria Clara')).toBe('MC');
    expect(initials('  maria  clara  delos santos ')).toBe('MC');
    expect(initials('Maria')).toBe('M');
    expect(initials('')).toBe('');
  });
});

describe('formatClassification', () => {
  it('formats raw database enums into human-readable labels', () => {
    expect(formatClassification('BASIC_NECESSITY')).toBe('Basic Necessity');
    expect(formatClassification('PRIME_COMMODITY')).toBe('Prime Commodity');
    expect(formatClassification('BASIC_NECESSITIES')).toBe('Basic Necessity');
    expect(formatClassification('PRIME_COMMODITIES')).toBe('Prime Commodity');
  });

  it('handles mixed case and spaced variants', () => {
    expect(formatClassification('basic_necessity')).toBe('Basic Necessity');
    expect(formatClassification('prime commodity')).toBe('Prime Commodity');
    expect(formatClassification('Basic Necessities')).toBe('Basic Necessity');
  });

  it('handles null, undefined and empty values gracefully', () => {
    expect(formatClassification(null)).toBe('—');
    expect(formatClassification(undefined)).toBe('—');
    expect(formatClassification('')).toBe('—');
    expect(formatClassification('   ')).toBe('—');
  });

  it('formats custom classifications into title case', () => {
    expect(formatClassification('ESSENTIAL_MEDICINE')).toBe('Essential Medicine');
  });
});

describe('cleanCommodityTitle', () => {
  it('prevents duplicating packaging units when already in commodity name', () => {
    expect(cleanCommodityTitle('SABA PHILIPPINES SARDINES (155G)', '155G')).toBe('SABA PHILIPPINES SARDINES (155G)');
    expect(cleanCommodityTitle('ANGEL FILLED MILK (370ML)', '370ML')).toBe('ANGEL FILLED MILK (370ML)');
    expect(cleanCommodityTitle('5-STAR ESPERMA WHITE (20PCS./PACK) (#03)', '(#03)')).toBe('5-STAR ESPERMA WHITE (20PCS./PACK) (#03)');
    expect(cleanCommodityTitle('KOPIKO BLACK (30G)', '(30G)')).toBe('KOPIKO BLACK (30G)');
  });

  it('appends unit in parentheses when not present in commodity name', () => {
    expect(cleanCommodityTitle('BEAR BRAND POWDERED MILK', '300g')).toBe('BEAR BRAND POWDERED MILK (300g)');
    expect(cleanCommodityTitle('SINANDOMENG RICE', '1kg')).toBe('SINANDOMENG RICE (1kg)');
  });

  it('handles null, empty, or undefined safely', () => {
    expect(cleanCommodityTitle(null, '155g')).toBe('Commodity');
    expect(cleanCommodityTitle('RICE', null)).toBe('RICE');
    expect(cleanCommodityTitle('', '')).toBe('Commodity');
  });
});

describe('formatVariance', () => {
  it('formats positive variances with a plus prefix and 1 decimal place', () => {
    expect(formatVariance(2.3)).toBe('+2.3%');
    expect(formatVariance('17.6')).toBe('+17.6%');
    expect(formatVariance(0.04)).toBe('+0.0%');
  });

  it('formats negative variances and zero without plus', () => {
    expect(formatVariance(0)).toBe('0.0%');
    expect(formatVariance(-5.2)).toBe('-5.2%');
  });

  it('returns a dash for null or non-numeric values', () => {
    expect(formatVariance(null)).toBe('—');
    expect(formatVariance(undefined)).toBe('—');
    expect(formatVariance('')).toBe('—');
  });
});
