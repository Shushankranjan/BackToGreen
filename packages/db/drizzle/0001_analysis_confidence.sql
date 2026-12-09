CREATE TYPE "public"."analysis_confidence" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
ALTER TABLE "analyses" ADD COLUMN "confidence" "analysis_confidence";