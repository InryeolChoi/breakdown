/**
 * Who runs the service and since when the policy and terms apply. The pages say "시행 전" until
 * `effectiveDate` is set to the day of the general opening (docs/v2/legal/POLICY_REVIEW.md).
 */
export const operator = {
  label: '히든라운지 운영자',
  email: 'dlsfuf0316@gmail.com',
  // 개인정보 보호법 제30조제1항제6호: the officer's name (decided 2026-12-10).
  privacyOfficer: '최인렬',
} as const;

/** ISO date (YYYY-MM-DD) of the general opening; null while the documents are drafts. */
export const effectiveDate: string | null = '2026-12-11';
