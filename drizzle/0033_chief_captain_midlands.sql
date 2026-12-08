ALTER TABLE "tracks" ADD COLUMN "mozart_prompt_strength" integer;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN "mozart_lyrics_strength" integer;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN "mozart_creative_variation" integer;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN "mozart_vocal_gender" varchar(10);