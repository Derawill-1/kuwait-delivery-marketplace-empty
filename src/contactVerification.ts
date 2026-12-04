// Pure rules for the Admin contact-verification controls (web). The database enforces the same rules
// (rabta_admin_update_vendor_contact_check / rabta_admin_review_rider_verification); this only decides which
// buttons are offered so an invalid action is never presented.
export type CheckOutcome = 'unchecked' | 'passed' | 'failed';

export type ContactActions = {
  showVerify: boolean;          // Verify disappears once the contact is verified
  canVerify: boolean;           // only when BOTH checks are recorded as passed
  canRequestUpdate: boolean;    // needs both checks recorded and a reason; stays available after verification
  recorded: boolean;
};

export function contactActions(whatsapp: CheckOutcome, call: CheckOutcome, verified: boolean, reason: string): ContactActions {
  const recorded = whatsapp !== 'unchecked' && call !== 'unchecked';
  return {
    showVerify: !verified,
    canVerify: !verified && whatsapp === 'passed' && call === 'passed',
    canRequestUpdate: recorded && reason.trim().length > 0,
    recorded,
  };
}

/** Persisted booleans only know "passed"; anything else starts as not yet recorded in this session. */
export const outcomeFromFlag = (flag: unknown): CheckOutcome => (flag ? 'passed' : 'unchecked');

/** A failed check never verifies, and the failure is written into the note so the history shows why. */
export function checkNote(whatsapp: CheckOutcome, call: CheckOutcome, note: string): string {
  const failed = [whatsapp === 'failed' ? 'WhatsApp' : '', call === 'failed' ? 'local call' : ''].filter(Boolean);
  const prefix = failed.length ? `${failed.join(' and ')} check failed.` : '';
  return [prefix, note.trim()].filter(Boolean).join(' ');
}
