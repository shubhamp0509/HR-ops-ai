ALTER TABLE "conversations" ADD COLUMN "title" text DEFAULT 'New conversation' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "retrieval" jsonb;