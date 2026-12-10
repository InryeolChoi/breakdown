/**
 * The service is for ages 14 and up. The first roll, login or chat room entry asks once; the answer stays in this
 * browser only (it is never sent to the server) and is listed in the privacy policy.
 */
export const ageKey = 'breakdoze-age-confirmed';
let confirmedHere = false;

export function ageConfirmed() {
  if (confirmedHere) return true;
  try { return localStorage.getItem(ageKey) === 'true'; } catch { return false; }
}

export function confirmAge() {
  confirmedHere = true;
  try { localStorage.setItem(ageKey, 'true'); } catch { /* Remembered for this page only. */ }
}
