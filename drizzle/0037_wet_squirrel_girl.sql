ALTER TABLE "cloned_voices" ADD COLUMN "provider" varchar(20) DEFAULT 'apimart' NOT NULL;--> statement-breakpoint
ALTER TABLE "cloned_voices" ADD COLUMN "poyo_stage" varchar(20);--> statement-breakpoint
ALTER TABLE "cloned_voices" ADD COLUMN "poyo_validate_task_id" varchar(255);--> statement-breakpoint
ALTER TABLE "cloned_voices" ADD COLUMN "verify_phrase" text;--> statement-breakpoint
ALTER TABLE "cloned_voices" ADD COLUMN "verification_audio_url" text;