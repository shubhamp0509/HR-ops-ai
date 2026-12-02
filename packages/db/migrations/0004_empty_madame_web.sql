ALTER TABLE "eval_runs" ALTER COLUMN "status" SET DEFAULT 'queued';--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "forbidden_facts" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_results" ADD COLUMN "critical" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_results" ADD COLUMN "warnings" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_results" ADD COLUMN "confidence" real;--> statement-breakpoint
ALTER TABLE "eval_results" ADD COLUMN "sensitivity" real;--> statement-breakpoint
ALTER TABLE "eval_results" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "datasets" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "dataset_hash" text;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "case_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "passed_count" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "breakdown" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "latency_ms" jsonb;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "error" text;--> statement-breakpoint
CREATE UNIQUE INDEX "review_samples_message_uq" ON "review_samples" USING btree ("message_id");