ALTER TABLE "tickets" DROP CONSTRAINT "tickets_status_check";
--> statement-breakpoint
UPDATE "tickets" SET "status" = 'draft' WHERE "status" = 'open';
--> statement-breakpoint
ALTER TABLE "tickets" ALTER COLUMN "status" SET DEFAULT 'draft';
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_status_check" CHECK ("tickets"."status" in ('draft', 'submitted', 'in_review', 'approved', 'rejected', 'in_progress', 'done'));
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"actor_id" uuid,
	"actor_name" varchar(100),
	"actor_role" varchar(16),
	"action" varchar(64) NOT NULL,
	"target_type" varchar(16) NOT NULL,
	"target_id" uuid,
	"target_label" varchar(254) NOT NULL,
	"project_id" uuid,
	"from_status" varchar(32),
	"to_status" varchar(32),
	"reason" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip" varchar(64),
	CONSTRAINT "audit_logs_action_check" CHECK ("audit_logs"."action" in ('auth.login', 'auth.login_failed', 'auth.logout', 'project.create', 'project.update', 'project.delete', 'ticket.create', 'ticket.update', 'ticket.delete', 'ticket.transition', 'comment.create', 'comment.delete')),
	CONSTRAINT "audit_logs_target_type_check" CHECK ("audit_logs"."target_type" in ('user', 'project', 'ticket', 'comment'))
);
--> statement-breakpoint
CREATE TABLE "ticket_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"action" varchar(32) NOT NULL,
	"from_status" varchar(32) NOT NULL,
	"to_status" varchar(32) NOT NULL,
	"reason" text,
	"actor_id" uuid NOT NULL,
	"actor_role" varchar(16) NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ticket_transitions_action_check" CHECK ("ticket_transitions"."action" in ('submit', 'start_review', 'approve', 'reject', 'return', 'start_work', 'complete')),
	CONSTRAINT "ticket_transitions_from_status_check" CHECK ("ticket_transitions"."from_status" in ('draft', 'submitted', 'in_review', 'approved', 'rejected', 'in_progress', 'done')),
	CONSTRAINT "ticket_transitions_to_status_check" CHECK ("ticket_transitions"."to_status" in ('draft', 'submitted', 'in_review', 'approved', 'rejected', 'in_progress', 'done')),
	CONSTRAINT "ticket_transitions_actor_role_check" CHECK ("ticket_transitions"."actor_role" in ('admin', 'manager', 'member', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ticket_transitions" ADD CONSTRAINT "ticket_transitions_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ticket_transitions" ADD CONSTRAINT "ticket_transitions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "audit_logs_occurred_at_id_idx" ON "audit_logs" USING btree ("occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "audit_logs_target_idx" ON "audit_logs" USING btree ("target_type","target_id");
--> statement-breakpoint
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs" USING btree ("actor_id");
--> statement-breakpoint
CREATE INDEX "audit_logs_project_id_idx" ON "audit_logs" USING btree ("project_id");
--> statement-breakpoint
CREATE INDEX "audit_logs_action_idx" ON "audit_logs" USING btree ("action");
--> statement-breakpoint
CREATE INDEX "ticket_transitions_ticket_id_created_at_idx" ON "ticket_transitions" USING btree ("ticket_id","created_at");
