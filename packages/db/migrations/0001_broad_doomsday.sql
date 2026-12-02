CREATE TABLE "policy_version_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"question" text NOT NULL,
	"results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "policy_versions_policy_idx";--> statement-breakpoint
ALTER TABLE "clauses" ADD COLUMN "page" integer;--> statement-breakpoint
ALTER TABLE "policies" ADD COLUMN "kind" text DEFAULT 'document' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_versions" ADD COLUMN "tag_suggestion" jsonb;--> statement-breakpoint
ALTER TABLE "policy_versions" ADD COLUMN "parse_stats" jsonb;--> statement-breakpoint
ALTER TABLE "policy_versions" ADD COLUMN "ingestion_error" text;--> statement-breakpoint
ALTER TABLE "policy_version_tests" ADD CONSTRAINT "policy_version_tests_version_id_policy_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."policy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_version_tests" ADD CONSTRAINT "policy_version_tests_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "policy_version_tests_version_idx" ON "policy_version_tests" USING btree ("version_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "policy_versions_policy_label_uq" ON "policy_versions" USING btree ("policy_id","version_label");