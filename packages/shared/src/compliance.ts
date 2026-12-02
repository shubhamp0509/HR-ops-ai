import { z } from 'zod';

export const COMPLIANCE_LABELS = ['compliant', 'conflict', 'missing', 'needs_review'] as const;
export const ComplianceLabelSchema = z.enum(COMPLIANCE_LABELS);
export type ComplianceLabel = z.infer<typeof ComplianceLabelSchema>;

export const SEVERITIES = ['high', 'medium', 'low'] as const;
export const SeveritySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof SeveritySchema>;

/** A flag stays "unassigned" until a named reviewer owns it (PRD AI-16). */
export const FLAG_STATUSES = ['unassigned', 'open', 'accepted', 'dismissed', 'closed'] as const;
export type FlagStatus = (typeof FLAG_STATUSES)[number];

export const REG_DOCUMENT_STATUSES = ['uploaded', 'extracting', 'extracted', 'compared', 'failed'] as const;
export type RegDocumentStatus = (typeof REG_DOCUMENT_STATUSES)[number];

export const OBLIGATION_STATUSES = ['draft', 'confirmed', 'rejected'] as const;
export type ObligationStatus = (typeof OBLIGATION_STATUSES)[number];
