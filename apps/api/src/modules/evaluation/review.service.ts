import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { reviewSamples, type Db } from '@hr/db';
import type { AuthUser, Citation, GradeReviewRequest, ReviewGrade, ReviewItem, ReviewQueue, ReviewReason } from '@hr/shared';
import { DB } from '../../db/db.module';
import { AuditService } from '../audit/audit.service';
import { HRMS_ADAPTER, type HrmsAdapter } from '../hrms/hrms.adapter';

/** PRD: weekly HR review of 200 random answers. */
export const WEEKLY_SAMPLE_SIZE = 200;

type Row = {
  id: string;
  reason: ReviewReason;
  sampled_at: Date;
  reviewed_at: Date | null;
  grade: ReviewGrade | null;
  critical: boolean | null;
  notes: string | null;
  reviewer_id: string | null;
  reviewer_name: string | null;
  answer: string;
  citations: Citation[];
  confidence: number | null;
  answered_at: Date;
  employee_id: string;
  rating: number | null;
  question: string | null;
};

/** The HR review queue: pilot answers (all of them) and the weekly random sample. */
@Injectable()
export class ReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HRMS_ADAPTER) private readonly hrms: HrmsAdapter,
    private readonly audit: AuditService,
  ) {}

  async queue(status: 'pending' | 'reviewed', limit = 50): Promise<ReviewQueue> {
    const result = await this.db.execute<Row>(sql`
      SELECT rs.id, rs.reason, rs.sampled_at, rs.reviewed_at, rs.grade, rs.critical, rs.notes,
             r.id AS reviewer_id, r.name AS reviewer_name,
             m.content AS answer, m.citations, m.confidence, m.created_at AS answered_at,
             u.employee_id, f.rating,
             (SELECT e.content FROM messages e
               WHERE e.conversation_id = m.conversation_id AND e.role = 'employee' AND e.created_at <= m.created_at
               ORDER BY e.created_at DESC LIMIT 1) AS question
      FROM review_samples rs
      JOIN messages m ON m.id = rs.message_id
      JOIN conversations c ON c.id = m.conversation_id
      JOIN users u ON u.id = c.user_id
      LEFT JOIN users r ON r.id = rs.reviewer_user_id
      LEFT JOIN feedback f ON f.message_id = m.id
      WHERE ${status === 'pending' ? sql`rs.reviewed_at IS NULL` : sql`rs.reviewed_at IS NOT NULL`}
      ORDER BY ${status === 'pending' ? sql`rs.sampled_at ASC` : sql`rs.reviewed_at DESC`}
      LIMIT ${limit}`);

    const counts = await this.db.execute<{ pending: number; reviewed: number }>(sql`
      SELECT count(*) FILTER (WHERE reviewed_at IS NULL)::int AS pending,
             count(*) FILTER (WHERE reviewed_at IS NOT NULL)::int AS reviewed
      FROM review_samples`);

    // Current HRMS attributes, not names: enough to judge personalisation.
    const profiles = new Map<string, ReviewItem['profile']>();
    for (const employeeId of new Set(result.rows.map((r) => r.employee_id))) {
      const p = await this.hrms.getProfile(employeeId);
      profiles.set(employeeId, p ? { state: p.state, grade: p.grade, employmentType: p.employmentType, tenureMonths: p.tenureMonths } : null);
    }

    return {
      pending: counts.rows[0]?.pending ?? 0,
      reviewed: counts.rows[0]?.reviewed ?? 0,
      items: result.rows.map((r) => ({
        id: r.id,
        reason: r.reason,
        sampledAt: new Date(r.sampled_at).toISOString(),
        question: r.question,
        answer: r.answer,
        citations: r.citations ?? [],
        confidence: r.confidence,
        profile: profiles.get(r.employee_id) ?? null,
        employeeRating: r.rating,
        answeredAt: new Date(r.answered_at).toISOString(),
        reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
        reviewer: r.reviewer_id ? { id: r.reviewer_id, name: r.reviewer_name ?? 'Unknown' } : null,
        grade: r.grade,
        critical: r.critical,
        notes: r.notes,
      })),
    };
  }

  async grade(user: AuthUser, id: string, body: GradeReviewRequest): Promise<void> {
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(reviewSamples)
        .set({ grade: body.grade, critical: body.critical, notes: body.notes ?? null, reviewerUserId: user.id, reviewedAt: new Date() })
        .where(eq(reviewSamples.id, id))
        .returning({ id: reviewSamples.id, messageId: reviewSamples.messageId });
      if (row) {
        await this.audit.record(
          { actorUserId: user.id, action: 'review.graded', entityType: 'message', entityId: row.messageId, payload: { reviewId: id, grade: body.grade, critical: body.critical } },
          tx,
        );
      }
      return row;
    });
    if (!updated) throw new NotFoundException('Review item not found');
  }

  /** Adds a random sample of last week's answers that aren't already in the queue. */
  async sampleWeekly(size = WEEKLY_SAMPLE_SIZE): Promise<number> {
    const result = await this.db.execute<{ id: string }>(sql`
      INSERT INTO review_samples (message_id, reason)
      SELECT m.id, 'weekly' FROM messages m
      WHERE m.role = 'assistant' AND m.outcome = 'answer' AND m.created_at >= now() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM review_samples rs WHERE rs.message_id = m.id)
      ORDER BY random()
      LIMIT ${size}
      ON CONFLICT (message_id) DO NOTHING
      RETURNING id`);
    return result.rows.length;
  }
}
