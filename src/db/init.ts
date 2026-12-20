import postgres from "postgres";

function parseDatabaseUrl(url: string) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parseInt(parsed.port || "5432"),
    user: parsed.username,
    password: parsed.password,
    database: parsed.pathname.slice(1),
    ssl: parsed.searchParams.get("sslmode") === "require",
  };
}

const createTablesSql = `
CREATE TABLE IF NOT EXISTS "users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "email" varchar(255) NOT NULL UNIQUE,
  "password" text NOT NULL,
  "name" varchar(255),
  "artist_alias" varchar(255),
  "role" varchar(20) NOT NULL DEFAULT 'user',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "tracks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id"),
  "workspace_id" uuid,
  "title" varchar(255),
  "provider" varchar(50) NOT NULL,
  "provider_model" varchar(50) NOT NULL,
  "prompt" text NOT NULL,
  "lyrics" text,
  "lyrics_timestamps" text,
  "language" varchar(50),
  "instrumental" boolean NOT NULL DEFAULT false,
  "is_collaboration" boolean NOT NULL DEFAULT false,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "audio_url" text,
  "audio_url_hd" text,
  "s3_key" text,
  "s3_key_hd" text,
  "s3_key_mp3" text,
  "s3_key_ogg" text,
  "duration" integer,
  "job_id" varchar(255),
  "credits_used" integer NOT NULL DEFAULT 0,
  "error" text,
  "format" VARCHAR(10) DEFAULT 'mp3',
  "format_hd" VARCHAR(10),
  "cover_url" TEXT,
  "s3_key_cover" TEXT,
  "s3_key_cover_thumb" TEXT,
  "conversion_id" VARCHAR(255),
  "audio_id" VARCHAR(255),
  "wav_job_id" VARCHAR(255),
  "rating" VARCHAR(10),
  "play_count" integer NOT NULL DEFAULT 0,
  "others_play_count" integer NOT NULL DEFAULT 0,
  "release_status" VARCHAR(20) NOT NULL DEFAULT 'concept',
  "publish_date" timestamp,
  "track_dna" text,
  "polls_open_at" timestamp,
  "polls_close_at" timestamp,
  "hidden_at" timestamp,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "track_stems" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "track_id" uuid NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "stem_type" varchar(50) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "job_id" varchar(255),
  "audio_url" text,
  "s3_key" text,
  "format" varchar(10) DEFAULT 'mp3',
  "error" text,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "track_stems_track_id_idx" ON "track_stems"("track_id");
CREATE UNIQUE INDEX IF NOT EXISTS "track_stems_track_id_stem_type_unique" ON "track_stems"("track_id", "stem_type");

CREATE TABLE IF NOT EXISTS "track_masters" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "track_id" uuid NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "variation_category" varchar(20) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "job_id" varchar(255),
  "audio_url" text,
  "s3_key" text,
  "format" varchar(10) DEFAULT 'mp3',
  "error" text,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "track_masters_track_id_idx" ON "track_masters"("track_id");
CREATE UNIQUE INDEX IF NOT EXISTS "track_masters_track_id_variation_unique" ON "track_masters"("track_id", "variation_category");

CREATE TABLE IF NOT EXISTS "workspaces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "parent_workspace_id" uuid REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "folder_gradient" text,
  "is_default" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "workspaces_user_idx" ON "workspaces"("user_id");
CREATE INDEX IF NOT EXISTS "workspaces_parent_idx" ON "workspaces"("parent_workspace_id");
CREATE UNIQUE INDEX IF NOT EXISTS "workspaces_single_default_per_user_idx" ON "workspaces"("user_id") WHERE "is_default" = true;
CREATE UNIQUE INDEX IF NOT EXISTS "tracks_user_provider_audio_id_unique" ON "tracks"("user_id", "provider", "audio_id");

CREATE TABLE IF NOT EXISTS "playlists" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "description" varchar(500),
  "s3_key_cover" varchar(512),
  "s3_key_cover_thumb" varchar(512),
  "is_system" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "playlist_tracks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "playlist_id" uuid NOT NULL REFERENCES "playlists"("id") ON DELETE CASCADE,
  "track_id" uuid NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "playlists_user_id_idx" ON "playlists"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "playlists_user_name_unique" ON "playlists"("user_id", "name");
CREATE INDEX IF NOT EXISTS "playlist_tracks_playlist_idx" ON "playlist_tracks"("playlist_id");
CREATE INDEX IF NOT EXISTS "playlist_tracks_track_idx" ON "playlist_tracks"("track_id");
CREATE UNIQUE INDEX IF NOT EXISTS "playlist_tracks_playlist_position_unique" ON "playlist_tracks"("playlist_id", "position");

CREATE TABLE IF NOT EXISTS "releases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" varchar(255) NOT NULL,
  "type" varchar(20) NOT NULL,
  "kind" varchar(30),
  "artist_name" varchar(255),
  "description" text,
  "cover_url" text,
  "s3_key_cover" text,
  "s3_key_cover_thumb" text,
  "release_date" timestamp,
  "is_public" boolean NOT NULL DEFAULT false,
  "published_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "release_tracks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "release_id" uuid NOT NULL REFERENCES "releases"("id") ON DELETE CASCADE,
  "track_id" uuid NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "releases_user_id_idx" ON "releases"("user_id");
CREATE INDEX IF NOT EXISTS "release_tracks_release_idx" ON "release_tracks"("release_id");
CREATE INDEX IF NOT EXISTS "release_tracks_track_idx" ON "release_tracks"("track_id");
CREATE UNIQUE INDEX IF NOT EXISTS "release_tracks_release_position_unique" ON "release_tracks"("release_id", "position");

CREATE TABLE IF NOT EXISTS "release_polls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "release_id" uuid NOT NULL UNIQUE REFERENCES "releases"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "is_open" boolean NOT NULL DEFAULT true,
  "closes_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "release_poll_options" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "poll_id" uuid NOT NULL REFERENCES "release_polls"("id") ON DELETE CASCADE,
  "track_id" uuid NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "position" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "release_poll_votes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "poll_id" uuid NOT NULL REFERENCES "release_polls"("id") ON DELETE CASCADE,
  "option_id" uuid NOT NULL REFERENCES "release_poll_options"("id") ON DELETE CASCADE,
  "voter_id" varchar(64) NOT NULL,
  "voter_hash" varchar(64),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "release_polls_release_id_idx" ON "release_polls"("release_id");
CREATE INDEX IF NOT EXISTS "release_polls_user_id_idx" ON "release_polls"("user_id");
CREATE INDEX IF NOT EXISTS "release_poll_options_poll_id_idx" ON "release_poll_options"("poll_id");
CREATE UNIQUE INDEX IF NOT EXISTS "release_poll_options_poll_track_unique" ON "release_poll_options"("poll_id", "track_id");
CREATE INDEX IF NOT EXISTS "release_poll_votes_poll_id_idx" ON "release_poll_votes"("poll_id");
CREATE INDEX IF NOT EXISTS "release_poll_votes_option_id_idx" ON "release_poll_votes"("option_id");
CREATE UNIQUE INDEX IF NOT EXISTS "release_poll_votes_poll_voter_unique" ON "release_poll_votes"("poll_id", "voter_id");

CREATE TABLE IF NOT EXISTS "artist_pages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "alias" varchar(255) NOT NULL,
  "slug" varchar(255) NOT NULL,
  "bio" text,
  "bio_nl" text,
  "image_s3_key" text,
  "hero_s3_key" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "artist_pages_user_id_idx" ON "artist_pages"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "artist_pages_user_alias_unique" ON "artist_pages"("user_id", "alias");
CREATE UNIQUE INDEX IF NOT EXISTS "artist_pages_slug_unique" ON "artist_pages"("slug");
ALTER TABLE artist_pages ADD COLUMN IF NOT EXISTS bio_nl text;
ALTER TABLE artist_pages ADD COLUMN IF NOT EXISTS gallery_s3_keys text;

CREATE TABLE IF NOT EXISTS "api_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid REFERENCES "users"("id"),
  "type" varchar(50) NOT NULL,
  "provider" varchar(50) NOT NULL,
  "endpoint" varchar(255) NOT NULL,
  "request" text NOT NULL,
  "response" text,
  "status_code" integer,
  "duration" integer,
  "prompt_tokens" integer,
  "completion_tokens" integer,
  "cached_tokens" integer,
  "cost_usd" double precision,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "key" varchar(255) NOT NULL UNIQUE,
  "value" text NOT NULL
);

CREATE TABLE IF NOT EXISTS "saved_lyrics" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" varchar(255) NOT NULL,
  "lyrics" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "saved_lyrics_user_id_idx" ON "saved_lyrics"("user_id");

CREATE TABLE IF NOT EXISTS "lyric_personas" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "bio" text NOT NULL DEFAULT '',
  "fragments" text NOT NULL DEFAULT '[]',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "lyric_personas_user_id_idx" ON "lyric_personas"("user_id");

CREATE TABLE IF NOT EXISTS "style_presets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "prompt" text NOT NULL,
  "notes" text NOT NULL DEFAULT '',
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "style_presets_user_id_idx" ON "style_presets"("user_id");

CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id"),
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "push_subscriptions_endpoint_unique" ON "push_subscriptions"("endpoint");

CREATE TABLE IF NOT EXISTS "track_dna_votes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "track_id" uuid NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "vocal" real NOT NULL,
  "instrumental" real NOT NULL,
  "atmosphere" real NOT NULL,
  "lyrics" real,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

ALTER TABLE track_dna_votes ALTER COLUMN vocal TYPE real;
ALTER TABLE track_dna_votes ALTER COLUMN instrumental TYPE real;
ALTER TABLE track_dna_votes ALTER COLUMN atmosphere TYPE real;
ALTER TABLE track_dna_votes ALTER COLUMN lyrics TYPE real;

CREATE UNIQUE INDEX IF NOT EXISTS "track_dna_votes_track_user_unique" ON "track_dna_votes"("track_id", "user_id");
CREATE INDEX IF NOT EXISTS "track_dna_votes_track_id_idx" ON "track_dna_votes"("track_id");

CREATE TABLE IF NOT EXISTS "song_archive" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "parent_id" uuid REFERENCES "song_archive"("id") ON DELETE CASCADE,
  "language" varchar(50),
  "title" varchar(255) NOT NULL,
  "lyrics" text NOT NULL DEFAULT '',
  "prompt" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "track_id" uuid REFERENCES "tracks"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "song_archive_user_id_idx" ON "song_archive"("user_id");
CREATE INDEX IF NOT EXISTS "song_archive_track_id_idx" ON "song_archive"("track_id");
CREATE INDEX IF NOT EXISTS "song_archive_parent_id_idx" ON "song_archive"("parent_id");

CREATE TABLE IF NOT EXISTS "cover_images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "entity_type" varchar(20) NOT NULL,
  "entity_id" uuid NOT NULL,
  "s3_key" text NOT NULL,
  "s3_key_thumb" text,
  "position" integer NOT NULL DEFAULT 0,
  "is_main" boolean NOT NULL DEFAULT false,
  "is_generated" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "cover_images_entity_idx" ON "cover_images"("entity_type", "entity_id");
CREATE INDEX IF NOT EXISTS "cover_images_user_idx" ON "cover_images"("user_id");

CREATE TABLE IF NOT EXISTS "track_alignments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "track_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "engine" varchar(30) NOT NULL DEFAULT 'quicklrc',
  "confidence" real,
  "tcl" text,
  "error" text,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "track_alignments_track_id_unique" ON "track_alignments"("track_id");
CREATE INDEX IF NOT EXISTS "track_alignments_user_id_idx" ON "track_alignments"("user_id");

CREATE TABLE IF NOT EXISTS "cloned_voices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "provider" varchar(20) NOT NULL DEFAULT 'apimart',
  "apimart_task_id" varchar(255) NOT NULL,
  "persona_id" varchar(255),
  "poyo_stage" varchar(20),
  "poyo_validate_task_id" varchar(255),
  "verify_phrase" text,
  "verification_audio_url" text,
  "name" varchar(120),
  "styles" varchar(200),
  "describe" text,
  "source_track_id" uuid,
  "is_selected" boolean NOT NULL DEFAULT false,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "source_audio_url" text NOT NULL,
  "error" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "cloned_voices_user_id_idx" ON "cloned_voices"("user_id");

-- Melody DNA: one profile row per artist alias ('' = the account-wide profile)
-- plus the traits a recompute derives from their finished tracks. Mirrors
-- drizzle/0015_melody_dna.sql and drizzle/0030_bitter_marvel_apes.sql — kept
-- here because deployed databases are maintained through initializeDatabase()
-- on boot.
CREATE TABLE IF NOT EXISTS "dna_profiles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "artist_alias" varchar(255) NOT NULL DEFAULT '',
  "name" varchar(160),
  "summary" text,
  "source_count" integer NOT NULL DEFAULT 0,
  "rated_count" integer NOT NULL DEFAULT 0,
  "liked_count" integer NOT NULL DEFAULT 0,
  "disliked_count" integer NOT NULL DEFAULT 0,
  "computed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "dna_profiles_user_alias_unique" ON "dna_profiles"("user_id", "artist_alias");

CREATE TABLE IF NOT EXISTS "dna_traits" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "profile_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "category" varchar(20) NOT NULL,
  "trait_key" varchar(60) NOT NULL,
  "label" varchar(160) NOT NULL,
  "kind" varchar(20) NOT NULL,
  "value_number" real,
  "value_text" text,
  "unit" varchar(20),
  "display" varchar(255),
  "confidence" real NOT NULL DEFAULT 0,
  "source_count" integer NOT NULL DEFAULT 0,
  "weight" real NOT NULL DEFAULT 0,
  "first_seen_at" timestamp NOT NULL DEFAULT now(),
  "last_changed_at" timestamp NOT NULL DEFAULT now(),
  "locked_at" timestamp,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "dna_traits_profile_key_unique" ON "dna_traits"("profile_id", "trait_key");
CREATE INDEX IF NOT EXISTS "dna_traits_user_id_idx" ON "dna_traits"("user_id");

-- Append-only trail of trait changes: one row per recompute in which the value
-- really moved. Mirrors drizzle/0022_dna_trait_history.sql.
CREATE TABLE IF NOT EXISTS "dna_trait_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "profile_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "trait_key" varchar(60) NOT NULL,
  "category" varchar(20) NOT NULL,
  "previous_display" varchar(255),
  "display" varchar(255),
  "previous_number" real,
  "value_number" real,
  "direction" varchar(10) NOT NULL,
  "changed_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "dna_trait_history_profile_key_idx" ON "dna_trait_history"("profile_id", "trait_key");
CREATE INDEX IF NOT EXISTS "dna_trait_history_user_changed_idx" ON "dna_trait_history"("user_id", "changed_at");

-- User corrections, append-only: the current stance per trait is folded from
-- these events at read time (lib/dna/feedback.ts), so a recompute cannot erase
-- them. Mirrors drizzle/0016_dna_feedback.sql.
CREATE TABLE IF NOT EXISTS "dna_feedback_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "profile_id" uuid,
  "trait_key" varchar(60) NOT NULL,
  "category" varchar(20),
  "kind" varchar(20) NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "dna_feedback_events_user_idx" ON "dna_feedback_events"("user_id", "created_at");

-- Calibration duels already asked (pair + answer). The verdict itself is a
-- dna_feedback_events row, this only prevents repeats and counts progress.
-- Mirrors drizzle/0018_dna_calibration.sql.
CREATE TABLE IF NOT EXISTS "dna_calibration_answers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "profile_id" uuid,
  "trait_key" varchar(60) NOT NULL,
  "track_a_id" uuid NOT NULL,
  "track_b_id" uuid NOT NULL,
  "choice" varchar(10) NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "dna_calibration_answers_user_idx" ON "dna_calibration_answers"("user_id", "created_at");

-- Habits from the Studio: one row per generation request. Append-only, and
-- deliberately separate from tracks (a habit is about the action, and some
-- providers insert their own track row) and from dna_traits (replaced on every
-- recompute). Mirrors drizzle/0027_green_ezekiel_stane.sql and schema.ts.
CREATE TABLE IF NOT EXISTS "generation_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "provider" varchar(50) NOT NULL,
  "provider_model" varchar(50),
  "origin" varchar(20) NOT NULL,
  "mode" varchar(10) NOT NULL,
  "edited" boolean NOT NULL DEFAULT false,
  "artist_alias" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "generation_events_user_created_idx" ON "generation_events"("user_id", "created_at");

CREATE INDEX IF NOT EXISTS "tracks_user_id_idx" ON "tracks"("user_id");
CREATE INDEX IF NOT EXISTS "tracks_user_id_status_idx" ON "tracks"("user_id", "status");
CREATE INDEX IF NOT EXISTS "tracks_status_idx" ON "tracks"("status");
CREATE INDEX IF NOT EXISTS "tracks_user_id_created_at_idx" ON "tracks"("user_id", "created_at");
`;

// These ALTER TABLE statements handle existing databases. On fresh installs,
// the columns above are already in createTablesSql. IF NOT EXISTS makes this safe either way.
const alterApiLogsSql = `
ALTER TABLE api_logs ADD COLUMN IF NOT EXISTS prompt_tokens integer;
ALTER TABLE api_logs ADD COLUMN IF NOT EXISTS completion_tokens integer;
ALTER TABLE api_logs ADD COLUMN IF NOT EXISTS cached_tokens integer;
ALTER TABLE api_logs ADD COLUMN IF NOT EXISTS cost_usd double precision;
-- A cloned voice can be named after APIMart produced its persona (asked in a
-- dialog on the track card). Existing rows simply keep an empty label.
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS name varchar(120);
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS is_selected boolean NOT NULL DEFAULT false;
-- Persona metadata asked for before the clone is submitted, plus the track it
-- came from (null for a direct audio upload).
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS styles varchar(200);
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS "describe" text;
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS source_track_id uuid;
-- Which clone is the user's own voice (at most one). Melody DNA needs it to
-- tell "your own voice" from a clone of someone else; before this column every
-- clone counted as "your cloned voice". Existing rows stay false until the user
-- marks one in Settings.
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS is_own_voice boolean NOT NULL DEFAULT false;
-- PoYo Suno Voice: existing voices stay APIMart personas. PoYo rows track the
-- validation phrase and the stage of the voice flow in the same table.
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS provider varchar(20) NOT NULL DEFAULT 'apimart';
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS poyo_stage varchar(20);
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS poyo_validate_task_id varchar(255);
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS verify_phrase text;
ALTER TABLE cloned_voices ADD COLUMN IF NOT EXISTS verification_audio_url text;
`;

// Melody DNA trait timestamps and locks (see schema.ts dnaTraits): additive and
// idempotent, so deployed databases pick them up on boot.
const alterDnaSql = `
ALTER TABLE dna_traits ADD COLUMN IF NOT EXISTS first_seen_at timestamp NOT NULL DEFAULT now();
ALTER TABLE dna_traits ADD COLUMN IF NOT EXISTS last_changed_at timestamp NOT NULL DEFAULT now();
ALTER TABLE dna_traits ADD COLUMN IF NOT EXISTS locked_at timestamp;
-- Per-alias DNA: '' is the account-wide profile, any other value only counts
-- tracks whose artist_name matches. The old per-user unique index would block a
-- second profile per account, so it is replaced rather than amended.
ALTER TABLE dna_profiles ADD COLUMN IF NOT EXISTS artist_alias varchar(255) NOT NULL DEFAULT '';
DROP INDEX IF EXISTS "dna_profiles_user_unique";
CREATE UNIQUE INDEX IF NOT EXISTS "dna_profiles_user_alias_unique" ON "dna_profiles"("user_id", "artist_alias");
ALTER TABLE dna_feedback_events ADD COLUMN IF NOT EXISTS profile_id uuid;
ALTER TABLE dna_calibration_answers ADD COLUMN IF NOT EXISTS profile_id uuid;
ALTER TABLE generation_events ADD COLUMN IF NOT EXISTS artist_alias varchar(255);
CREATE TABLE IF NOT EXISTS "dna_trait_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "profile_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "trait_key" varchar(60) NOT NULL,
  "category" varchar(20) NOT NULL,
  "previous_display" varchar(255),
  "display" varchar(255),
  "previous_number" real,
  "value_number" real,
  "direction" varchar(10) NOT NULL,
  "changed_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "dna_trait_history_profile_key_idx" ON "dna_trait_history"("profile_id", "trait_key");
CREATE INDEX IF NOT EXISTS "dna_trait_history_user_changed_idx" ON "dna_trait_history"("user_id", "changed_at");
-- Custom APIMart models trained from the user's own tracks (see schema.ts
-- dnaModels): one row per training job, keyed by APIMart's task id first and its
-- model id once the job completes.
CREATE TABLE IF NOT EXISTS "dna_models" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "apimart_task_id" varchar(255) NOT NULL,
  "model_id" varchar(255),
  "name" varchar(160) NOT NULL,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "training_track_ids" text NOT NULL,
  "training_track_count" integer DEFAULT 0 NOT NULL,
  "dna_profile_name" varchar(160),
  "dna_profile_computed_at" timestamp,
  "training_dna_snapshot" text,
  "is_selected" boolean DEFAULT false NOT NULL,
  "error" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "dna_models_user_id_idx" ON "dna_models"("user_id");
-- Which model shaped a track, mutually exclusive with voice_id (persona).
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS dna_model_id uuid;
`;

const alterTracksSql = `
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS format VARCHAR(10) DEFAULT 'mp3';
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS hidden_at timestamp;
CREATE INDEX IF NOT EXISTS tracks_user_id_created_at_hidden_idx ON tracks USING btree (user_id, created_at) WHERE hidden_at IS NULL;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS format_hd VARCHAR(10);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS cover_url TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS s3_key_cover TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS s3_key_cover_thumb TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS audio_id VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS audio_url_hd TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS s3_key_hd TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS rating VARCHAR(10);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS play_count integer NOT NULL DEFAULT 0;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS others_play_count integer NOT NULL DEFAULT 0;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS wav_job_id VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS conversion_id VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS workspace_id uuid;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS lyrics_timestamps TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS composer_name VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS writer_name VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS translated_lyrics TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS translated_language VARCHAR(50);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS s3_key_mp3 TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS s3_key_ogg TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS wav_retry_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS wav_retry_count integer NOT NULL DEFAULT 0;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS artist_name VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS suno_style_influence integer;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS suno_weirdness integer;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS suno_variety VARCHAR(10);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS suno_max_mode boolean NOT NULL DEFAULT false;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS suno_audio_format VARCHAR(10);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS melody_genie_artist_influence VARCHAR(255);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS melody_genie_additions TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS melody_genie_style_influence integer;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS melody_genie_dna_influence boolean NOT NULL DEFAULT false;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS mozart_prompt_strength integer;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS mozart_lyrics_strength integer;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS mozart_creative_variation integer;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS mozart_vocal_gender VARCHAR(10);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS vocal_gender VARCHAR(10);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS own_voice boolean;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS voice_id uuid;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS voice_name VARCHAR(120);
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS s3_key_license TEXT;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS deleted_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS voted_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS release_status VARCHAR(20) NOT NULL DEFAULT 'concept';
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS publish_date timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS track_dna text;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS audio_dna text;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS advanced_dna text;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS polls_open_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS polls_close_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS completed_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS is_collaboration boolean NOT NULL DEFAULT false;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS archived_at timestamp;
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS dna_prompt_hint text;
CREATE INDEX IF NOT EXISTS "tracks_archived_at_idx" ON "tracks"("archived_at");
CREATE INDEX IF NOT EXISTS "tracks_release_status_status_idx" ON "tracks"("release_status", "status");
ALTER TABLE track_stems ADD COLUMN IF NOT EXISTS completed_at timestamp;
CREATE UNIQUE INDEX IF NOT EXISTS "tracks_user_provider_audio_id_unique" ON "tracks"("user_id", "provider", "audio_id");
CREATE UNIQUE INDEX IF NOT EXISTS "playlists_user_name_unique" ON "playlists"("user_id", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "playlist_tracks_playlist_position_unique" ON "playlist_tracks"("playlist_id", "position");
`;

const alterUsersSql = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS artist_alias varchar(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS composer_alias varchar(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS writer_alias varchar(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role varchar(20) NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image_url text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS hero_image_url text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS composer_aliases text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS writer_aliases text;
`;

// Handles existing databases where playlists was created before these columns existed.
const alterPlaylistsSql = `
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS description varchar(500);
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS s3_key_cover varchar(512);
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS s3_key_cover_thumb varchar(512);
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false;
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS published_at timestamp;
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS discover_order integer;
`;

// releases gained these after the table's CREATE was written; is_spotlight in
// particular is selected by lib/releases.ts, so a database without it breaks
// the releases page outright.
const alterReleasesSql = `
ALTER TABLE releases ADD COLUMN IF NOT EXISTS writer_name varchar(255);
ALTER TABLE releases ADD COLUMN IF NOT EXISTS composer_name varchar(255);
ALTER TABLE releases ADD COLUMN IF NOT EXISTS credits text;
ALTER TABLE releases ADD COLUMN IF NOT EXISTS is_spotlight boolean NOT NULL DEFAULT false;
`;

const tracksWorkspaceFkSql = `
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tracks_workspace_id_workspaces_id_fk'
  ) THEN
    ALTER TABLE tracks
      ADD CONSTRAINT tracks_workspace_id_workspaces_id_fk
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
      ON DELETE SET NULL;
  END IF;
END
$$;
`;

// The "songs" concept (grouping track variants for the old voting/Song-DNA
// feature) has been removed in favor of per-track DNA — subfolders now live
// entirely on the "workspaces" table via parent_workspace_id. Drop the
// leftover table/column on every boot so existing databases catch up.
const dropSongsSql = `
DROP TABLE IF EXISTS songs CASCADE;
ALTER TABLE tracks DROP COLUMN IF EXISTS song_id;
`;

// Stamps completed_at the moment a generation job (track or stem — and any
// future job table with the same status/completed_at shape, e.g. mastering)
// first transitions into a terminal status, so "generation duration" is just
// completed_at - created_at with no per-webhook bookkeeping required. Resets
// completed_at to NULL if a retry moves the row back out of a terminal
// status, so the next completion gets a fresh duration.
const completedAtTriggerSql = `
CREATE OR REPLACE FUNCTION set_completed_at() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IN ('done', 'completed', 'failed') AND OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.completed_at := now();
  ELSIF NEW.status NOT IN ('done', 'completed', 'failed') AND OLD.status IN ('done', 'completed', 'failed') THEN
    NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tracks_set_completed_at ON tracks;
CREATE TRIGGER tracks_set_completed_at
  BEFORE UPDATE ON tracks
  FOR EACH ROW
  EXECUTE FUNCTION set_completed_at();

DROP TRIGGER IF EXISTS track_stems_set_completed_at ON track_stems;
CREATE TRIGGER track_stems_set_completed_at
  BEFORE UPDATE ON track_stems
  FOR EACH ROW
  EXECUTE FUNCTION set_completed_at();

DROP TRIGGER IF EXISTS track_masters_set_completed_at ON track_masters;
CREATE TRIGGER track_masters_set_completed_at
  BEFORE UPDATE ON track_masters
  FOR EACH ROW
  EXECUTE FUNCTION set_completed_at();
`;

// One-off repair, safe to repeat: a public release is live, so every track on it
// must be published too. Tracks added after a release went public used to keep
// their draft status, which hid them from /api/discover/releases (it filters on
// release_status = 'published') and left an "Unreleased" badge in the owner view.
const repairReleaseTrackStatusSql = `
UPDATE tracks AS t
SET release_status = 'published',
    publish_date = COALESCE(t.publish_date, now()),
    updated_at = now()
FROM release_tracks AS rt
JOIN releases AS r ON r.id = rt.release_id
WHERE rt.track_id = t.id
  AND r.is_public = true
  AND t.release_status <> 'published'
`;

// Fase 4 appended the Melody DNA hint to the style string before generation,
// which meant the hint ended up inside tracks.prompt and travelled back into
// Reuse Prompt. New tracks keep them apart (dna_prompt_hint); this moves the
// hint out of prompts stored by an older build. Idempotent: after the first
// pass no prompt still carries the marker, so the WHERE matches nothing.
const stripDnaPromptHintSql = `
UPDATE tracks
SET dna_prompt_hint = substring(prompt FROM ',\\s*Melody DNA: (.*)$'),
    prompt = regexp_replace(prompt, ',\\s*Melody DNA: .*$', ''),
    updated_at = now()
WHERE dna_prompt_hint IS NULL
  AND prompt LIKE '%, Melody DNA: %'
`;

async function executeSqlStatements(client: postgres.Sql, sqlBlob: string) {
  const statements = sqlBlob
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);

  for (const statement of statements) {
    await client.unsafe(`${statement};`);
  }
}

export async function initializeDatabase(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set");
    return;
  }

  const config = parseDatabaseUrl(databaseUrl);
  const targetDb = config.database;
  if (!targetDb) {
    console.error("No database name found in DATABASE_URL");
    return;
  }

  const postgresUrl = `postgres://${config.user}:${config.password}@${config.host}:${config.port}/postgres`;
  const client = postgres(postgresUrl);

  try {
    const result = await client`SELECT 1 FROM pg_database WHERE datname = ${targetDb}`;

    if (result.length === 0) {
      console.log(`Database "${targetDb}" does not exist, creating...`);
      await client.unsafe(`CREATE DATABASE "${targetDb}"`);
      console.log(`Database "${targetDb}" created successfully`);
    } else {
      console.log(`Database "${targetDb}" already exists`);
    }
  } catch (error) {
    console.error("Error checking/creating database:", error);
  } finally {
    await client.end();
  }

  const targetClient = postgres(databaseUrl);

  try {
    await executeSqlStatements(targetClient, createTablesSql);
    await executeSqlStatements(targetClient, alterApiLogsSql);
    await executeSqlStatements(targetClient, alterUsersSql);
    await executeSqlStatements(targetClient, alterTracksSql);
    await executeSqlStatements(targetClient, alterDnaSql);
    await targetClient.unsafe(stripDnaPromptHintSql);
    await executeSqlStatements(targetClient, alterPlaylistsSql);
    await executeSqlStatements(targetClient, alterReleasesSql);
    await targetClient.unsafe(tracksWorkspaceFkSql);
    await executeSqlStatements(targetClient, dropSongsSql);
    await targetClient.unsafe(repairReleaseTrackStatusSql);
    await targetClient.unsafe(completedAtTriggerSql);
    console.log("Database schema ensured (tables, indexes, columns, constraints)");
  } catch (error) {
    console.error("Error ensuring database schema:", error);
  } finally {
    await targetClient.end();
  }
}
