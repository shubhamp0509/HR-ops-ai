import type { LucideIcon } from 'lucide-react';
import { FileText, Gauge, Inbox, MessageSquare, Scale, Settings } from 'lucide-react';
import type { Feature, Role } from '@hr/shared';

export type FeatureMeta = {
  label: string;
  path: string;
  icon: LucideIcon;
  description: string;
  /** Plan milestone that delivers the screen. */
  milestone: number;
};

/** Which roles see which area comes from FEATURE_ACCESS in @hr/shared; the API enforces the same map. */
export const FEATURE_META: Record<Feature, FeatureMeta> = {
  chat: {
    label: 'Ask HR',
    path: '/chat',
    icon: MessageSquare,
    description: 'Ask about leave, pay, benefits and policy. Every answer links to the policy clause it comes from.',
    milestone: 3,
  },
  inbox: {
    label: 'HR inbox',
    path: '/inbox',
    icon: Inbox,
    description: 'Conversations handed to a person, each with a summary and an AI-drafted reply to edit and approve.',
    milestone: 4,
  },
  policies: {
    label: 'Policies',
    path: '/policies',
    icon: FileText,
    description: 'Upload, tag, test and approve policy versions. Nothing reaches employees until you approve it.',
    milestone: 2,
  },
  compliance: {
    label: 'Compliance',
    path: '/compliance',
    icon: Scale,
    description: 'Upload government rules, review extracted obligations, and act on flags against company policy.',
    milestone: 6,
  },
  quality: {
    label: 'Quality',
    path: '/quality',
    icon: Gauge,
    description: 'Weekly answer review, eval runs against the release gate, and the PRD success metrics.',
    milestone: 5,
  },
  admin: {
    label: 'Settings',
    path: '/admin',
    icon: Settings,
    description: 'Switch the assistant or single topics off, tune thresholds, and see the active model and prompts.',
    milestone: 4,
  },
};

export const ROLE_LABELS: Record<Role, string> = {
  employee: 'Employee',
  hr_agent: 'HR agent',
  policy_owner: 'Policy owner',
  hr_admin: 'HR admin',
  legal: 'Legal',
};
