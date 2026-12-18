CREATE TYPE "public"."access_module" AS ENUM('floor', 'cashier', 'technician', 'inventory', 'customers');--> statement-breakpoint
CREATE TABLE "role_access" (
	"role" "user_role" NOT NULL,
	"module" "access_module" NOT NULL,
	"allowed" boolean NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "role_access_role_module_pk" PRIMARY KEY("role","module")
);
