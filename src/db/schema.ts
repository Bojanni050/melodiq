import {
  pgTable,
  varchar,
  text,
  timestamp,
  boolean,
  integer,
  real,
  uuid,
  index,
  uniqueIndex,
  doublePrecision,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  password: text("password").notNull(),
  name: varchar("name", { length: 255 }),
  artistAlias: varchar("artist_alias", { length: 255 }),
  // Additional artist aliases beyond the primary one above, stored as a JSON
  // array of strings (fixed at MAX_ARTIST_ALIASES slots for now — see
  // lib/artist-aliases.ts, which is also what the account settings UI reads).
  // artistAlias always mirrors the first entry so existing "unknown artist"
  // fallback logic across the app keeps working unchanged.
  artistAliases: text("artist_aliases"),
  composerAlias: varchar("composer_alias", { length: 255 }),
  writerAlias: varchar("writer_alias", { length: 255 }),
  // Extra composer / writer aliases as JSON arrays (MAX_COMPOSER_ALIASES /
  // MAX_WRITER_ALIASES slots). The scalar composerAlias/writerAlias above
  // mirror the first slot, so existing fallbacks keep working unchanged.
  composerAliases: text("composer_aliases"),
  writerAliases: text("writer_aliases"),
  bio: text("bio"),
  profileImageUrl: text("profile_image_url"),
  heroImageUrl: text("hero_image_url"),
  role: varchar("role", { length: 20 }).default("user").notNull(),
  // UI language ("en" | "nl") — also passed to LLM analysis prompts (Advanced
  // Track DNA etc.) so generated text matches the interface language.
  language: varchar("language", { length: 5 }).default("en").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  tracks: many(tracks),
  playlists: many(playlists),
  releases: many(releases),
  apiLogs: many(apiLogs),
  clonedVoices: many(clonedVoices),
  artistPages: many(artistPages),
}));

// A public artist page is the per-alias showcase: one account can act under
// several artist names (users.artistAliases), and each of those names gets its
// own page at /artist/[slug] with its own bio and artwork. The page never owns
// tracks — it collects them by matching tracks.artist_name against `alias`, so
// which tracks appear stays driven by the track's own artist name instead of a
// second, hand-maintained list that could drift.
export const artistPages = pgTable("artist_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  // The artist name this page presents. Mirrors one entry of
  // users.artistAliases at creation time; deliberately not a foreign key to
  // that JSON array, so renaming an alias can't silently break or rewrite a
  // published URL — the page keeps the name it was created with.
  alias: varchar("alias", { length: 255 }).notNull(),
  // Public URL segment, unique across all pages. Slugified from the alias and
  // made unique with a numeric suffix on collision (see slugifyArtistPageSlug).
  slug: varchar("slug", { length: 255 }).notNull(),
  // Page-specific copy and artwork. Both nullable on purpose: the public page
  // falls back to the owner's account bio / profile image when empty, so a
  // page created with zero extra input still looks complete.
  bio: text("bio"),
  // Dutch version of the page bio. The public page picks by visitor language
  // and falls back to the other language when one is empty.
  bioNl: text("bio_nl"),
  // Short bio (one or two lines) under the artist name in the hero. Kept apart
  // from the long bio so the hero stays punchy while the Biography section
  // keeps the full story; same language fallback as bio/bioNl.
  bioShort: text("bio_short"),
  bioShortNl: text("bio_short_nl"),
  imageS3Key: text("image_s3_key"),
  heroS3Key: text("hero_s3_key"),
  // Photo gallery: JSON array of S3 keys in display order (see parseGalleryKeys
  // in lib/artist-pages.ts). A text column rather than a child table because the
  // gallery is small, capped, and only ever read and written as one list.
  galleryS3Keys: text("gallery_s3_keys"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("artist_pages_user_id_idx").on(table.userId),
  uniqueIndex("artist_pages_user_alias_unique").on(table.userId, table.alias),
  uniqueIndex("artist_pages_slug_unique").on(table.slug),
]);

export const artistPagesRelations = relations(artistPages, ({ one }) => ({
  user: one(users, {
    fields: [artistPages.userId],
    references: [users.id],
  }),
}));

export const clonedVoices = pgTable("cloned_voices", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  // Which provider owns the voice. Existing rows are APIMart personas; PoYo
  // voices use the suno-voice-* flow and must stay with PoYo generations.
  provider: varchar("provider", { length: 20 }).default("apimart").notNull(),
  // Active provider task id. APIMart: the createVoice/persona task. PoYo: the
  // current stage's task id (validate/regenerate → voice generate → check).
  apimartTaskId: varchar("apimart_task_id", { length: 255 }).notNull(),
  personaId: varchar("persona_id", { length: 255 }),
  // PoYo Suno Voice state. The sample task (validate) is kept separately so
  // an expired verification phrase can be regenerated; the rest of the stage
  // lives in apimartTaskId as it changes.
  poyoStage: varchar("poyo_stage", { length: 20 }),
  poyoValidateTaskId: varchar("poyo_validate_task_id", { length: 255 }),
  verifyPhrase: text("verify_phrase"),
  verificationAudioUrl: text("verification_audio_url"),
  // User-given label, asked for before the persona is submitted. Nullable
  // because rows created before the dialog asked for a name (or a direct API
  // call) are still usable; the Studio can name them later.
  name: varchar("name", { length: 120 }),
  // APIMart's own persona descriptors. `styles` and `describe` are sent with
  // the persona request when the user fills them in; for the createVoice route
  // (an audio upload) APIMart takes neither, so they stay local labels there.
  styles: varchar("styles", { length: 200 }),
  describe: text("describe"),
  // Track the voice was cloned from — null for a direct audio upload. Kept so
  // the voice list can say where a voice came from after the fact.
  sourceTrackId: uuid("source_track_id"),
  // The one voice the Studio sends as persona_id — at most one per user. The
  // first voice to complete auto-selects itself (so existing users keep their
  // sound), but once the user picks one explicitly, later clones never steal
  // the selection.
  isSelected: boolean("is_selected").notNull().default(false),
  // The one clone in the library that is the user's own voice — at most one per
  // user, enforced by the route like `is_selected` above. Melody DNA reads it to
  // separate "your own voice" from a clone of someone else: `own_voice` on a
  // track only says that *a* clone sang it, and Lizza or Roos count there too.
  isOwnVoice: boolean("is_own_voice").notNull().default(false),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  sourceAudioUrl: text("source_audio_url").notNull(),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("cloned_voices_user_id_idx").on(table.userId),
]);

export const clonedVoicesRelations = relations(clonedVoices, ({ one }) => ({
  user: one(users, {
    fields: [clonedVoices.userId],
    references: [users.id],
  }),
}));

export const tracks = pgTable("tracks", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  workspaceId: uuid("workspace_id"),
  title: varchar("title", { length: 255 }),
  provider: varchar("provider", { length: 50 }).notNull(),
  providerModel: varchar("provider_model", { length: 50 }).notNull(),
  prompt: text("prompt").notNull(),
  // Melody DNA hint that was appended to `prompt` when this track was sent to
  // the provider (null = no DNA influence, or a pre-fase-4 track). Kept apart
  // so `prompt` stays exactly what the user wrote — Reuse Prompt, edits and
  // cover art should never inherit the hint.
  dnaPromptHint: text("dna_prompt_hint"),
  lyrics: text("lyrics"),
  lyricsTimestamps: text("lyrics_timestamps"),
  language: varchar("language", { length: 50 }),
  translatedLyrics: text("translated_lyrics"),
  translatedLanguage: varchar("translated_language", { length: 50 }),
  instrumental: boolean("instrumental").default(false).notNull(),
  // Vocal gender chosen at generation ("female" | "male"; null = auto/unknown,
  // e.g. pre-migration tracks). Restored into the Studio by Reuse Prompt.
  vocalGender: varchar("vocal_gender", { length: 10 }),
  // True when this generation sent the user's cloned voice as persona_id.
  // Nullable on purpose: null means "not known / not applicable" (instrumentals,
  // providers without persona support, and tracks from before this column), so
  // the DNA ratio only counts tracks that could have answered the question.
  ownVoice: boolean("own_voice"),
  // Which cloned voice sang it. Kept next to own_voice so "Favorite voices" can
  // rank by actual use instead of library order; null means the same as for
  // own_voice (instrumental, provider without persona support, or pre-migration).
  voiceId: uuid("voice_id"),
  // Snapshot of that voice's name at generation time. The row above can be
  // deleted (the user removes a cloned voice), and voice_id has no foreign key,
  // so joining cloned_voices later loses the name. The track keeps its own copy
  // so the track list can still say which voice sang it.
  voiceName: varchar("voice_name", { length: 120 }),
  // The DNA model (APIMart custom model trained on this user's own catalogue)
  // that generated this track. APIMart allows either a persona or a custom
  // model, never both, so this is the model counterpart of voice_id.
  dnaModelId: uuid("dna_model_id"),
  isCollaboration: boolean("is_collaboration").default(false).notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  audioUrl: text("audio_url"),
  audioUrlHd: text("audio_url_hd"),
  s3Key: text("s3_key"),
  s3KeyHd: text("s3_key_hd"),
  s3KeyMp3: text("s3_key_mp3"),
  s3KeyOgg: text("s3_key_ogg"),
  format: varchar("format", { length: 10 }).default("mp3"),
  formatHd: varchar("format_hd", { length: 10 }),
  duration: integer("duration"),
  jobId: varchar("job_id", { length: 255 }),
  conversionId: varchar("conversion_id", { length: 255 }),
  audioId: varchar("audio_id", { length: 255 }),
  wavJobId: varchar("wav_job_id", { length: 255 }),
  wavRetryAt: timestamp("wav_retry_at"),
  wavRetryCount: integer("wav_retry_count").default(0).notNull(),
  // True only when the user explicitly clicked "Convert to WAV" on this
  // track. Distinguishes genuine requests from wavJobId values left over
  // from the old auto-conversion behavior, so bulk/passive polling never
  // surfaces tracks nobody asked to convert.
  wavUserRequested: boolean("wav_user_requested").default(false).notNull(),
  creditsUsed: integer("credits_used").default(0).notNull(),
  error: text("error"),
  coverUrl: text("cover_url"),
  s3KeyCover: text("s3_key_cover"),
  s3KeyCoverThumb: text("s3_key_cover_thumb"),
  artistName: varchar("artist_name", { length: 255 }),
  composerName: varchar("composer_name", { length: 255 }),
  writerName: varchar("writer_name", { length: 255 }),
  sunoStyleInfluence: integer("suno_style_influence"),
  sunoWeirdness: integer("suno_weirdness"),
  // APIMart Suno v6 options. Variety/audio format are recorded on an uploaded
  // track whose source is Suno v6 (see the upload panel); Max mode is also
  // written by dispatchApimart/dispatchApimartInspo for generated tracks.
  sunoVariety: varchar("suno_variety", { length: 10 }),
  // Suno Max mode (APIMart only): true when the generation (or an upload of a
  // Suno v6 track) used Max. PoYo has no Max mode, so it stays false there.
  sunoMaxMode: boolean("suno_max_mode").default(false).notNull(),
  sunoAudioFormat: varchar("suno_audio_format", { length: 10 }),
  // Melody Genie options recorded on an uploaded track whose source is Melody
  // Genie (see the upload panel): the artist that steered the sound, the extra
  // additions given to the generator, the style-influence slider (1 = freer,
  // 100 = exactly their sound) and the "influence with my DNA" toggle. Not used
  // for generation.
  melodyGenieArtistInfluence: varchar("melody_genie_artist_influence", { length: 255 }),
  melodyGenieAdditions: text("melody_genie_additions"),
  melodyGenieStyleInfluence: integer("melody_genie_style_influence"),
  melodyGenieDnaInfluence: boolean("melody_genie_dna_influence").default(false).notNull(),
  // Mozart AI options recorded on an uploaded track whose source is Mozart.
  // The three sliders mirror the web app's Advanced panel as five stops
  // (0/25/50/75/100): prompt strength (loose→close), lyrics strength
  // (loose→exact) and creative variation (consistent→surprising). Not used
  // for generation.
  mozartPromptStrength: integer("mozart_prompt_strength"),
  mozartLyricsStrength: integer("mozart_lyrics_strength"),
  mozartCreativeVariation: integer("mozart_creative_variation"),
  // "auto" | "female" | "male" | "neutral"; null = instrumental/unknown.
  mozartVocalGender: varchar("mozart_vocal_gender", { length: 10 }),
  s3KeyLicense: text("s3_key_license"),
  rating: varchar("rating", { length: 10 }),
  playCount: integer("play_count").default(0).notNull(),
  // Plays via the public Discover feed (anyone browsing /discover), tracked
  // separately from playCount (plays via the owner's own Library/Studio/
  // Workspaces views) — see mediaBase() in Player.tsx for the routing split.
  othersPlayCount: integer("others_play_count").default(0).notNull(),
  votedAt: timestamp("voted_at"),
  releaseStatus: varchar("release_status", { length: 20 }).default("concept").notNull(),
  publishDate: timestamp("publish_date"),
  trackDna: text("track_dna"),
  // Auto-computed Track DNA (tempo/key/energy/loudness from audio-features.ts,
  // atmosphere tags + lyrics score from LLM) — JSON, replaces track_dna_votes.
  audioDna: text("audio_dna"),
  // On-demand Advanced DNA analysis (LLM deep-dive into lyrics + composition),
  // stored as JSON so it survives page reloads. Written by the analyze-advanced
  // API route the first time the user requests the analysis.
  advancedDna: text("advanced_dna"),
  pollsOpenAt: timestamp("polls_open_at"),
  pollsCloseAt: timestamp("polls_close_at"),
  // Archiveren bewaart alleen de originele mp3 (s3Key) en verwijdert de
  // HD/WAV-versie, stems en masters. Gearchiveerde tracks zijn niet
  // afspeelbaar en niet bruikbaar in releases. Zie src/lib/archive-guards.ts.
  // Verborgen: track is alleen zichtbaar in het Archief-tabblad. Anders dan
  // archivedAt wordt hier NIETS verwijderd — HD/WAV, stems, masters en de mp3
  // blijven in S3 staan, dus volledig omkeerbaar. Los van archivedAt: een track
  // kan verborgen én gearchiveerd zijn, en herstellen is per staat afzonderlijk.
  hiddenAt: timestamp("hidden_at"),
  archivedAt: timestamp("archived_at"),
  deletedAt: timestamp("deleted_at"),
  // Bescherming tegen archiveren, gezet vanuit de Smart Archive. Een track met
  // deze vlag wordt bij (bulk)archiveren overgeslagen; er wordt niets aan de
  // track zelf gewijzigd. Standaard false, dus opt-in per track.
  doNotArchive: boolean("do_not_archive").default(false).notNull(),
  // Stamped by a DB trigger (see init.ts) the moment status first transitions
  // into "done"/"failed" — createdAt to completedAt is the generation time.
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("tracks_user_id_idx").on(table.userId),
  index("tracks_user_id_status_idx").on(table.userId, table.status),
  index("tracks_status_idx").on(table.status),
  index("tracks_user_id_created_at_idx").on(table.userId, table.createdAt),
  index("tracks_archived_at_idx").on(table.archivedAt),
  // Covers the default Library query (userId + deletedAt/archivedAt/hiddenAt
  // all null, ordered by createdAt). The hiddenAt check is only meaningful
  // while the vast majority of rows are visible, so a partial index on the
  // common case is far smaller than a full one.
  index("tracks_user_id_created_at_hidden_idx").on(table.userId, table.createdAt).where(sql`${table.hiddenAt} IS NULL`),
  // Public Discover feed filters on release_status + status; without this it
  // fell back to the status index and re-checked every done track.
  index("tracks_release_status_status_idx").on(table.releaseStatus, table.status),
  uniqueIndex("tracks_user_provider_audio_id_unique").on(table.userId, table.provider, table.audioId),
]);

export const trackStems = pgTable("track_stems", {
  id: uuid("id").primaryKey().defaultRandom(),
  trackId: uuid("track_id").notNull(),
  userId: uuid("user_id").notNull(),
  stemType: varchar("stem_type", { length: 50 }).notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  jobId: varchar("job_id", { length: 255 }),
  audioUrl: text("audio_url"),
  s3Key: text("s3_key"),
  format: varchar("format", { length: 10 }).default("mp3"),
  error: text("error"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("track_stems_track_id_idx").on(table.trackId),
  uniqueIndex("track_stems_track_id_stem_type_unique").on(table.trackId, table.stemType),
]);

export const trackStemsRelations = relations(trackStems, ({ one }) => ({
  track: one(tracks, {
    fields: [trackStems.trackId],
    references: [tracks.id],
  }),
  user: one(users, {
    fields: [trackStems.userId],
    references: [users.id],
  }),
}));

export const trackMasters = pgTable("track_masters", {
  id: uuid("id").primaryKey().defaultRandom(),
  trackId: uuid("track_id").notNull(),
  userId: uuid("user_id").notNull(),
  variationCategory: varchar("variation_category", { length: 20 }).notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  jobId: varchar("job_id", { length: 255 }),
  audioUrl: text("audio_url"),
  s3Key: text("s3_key"),
  format: varchar("format", { length: 10 }).default("mp3"),
  error: text("error"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("track_masters_track_id_idx").on(table.trackId),
  uniqueIndex("track_masters_track_id_variation_unique").on(table.trackId, table.variationCategory),
]);

export const trackMastersRelations = relations(trackMasters, ({ one }) => ({
  track: one(tracks, {
    fields: [trackMasters.trackId],
    references: [tracks.id],
  }),
  user: one(users, {
    fields: [trackMasters.userId],
    references: [users.id],
  }),
}));

// Time Coded Lyrics — forced-alignment result, generated separately from
// tracks.lyrics/lyricsTimestamps so the source lyrics stay untouched. One
// row per track (upsert on regenerate). `tcl` holds the canonical generic
// TclDocument JSON (see src/lib/tcl/types.ts); `engine` records which
// alignment engine produced it, kept swappable per src/lib/tcl/engine.ts.
export const trackAlignments = pgTable("track_alignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  trackId: uuid("track_id").notNull(),
  userId: uuid("user_id").notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(), // pending|processing|done|failed
  engine: varchar("engine", { length: 30 }).default("quicklrc").notNull(),
  confidence: real("confidence"),
  tcl: text("tcl"),
  error: text("error"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("track_alignments_track_id_unique").on(table.trackId),
  index("track_alignments_user_id_idx").on(table.userId),
]);

export const trackAlignmentsRelations = relations(trackAlignments, ({ one }) => ({
  track: one(tracks, {
    fields: [trackAlignments.trackId],
    references: [tracks.id],
  }),
  user: one(users, {
    fields: [trackAlignments.userId],
    references: [users.id],
  }),
}));

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  parentWorkspaceId: uuid("parent_workspace_id"),
  folderGradient: text("folder_gradient"),
  isDefault: boolean("is_default").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // Names match what ensureWorkspaceSchema() creates at runtime, so the two
  // schema sources don't each end up with their own index on user_id. The
  // partial unique index on (user_id) WHERE is_default is created there in raw
  // SQL — drizzle can't express the predicate, so it stays out of this list.
  index("workspaces_user_idx").on(table.userId),
  index("workspaces_parent_idx").on(table.parentWorkspaceId),
]);

export const workspacesRelations = relations(workspaces, ({ one, many }) => ({
  user: one(users, {
    fields: [workspaces.userId],
    references: [users.id],
  }),
  parentWorkspace: one(workspaces, {
    fields: [workspaces.parentWorkspaceId],
    references: [workspaces.id],
  }),
  tracks: many(tracks),
}));

export const tracksRelations = relations(tracks, ({ one }) => ({
  user: one(users, {
    fields: [tracks.userId],
    references: [users.id],
  }),
  workspace: one(workspaces, {
    fields: [tracks.workspaceId],
    references: [workspaces.id],
  }),
}));

export const playlists = pgTable("playlists", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: varchar("description", { length: 500 }),
  s3KeyCover: varchar("s3_key_cover", { length: 512 }),
  s3KeyCoverThumb: varchar("s3_key_cover_thumb", { length: 512 }),
  // System-managed playlists (e.g. "Master Tracks"): can't be deleted,
  // renamed, or have tracks manually added/removed — only reordered. See
  // ensureMasterTracksPlaylist in lib/playlists.ts.
  isSystem: boolean("is_system").default(false).notNull(),
  // Published playlists appear on the public /discover page. Toggled by
  // admins via the playlist panel; playlists are always private by default.
  isPublic: boolean("is_public").default(false).notNull(),
  publishedAt: timestamp("published_at"),
  // Admin-controlled position on the public /discover page (ascending, nulls last).
  discoverOrder: integer("discover_order"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("playlists_user_id_idx").on(table.userId),
  uniqueIndex("playlists_user_name_unique").on(table.userId, table.name),
]);

export const playlistTracks = pgTable("playlist_tracks", {
  id: uuid("id").primaryKey().defaultRandom(),
  playlistId: uuid("playlist_id").notNull(),
  trackId: uuid("track_id").notNull(),
  position: integer("position").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("playlist_tracks_playlist_idx").on(table.playlistId),
  index("playlist_tracks_track_idx").on(table.trackId),
  uniqueIndex("playlist_tracks_playlist_position_unique").on(table.playlistId, table.position),
]);

export const playlistsRelations = relations(playlists, ({ one, many }) => ({
  user: one(users, {
    fields: [playlists.userId],
    references: [users.id],
  }),
  playlistTracks: many(playlistTracks),
}));

export const playlistTracksRelations = relations(playlistTracks, ({ one }) => ({
  playlist: one(playlists, {
    fields: [playlistTracks.playlistId],
    references: [playlists.id],
  }),
  track: one(tracks, {
    fields: [playlistTracks.trackId],
    references: [tracks.id],
  }),
}));

// A release is a formal, publishable grouping of tracks (single, EP, album),
// distinct from playlists (free-form curation) and workspaces (working
// folders). A track can appear on multiple releases (e.g. a remix that's
// both on its own remix single and on a later compilation) via releaseTracks.
export const releases = pgTable("releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  type: varchar("type", { length: 20 }).notNull(), // single | ep | album
  // Free-form descriptive tag, not validated against `type`: remix, compilation,
  // soundtrack, solo, live, etc. Used for display/filtering only.
  kind: varchar("kind", { length: 30 }),
  artistName: varchar("artist_name", { length: 255 }),
  writerName: varchar("writer_name", { length: 255 }),
  composerName: varchar("composer_name", { length: 255 }),
  // Free-form credits text (producer, writer, mixed by, etc.) — display only.
  credits: text("credits"),
  description: text("description"),
  coverUrl: text("cover_url"),
  s3KeyCover: text("s3_key_cover"),
  s3KeyCoverThumb: text("s3_key_cover_thumb"),
  releaseDate: timestamp("release_date"),
  isPublic: boolean("is_public").default(false).notNull(),
  isSpotlight: boolean("is_spotlight").default(false).notNull(),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("releases_user_id_idx").on(table.userId),
]);

export const releaseTracks = pgTable("release_tracks", {
  id: uuid("id").primaryKey().defaultRandom(),
  releaseId: uuid("release_id").notNull(),
  trackId: uuid("track_id").notNull(),
  position: integer("position").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("release_tracks_release_idx").on(table.releaseId),
  index("release_tracks_track_idx").on(table.trackId),
  uniqueIndex("release_tracks_release_position_unique").on(table.releaseId, table.position),
]);

export const releasesRelations = relations(releases, ({ one, many }) => ({
  user: one(users, {
    fields: [releases.userId],
    references: [users.id],
  }),
  releaseTracks: many(releaseTracks),
}));

export const releaseTracksRelations = relations(releaseTracks, ({ one }) => ({
  release: one(releases, {
    fields: [releaseTracks.releaseId],
    references: [releases.id],
  }),
  track: one(tracks, {
    fields: [releaseTracks.trackId],
    references: [tracks.id],
  }),
}));

// ─── Release polls ───────────────────────────────────────────────────────────
// One optional poll per release: owner picks up to 5 tracks (variations of one
// song) as options, anyone can vote once (cookie voterId, changeable). Votes
// close automatically at closesAt.
export const releasePolls = pgTable("release_polls", {
  id: uuid("id").primaryKey().defaultRandom(),
  releaseId: uuid("release_id").notNull().unique(),
  userId: uuid("user_id").notNull(),
  isOpen: boolean("is_open").default(true).notNull(),
  closesAt: timestamp("closes_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("release_polls_release_id_idx").on(table.releaseId),
  index("release_polls_user_id_idx").on(table.userId),
]);

export const releasePollOptions = pgTable("release_poll_options", {
  id: uuid("id").primaryKey().defaultRandom(),
  pollId: uuid("poll_id").notNull(),
  trackId: uuid("track_id").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("release_poll_options_poll_id_idx").on(table.pollId),
  uniqueIndex("release_poll_options_poll_track_unique").on(table.pollId, table.trackId),
]);

export const releasePollVotes = pgTable("release_poll_votes", {
  id: uuid("id").primaryKey().defaultRandom(),
  pollId: uuid("poll_id").notNull(),
  optionId: uuid("option_id").notNull(),
  voterId: varchar("voter_id", { length: 64 }).notNull(),
  voterHash: varchar("voter_hash", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("release_poll_votes_poll_id_idx").on(table.pollId),
  index("release_poll_votes_option_id_idx").on(table.optionId),
  uniqueIndex("release_poll_votes_poll_voter_unique").on(table.pollId, table.voterId),
]);

export const releasePollsRelations = relations(releasePolls, ({ one, many }) => ({
  release: one(releases, {
    fields: [releasePolls.releaseId],
    references: [releases.id],
  }),
  user: one(users, {
    fields: [releasePolls.userId],
    references: [users.id],
  }),
  options: many(releasePollOptions),
  votes: many(releasePollVotes),
}));

export const releasePollOptionsRelations = relations(releasePollOptions, ({ one, many }) => ({
  poll: one(releasePolls, {
    fields: [releasePollOptions.pollId],
    references: [releasePolls.id],
  }),
  track: one(tracks, {
    fields: [releasePollOptions.trackId],
    references: [tracks.id],
  }),
  votes: many(releasePollVotes),
}));

export const releasePollVotesRelations = relations(releasePollVotes, ({ one }) => ({
  poll: one(releasePolls, {
    fields: [releasePollVotes.pollId],
    references: [releasePolls.id],
  }),
  option: one(releasePollOptions, {
    fields: [releasePollVotes.optionId],
    references: [releasePollOptions.id],
  }),
}));

export const apiLogs = pgTable("api_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id"),
  type: varchar("type", { length: 50 }).notNull(),
  provider: varchar("provider", { length: 50 }).notNull(),
  endpoint: varchar("endpoint", { length: 255 }).notNull(),
  request: text("request").notNull(),
  response: text("response"),
  statusCode: integer("status_code"),
  duration: integer("duration"),
  // Token/cost accounting for LLM calls (see src/lib/llm-usage.ts). Null for
  // non-LLM calls and for providers that report no usage block.
  promptTokens: integer("prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  cachedTokens: integer("cached_tokens"),
  costUsd: doublePrecision("cost_usd"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const apiLogsRelations = relations(apiLogs, ({ one }) => ({
  user: one(users, {
    fields: [apiLogs.userId],
    references: [users.id],
  }),
}));

export const settings = pgTable("settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: varchar("key", { length: 255 }).notNull().unique(),
  value: text("value").notNull(),
});

export const savedLyrics = pgTable("saved_lyrics", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  lyrics: text("lyrics").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("saved_lyrics_user_id_idx").on(table.userId),
]);

export const savedLyricsRelations = relations(savedLyrics, ({ one }) => ({
  user: one(users, {
    fields: [savedLyrics.userId],
    references: [users.id],
  }),
}));

// A reusable writing voice: name + bio, plus the couplets/choruses the user
// picked from their own earlier lyrics. The fragments are stored as JSON text
// because they are only ever read and written as a whole.
export const lyricPersonas = pgTable("lyric_personas", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 120 }).notNull(),
  bio: text("bio").default("").notNull(),
  fragments: text("fragments").default("[]").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("lyric_personas_user_id_idx").on(table.userId),
]);

export const lyricPersonasRelations = relations(lyricPersonas, ({ one }) => ({
  user: one(users, {
    fields: [lyricPersonas.userId],
    references: [users.id],
  }),
}));

export const stylePresets = pgTable("style_presets", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  prompt: text("prompt").notNull(),
  notes: text("notes").default("").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("style_presets_user_id_idx").on(table.userId),
]);

export const stylePresetsRelations = relations(stylePresets, ({ one }) => ({
  user: one(users, {
    fields: [stylePresets.userId],
    references: [users.id],
  }),
}));

// Single source of truth for a song's definitive lyrics + prompt, independent
// of where it was actually generated (MelodIQ or directly in Suno). Optionally
// links back to a MelodIQ track for reference.
export const songArchive = pgTable("song_archive", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // Self-reference: a translation is just another entry pointing back at the
  // original song, with its own lyrics/prompt/track and a language label.
  parentId: uuid("parent_id").references((): any => songArchive.id, { onDelete: "cascade" }),
  language: varchar("language", { length: 50 }),
  title: varchar("title", { length: 255 }).notNull(),
  lyrics: text("lyrics").default("").notNull(),
  prompt: text("prompt").default("").notNull(),
  notes: text("notes").default("").notNull(),
  trackId: uuid("track_id").references(() => tracks.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("song_archive_user_id_idx").on(table.userId),
  index("song_archive_track_id_idx").on(table.trackId),
  index("song_archive_parent_id_idx").on(table.parentId),
]);

export const songArchiveRelations = relations(songArchive, ({ one, many }) => ({
  user: one(users, {
    fields: [songArchive.userId],
    references: [users.id],
  }),
  track: one(tracks, {
    fields: [songArchive.trackId],
    references: [tracks.id],
  }),
  parent: one(songArchive, {
    fields: [songArchive.parentId],
    references: [songArchive.id],
    relationName: "songArchiveTranslations",
  }),
  translations: many(songArchive, {
    relationName: "songArchiveTranslations",
  }),
}));

export const trackDnaVotes = pgTable("track_dna_votes", {
  id: uuid("id").primaryKey().defaultRandom(),
  trackId: uuid("track_id").notNull(),
  userId: uuid("user_id").notNull(),
  vocal: real("vocal").notNull(),
  instrumental: real("instrumental").notNull(),
  atmosphere: real("atmosphere").notNull(),
  lyrics: real("lyrics"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("track_dna_votes_track_user_unique").on(table.trackId, table.userId),
  index("track_dna_votes_track_id_idx").on(table.trackId),
]);

export const trackDnaVotesRelations = relations(trackDnaVotes, ({ one }) => ({
  track: one(tracks, {
    fields: [trackDnaVotes.trackId],
    references: [tracks.id],
  }),
  user: one(users, {
    fields: [trackDnaVotes.userId],
    references: [users.id],
  }),
}));

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("push_subscriptions_user_id_idx").on(table.userId),
  uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
]);

// ─── Cover Images ──────────────────────────────────────────────────────────────
// Tracks and releases can have up to 5 cover images each. The first image
// (position 0, isMain = true) is used as the default cover everywhere.
export const coverImages = pgTable("cover_images", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  entityType: varchar("entity_type", { length: 20 }).notNull(), // "track" | "release"
  entityId: uuid("entity_id").notNull(),
  s3Key: text("s3_key").notNull(),
  s3KeyThumb: text("s3_key_thumb"),
  position: integer("position").notNull().default(0),
  isMain: boolean("is_main").default(false).notNull(),
  isGenerated: boolean("is_generated").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("cover_images_entity_idx").on(table.entityType, table.entityId),
  index("cover_images_user_idx").on(table.userId),
]);

export const coverImagesRelations = relations(coverImages, ({ one }) => ({
  user: one(users, {
    fields: [coverImages.userId],
    references: [users.id],
  }),
}));

// ─── Melody DNA ───────────────────────────────────────────────────────────────
// Per-track Track DNA (tracks.audioDna / advancedDna / trackDna) describes one
// song. Melody DNA is the per-user layer on top of it: a recomputed, versioned
// snapshot of what this user's own catalogue sounds like, how they write and
// what they rate. Traits are replaced wholesale on every recompute (see
// lib/dna/repository.ts) — nothing here is hand-edited in v1.
export const dnaProfiles = pgTable("dna_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  // Which artist alias this snapshot describes. Empty string = the account-wide
  // profile (every finished track); another value = only tracks whose
  // artist_name matches that alias (see lib/dna/repository.ts loadDnaSources).
  // A string instead of null so the (user_id, artist_alias) unique index also
  // covers the default profile — Postgres treats NULLs as distinct.
  artistAlias: varchar("artist_alias", { length: 255 }).default("").notNull(),
  // Derived human-readable shape of the profile ("Midtempo cinematic pop").
  // Derived, not user-authored, so a recompute may freely rewrite it.
  name: varchar("name", { length: 160 }),
  summary: text("summary"),
  // Finished tracks that contributed, plus how many were explicitly rated —
  // the UI uses the difference to explain why confidence is still low.
  sourceCount: integer("source_count").default(0).notNull(),
  ratedCount: integer("rated_count").default(0).notNull(),
  likedCount: integer("liked_count").default(0).notNull(),
  dislikedCount: integer("disliked_count").default(0).notNull(),
  computedAt: timestamp("computed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // One profile per alias per user; recompute upserts on this key instead of
  // appending history, so /api/dna always reads one current snapshot per tab.
  uniqueIndex("dna_profiles_user_alias_unique").on(table.userId, table.artistAlias),
]);

export const dnaTraits = pgTable("dna_traits", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id").notNull(),
  userId: uuid("user_id").notNull(),
  // One of the DNA groups shown in the UI: sound | voice | structure | words |
  // taste | habits (see lib/dna/types.ts).
  category: varchar("category", { length: 20 }).notNull(),
  // Stable trait id ("tempo", "genres", ...): unique per profile so a
  // recompute replaces the same row rather than growing the table.
  traitKey: varchar("trait_key", { length: 60 }).notNull(),
  label: varchar("label", { length: 160 }).notNull(),
  // number | text | list | ratio — how valueNumber/valueText/display are read.
  kind: varchar("kind", { length: 20 }).notNull(),
  valueNumber: real("value_number"),
  // JSON for kind="list", plain text for kind="text", null otherwise.
  valueText: text("value_text"),
  unit: varchar("unit", { length: 20 }),
  display: varchar("display", { length: 255 }),
  // 0..1: how much evidence stands behind this trait, already factoring in
  // agreement between tracks. Low values must surface as "still learning"
  // instead of being presented as settled fact.
  confidence: real("confidence").default(0).notNull(),
  sourceCount: integer("source_count").default(0).notNull(),
  // Summed signal weight (recency, ratings, plays) behind the trait.
  weight: real("weight").default(0).notNull(),
  // When the trait first appeared and when its value last actually changed.
  // "changed this week" (the pulsing node in the UI) is derived from the second
  // one, and both survive a recompute that produces the same value.
  firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
  lastChangedAt: timestamp("last_changed_at").defaultNow().notNull(),
  // Set when the user pins a trait: a recompute then leaves this row alone, so a
  // deliberate correction is not overwritten by the next rebuild.
  lockedAt: timestamp("locked_at"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("dna_traits_profile_key_unique").on(table.profileId, table.traitKey),
  index("dna_traits_user_id_idx").on(table.userId),
]);

/**
 * Append-only trail of trait changes, one row per trait per recompute in which
 * the value really moved. This is what makes "changed this week" explainable:
 * the current snapshot says what the trait is, this says how it got there.
 * Mirrored in drizzle/0023_dna_trait_history.sql and src/db/init.ts.
 */
export const dnaTraitHistory = pgTable("dna_trait_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id").notNull(),
  userId: uuid("user_id").notNull(),
  traitKey: varchar("trait_key", { length: 60 }).notNull(),
  category: varchar("category", { length: 20 }).notNull(),
  // Human-readable previous and current value ("42% of lines rhyme").
  previousDisplay: varchar("previous_display", { length: 255 }),
  display: varchar("display", { length: 255 }),
  previousNumber: real("previous_number"),
  valueNumber: real("value_number"),
  // up | down — derived from the numbers, not from the display text.
  direction: varchar("direction", { length: 10 }).notNull(),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
}, (table) => [
  index("dna_trait_history_profile_key_idx").on(table.profileId, table.traitKey),
  index("dna_trait_history_user_changed_idx").on(table.userId, table.changedAt),
]);

/**
 * APIMart custom models trained on the user's own catalogue ("DNA models").
 * APIMart trains from 6–24 reference audio clips and returns a model id that is
 * used as `custom_model_id` instead of a persona — the two are mutually
 * exclusive, so a DNA model and a cloned voice cannot sing the same track.
 *
 * The reference clips are picked from `tracks` by DNA fit (lib/dna/model-fit.ts)
 * but only their ids are stored. `trainingDnaSnapshot` keeps the trait values
 * the selection was ranked against: a model is a frozen snapshot, and without
 * that record there is no way to tell a year later what "your style" meant.
 */
export const dnaModels = pgTable("dna_models", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  apimartTaskId: varchar("apimart_task_id", { length: 255 }).notNull(),
  // The custom model id the generation request needs; null until training ends.
  modelId: varchar("model_id", { length: 255 }),
  name: varchar("name", { length: 160 }).notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  // JSON array of track ids used as reference clips. Text on purpose: the list
  // is written once, never queried into, and read by the UI only.
  trainingTrackIds: text("training_track_ids").notNull(),
  trainingTrackCount: integer("training_track_count").default(0).notNull(),
  // DNA profile the selection came from, so a model can be traced back to it.
  dnaProfileName: varchar("dna_profile_name", { length: 160 }),
  dnaProfileComputedAt: timestamp("dna_profile_computed_at"),
  trainingDnaSnapshot: text("training_dna_snapshot"),
  // The one model the Studio sends as custom_model_id — at most one per user,
  // mirroring cloned_voices.is_selected. Never auto-selected: training costs
  // money and switching sound is a user decision.
  isSelected: boolean("is_selected").notNull().default(false),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("dna_models_user_id_idx").on(table.userId),
]);

export const dnaModelsRelations = relations(dnaModels, ({ one }) => ({
  user: one(users, {
    fields: [dnaModels.userId],
    references: [users.id],
  }),
}));

export const dnaProfilesRelations = relations(dnaProfiles, ({ one, many }) => ({
  user: one(users, {
    fields: [dnaProfiles.userId],
    references: [users.id],
  }),
  traits: many(dnaTraits),
}));

export const dnaTraitsRelations = relations(dnaTraits, ({ one }) => ({
  profile: one(dnaProfiles, {
    fields: [dnaTraits.profileId],
    references: [dnaProfiles.id],
  }),
}));

// Append-only log of the user's corrections. Deliberately not folded into
// dna_traits: a recompute replaces traits wholesale, while a correction must
// survive it. The current stance (confirmed / rejected / more / less) is derived
// from these events in order, so the history stays readable and a "reset" is
// just another event.
export const dnaFeedbackEvents = pgTable("dna_feedback_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  // Which alias profile the correction belongs to. Nullable for rows written
  // before per-alias DNA existed; those count as the default (account-wide)
  // profile, which is what they were made against.
  profileId: uuid("profile_id"),
  // Matches dna_traits.trait_key. Events for a trait that later disappears stay
  // in the log; they simply match nothing until the trait comes back.
  traitKey: varchar("trait_key", { length: 60 }).notNull(),
  // Denormalised so generation context (phase 4) can group preferences without
  // joining the current trait snapshot.
  category: varchar("category", { length: 20 }),
  // confirm | reject | more | less | reset
  kind: varchar("kind", { length: 20 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // Chronological read per user: no unique key, because every click is a fact.
  index("dna_feedback_events_user_idx").on(table.userId, table.createdAt),
]);

export const dnaFeedbackEventsRelations = relations(dnaFeedbackEvents, ({ one }) => ({
  user: one(users, {
    fields: [dnaFeedbackEvents.userId],
    references: [users.id],
  }),
}));

// One answered calibration duel: two of the user's own tracks, one trait.
// The verdict itself lands in dna_feedback_events; this table only remembers
// which pairs were already shown, so the same duel is not asked twice and the
// progress counter has something to count.
export const dnaCalibrationAnswers = pgTable("dna_calibration_answers", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  // Alias profile the duel was answered for; null = pre-per-alias rows, read as
  // the default profile.
  profileId: uuid("profile_id"),
  traitKey: varchar("trait_key", { length: 60 }).notNull(),
  // Stored in sorted order (a < b) so (x, y) and (y, x) are the same pair.
  trackAId: uuid("track_a_id").notNull(),
  trackBId: uuid("track_b_id").notNull(),
  // a | b | neither
  choice: varchar("choice", { length: 10 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("dna_calibration_answers_user_idx").on(table.userId, table.createdAt),
]);

/**
 * One generation request, as the Studio saw it: where the prompt came from, how
 * far the user went beyond the basic form, and whether they edited it first.
 *
 * Kept out of `tracks` on purpose. Habits describe the action, not the song, and
 * some providers (PoYo, MiniMax-via-PoYo) insert their own track row, so a column
 * on `tracks` could not be filled from one place. Append-only and separate from
 * dna_traits, which are replaced on every recompute.
 */
export const generationEvents = pgTable("generation_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  provider: varchar("provider", { length: 50 }).notNull(),
  providerModel: varchar("provider_model", { length: 50 }),
  // scratch | saved_lyrics | preset | reuse (see lib/dna/habits.ts)
  origin: varchar("origin", { length: 20 }).notNull(),
  // simple | advanced
  mode: varchar("mode", { length: 10 }).notNull(),
  edited: boolean("edited").default(false).notNull(),
  // Artist name the generation was made under (resolved server-side, so a
  // request without an explicit name still records the account's primary
  // alias). Per-alias DNA filters habits on this; null on older rows, which
  // therefore only count towards the default profile.
  artistAlias: varchar("artist_alias", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // Newest-first reads per user; the DNA build only needs the recent tail.
  index("generation_events_user_created_idx").on(table.userId, table.createdAt),
]);
