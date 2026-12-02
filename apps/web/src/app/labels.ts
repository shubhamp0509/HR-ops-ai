import type { EmploymentType, PolicyVersionStatus, Topic } from '@hr/shared';

export const TOPIC_LABELS: Record<Topic, string> = {
  leave: 'Leave',
  payroll: 'Payroll',
  benefits: 'Benefits',
  travel: 'Travel',
  attendance: 'Attendance',
  onboarding: 'Onboarding',
  exit: 'Exit',
  conduct: 'Conduct',
  general_policy: 'General',
  other: 'Other',
};

export const STATUS_LABELS: Record<PolicyVersionStatus, string> = {
  draft: 'Parsing',
  parsed: 'Needs tags',
  tagged: 'Indexing',
  testing: 'Testing',
  approved: 'Approved',
  live: 'Live',
  retired: 'Retired',
};

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  permanent: 'Permanent',
  contract: 'Contract',
  fixed_term: 'Fixed-term',
  intern: 'Intern',
};
