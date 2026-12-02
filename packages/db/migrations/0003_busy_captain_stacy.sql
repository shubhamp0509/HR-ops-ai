ALTER TABLE "escalations" ADD COLUMN "summary_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "summary_prompt_version" text;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "draft_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "draft_citations" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "draft_warnings" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "draft_generated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "ai_error" text;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "ai_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "first_reply_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "escalations" ADD COLUMN "resolved_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "escalations" ADD CONSTRAINT "escalations_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "escalations_conversation_idx" ON "escalations" USING btree ("conversation_id");