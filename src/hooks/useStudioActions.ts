"use client";

import { useCallback, useState } from "react";
import { mutate } from "swr";
import { useStudioStore, useWorkspaceStore, DEFAULT_WORKSPACE_ID } from "@/lib/store";
import { supportsInspiration } from "@/lib/inspiration";
import type { ReuseScope } from "@/lib/reuse-prompt";
import { selectClonedVoice } from "@/lib/voice-sync";
import { stripVariantSuffix } from "@/lib/track-title";
import type { Track, TracksResponse } from "./useTrackManager";

const MUSICGPT_LYRICS_MAX_CHARS = 3000;

function deriveWorkspaceNameFromTitle(rawTitle: string): string {
  const cleaned = stripVariantSuffix(rawTitle)
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 100);
}

/**
 * The generation request answers the moment the provider accepts the job: the
 * track rows are still being written and a later variation can show up minutes
 * later. Filing the tracks into the fresh workspace right then raced all of it
 * and dropped a track outside the workspace, so it happens once the batch has
 * settled. Runs at module level so leaving the studio does not cancel it.
 */
const GENERATED_TRACKS_ASSIGNMENT_DELAY_MS = 30_000;

interface GeneratedTracksAssignment {
  workspaceId: string;
  workspaceName: string;
  trackIds: string[];
  knownTrackIds: Set<string>;
  fetchTracks: () => Promise<Track[]>;
}

function scheduleGeneratedTracksAssignment(assignment: GeneratedTracksAssignment) {
  window.setTimeout(() => {
    void assignGeneratedTracks(assignment);
  }, GENERATED_TRACKS_ASSIGNMENT_DELAY_MS);
}

function workspaceNameKey(value: string | null | undefined): string {
  // Variant titles ("Title (2)") belong to the same workspace as "Title".
  return stripVariantSuffix(value).replace(/\s+/g, " ").trim().toLowerCase();
}

async function assignGeneratedTracks({
  workspaceId,
  workspaceName,
  trackIds,
  knownTrackIds,
  fetchTracks,
}: GeneratedTracksAssignment) {
  const trackIdsToAssign = new Set(trackIds);

  // Tracks that were not in the generation response (a late variation, a
  // provider that answered after the others) still belong in the workspace.
  try {
    const latestTracks = await fetchTracks();
    const nameKey = workspaceNameKey(workspaceName);
    for (const track of latestTracks) {
      if (knownTrackIds.has(track.id)) continue;
      if (!nameKey || workspaceNameKey(track.title) !== nameKey) continue;
      trackIdsToAssign.add(track.id);
    }
  } catch (error) {
    console.error("[studio] could not refresh tracks before workspace assignment", error);
  }

  if (trackIdsToAssign.size === 0) return;

  // The workspace may have been deleted while we waited.
  const workspaceStillExists = useWorkspaceStore
    .getState()
    .workspaces.some((workspace) => workspace.id === workspaceId);
  if (!workspaceStillExists) return;

  useWorkspaceStore.getState().moveTracksToWorkspace(workspaceId, [...trackIdsToAssign]);
}

interface UseStudioActionsOptions {
  tracksRef: React.RefObject<Track[]>;
  fetchTracks: () => Promise<Track[]>;
  /** Called with the workspace id when auto-create-workspace resolves one (new or reused) — lets the caller switch to the Workspaces tab so it's actually "opened". */
  onWorkspaceOpened?: (workspaceId: string) => void;
}

export function useStudioActions({ tracksRef, fetchTracks, onWorkspaceOpened }: UseStudioActionsOptions) {
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<{ type: "error" | "success"; message: string } | null>(null);

  const getEffectiveLanguage = useCallback(() => {
    const { language, customLanguage } = useStudioStore.getState();
    return language === "Other..." ? customLanguage.trim() || language : language;
  }, []);

  const handleOptimize = useCallback(async () => {
    const { songIdea, selectedProviders, lyricsContext, structure, customStructure, vocalGender } = useStudioStore.getState();
    const provider = Object.keys(selectedProviders)[0] || "poyo";
    const res = await fetch("/api/llm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "optimize",
        idea: songIdea,
        provider,
        language: getEffectiveLanguage(),
        context: lyricsContext,
        structure,
        customStructure,
        vocalGender,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      useStudioStore.getState().setSongIdea(data.result);
      // Rewriting the prompt is an edit even though it did not come from the
      // keyboard: what gets sent is not what the user first typed.
      useStudioStore.getState().markEdited();
    }
  }, [getEffectiveLanguage]);

  const handleGenerateTitle = useCallback(async (lyrics: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/generate-title", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lyrics }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.title;
      }
    } catch {}
    return null;
  }, []);

  const handleGenerate = useCallback(async () => {
    const {
      songIdea,
      lyrics,
      title,
      artistName,
      writerName,
      selectedProviders,
      instrumental,
      autoCreateWorkspaceFromGeneratedTitle,
      vocalGender,
      weirdness,
      styleInfluence,
      audioWeight,
      negativeTags,
      usePersonaVoice,
      useDnaModel,
      apimartVariety,
      apimartMaxMode,
      apimartAudioFormat,
      poyoVariety,
      dnaInfluence,
      inspiration,
      inspirationEnabled,
      inspoAudioWeight,
    } = useStudioStore.getState();

    const providerEntries = Object.entries(selectedProviders);

    if (providerEntries.length === 0) {
      setNotice({ type: "error", message: "Selecteer minimaal één provider." });
      return;
    }

    if (inspirationEnabled && inspiration.length > 0) {
      const hasInspoCapableProvider = Object.entries(selectedProviders).some(([p, m]) => supportsInspiration(p, m));
      if (!hasInspoCapableProvider) {
        setNotice({ type: "error", message: "Inspiratie werkt alleen met APIMart v6/v6.1 of PoYo v6/v5.5 — selecteer zo'n provider of verwijder de inspiratietracks." });
        return;
      }
    }

    if (selectedProviders.musicgpt && lyrics.length > MUSICGPT_LYRICS_MAX_CHARS) {
      setNotice({
        type: "error",
        message: `MusicGPT lyrics mogen maximaal ${MUSICGPT_LYRICS_MAX_CHARS} karakters zijn.`,
      });
      return;
    }

    if (selectedProviders.heartmula && !lyrics.trim()) {
      setNotice({
        type: "error",
        message: "HeartMuLa vereist lyrics met structuurtags (bijv. [Verse], [Chorus], [intro-short]).",
      });
      return;
    }

    setGenerating(true);
    // Yield to the browser main thread so it paints the button's loading state instantly at 60fps
    await new Promise((resolve) => setTimeout(resolve, 50));

    const existingTrackIds = new Set(tracksRef.current.map((track) => track.id));
    const selectedWorkspaceId = useWorkspaceStore.getState().selectedWorkspaceId;
    const targetWorkspaceId =
      selectedWorkspaceId && selectedWorkspaceId !== DEFAULT_WORKSPACE_ID
        ? selectedWorkspaceId
        : useWorkspaceStore.getState().ensureDefaultWorkspace();

    try {
      const needsTitle = !instrumental && !title.trim() && lyrics.trim();
      let finalTitle = title;
      if (needsTitle) {
        const generatedTitle = await handleGenerateTitle(lyrics);
        if (generatedTitle) {
          finalTitle = generatedTitle;
          useStudioStore.getState().setTitle(finalTitle);
        }
      }

      const effectiveLanguage = getEffectiveLanguage();

      // PoYo only accepts its voice persona on these Suno models.
      const poyoVoiceModels = new Set(["V5", "V5_5", "V6", "V6_MINI", "V6_WILD"]);
      let apimartVoiceId: string | undefined;
      let poyoVoiceId: string | undefined;
      const usesVoiceProvider = providerEntries.some(([provider]) => provider === "apimart" || provider === "poyo");
      if (!instrumental && usePersonaVoice && usesVoiceProvider) {
        try {
          const voicesRes = await fetch("/api/voice");
          if (voicesRes.ok) {
            const { voices } = await voicesRes.json();
            const completed = (voices ?? []).filter((v: any) => v.status === "completed" && v.personaId);
            const selected = completed.find((v: any) => v.isSelected);
            // The explicitly selected voice wins only for its own provider: a
            // PoYo voice must never be sent to APIMart (or the reverse). When
            // nothing is selected, keep the old "first completed" fallback.
            const pickFor = (provider: "apimart" | "poyo") =>
              (selected && (selected.provider ?? "apimart") === provider ? selected : undefined)?.personaId ??
              (selected ? undefined : completed.find((v: any) => (v.provider ?? "apimart") === provider)?.personaId);
            apimartVoiceId = pickFor("apimart");
            poyoVoiceId = pickFor("poyo");
          }
        } catch {}
      }
      let personaId = apimartVoiceId;

      // A DNA model is the alternative to a cloned voice: it brings style and
      // vocals in one, and APIMart rejects the two together. The selected model
      // wins when both somehow ended up on.
      let dnaModelId: string | undefined;
      if (useDnaModel && providerEntries.some(([provider]) => provider === "apimart")) {
        try {
          const modelsRes = await fetch("/api/dna-model");
          if (modelsRes.ok) {
            const { models } = await modelsRes.json();
            dnaModelId =
              models?.find((m: any) => m.isSelected && m.status === "completed")?.id ??
              models?.find((m: any) => m.status === "completed")?.id ??
              undefined;
          }
        } catch {}
      }
      if (dnaModelId) {
        personaId = undefined;
        apimartVoiceId = undefined;
      }

      // Read once, right before the requests: the habit describes this
      // generation, and consuming it resets the flags for the next one.
      const habit = useStudioStore.getState().consumeHabit();

      const results = await Promise.allSettled(
        providerEntries.map(([provider, providerModel]) => {
          const inspoActive =
            supportsInspiration(provider, providerModel) && inspirationEnabled && inspiration.length > 0;
          return fetch("/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: songIdea,
              lyrics,
              title: finalTitle,
              artistName,
              writerName,
              provider,
              providerModel,
              language: effectiveLanguage,
              instrumental,
              vocalGender,
              weirdness,
              styleInfluence,
              audioWeight,
              negativeTags,
              // "off" when the user turned Melody DNA off; the server appends a
              // trimmed hint to the style prompt and stores what it sent.
              dnaInfluence,
              // Habits (Melody DNA): where this prompt came from and how far the
              // user went beyond it. Server-side it becomes one event row.
              habit,
              // A persona only makes sense on a vocal track: APIMart rejects
              // persona_id without lyrics, and an instrumental has no singer.
              // Inspiration takes precedence: APIMart's inspo endpoint has no
              // persona field at all, so sending both used to mean the persona
              // was dropped without a word. The voice card says so instead.
              personaId:
                !instrumental && !inspoActive
                  ? provider === "apimart"
                    ? personaId
                    : provider === "poyo" &&
                        poyoVoiceModels.has((providerModel || "V5_5").toUpperCase().replace(/[.-]/g, "_"))
                      ? poyoVoiceId
                      : undefined
                  : undefined,
              // The custom model trained from the user's own music (Melody DNA).
              // It excludes personaId server-side, so only one is ever sent.
              dnaModelId: provider === "apimart" ? dnaModelId : undefined,
              // APIMart Suno V6 options
              apimartVariety: provider === "apimart" ? apimartVariety : undefined,
              apimartMaxMode: provider === "apimart" ? apimartMaxMode : undefined,
              apimartAudioFormat: provider === "apimart" ? apimartAudioFormat : undefined,
              // PoYo Suno V6 option (variety only — PoYo has no max-mode/format equivalent)
              poyoVariety: provider === "poyo" ? poyoVariety : undefined,
              // Inspo references (APIMart v6 / PoYo v6 only — server validates).
              // Disabled, empty, or an unsupported model = no inspiration =
              // normal generation, so omit the field entirely; sending [] trips
              // the server guard.
              inspirationTrackIds:
                inspoActive ? inspiration.map((item) => item.id) : undefined,
              inspirationAudioWeight: inspoActive ? inspoAudioWeight : undefined,
            }),
          }).then(async (res) => {
            const data = await res.json();
            return { ok: res.ok, data, provider };
          });
        })
      );

      const allTrackIds: string[] = [];
      const generatedTitles: string[] = [];
      const errors: string[] = [];

      for (const result of results) {
        if (result.status === "fulfilled") {
          const { ok, data, provider } = result.value;
          if (ok) {
            const returnedTracks: Track[] = Array.isArray(data.tracks)
              ? data.tracks
              : data.track
                ? [data.track]
                : [];
            const ids: string[] = returnedTracks.map((t: Track) => t.id).filter(Boolean);
            const titles = returnedTracks
              .map((t: Track) => (typeof t.title === "string" ? t.title.trim() : ""))
              .filter(Boolean);
            generatedTitles.push(...titles);
            allTrackIds.push(...ids);
          } else {
            errors.push(`${provider}: ${data.error || "failed"}`);
          }
        } else {
          errors.push("Generation request failed");
        }
      }

      let finalWorkspaceId = targetWorkspaceId;
      let assignmentDeferred = false;

      if (autoCreateWorkspaceFromGeneratedTitle && allTrackIds.length > 0) {
        const preferredTitle = finalTitle.trim() || generatedTitles[0] || "";
        const workspaceName = deriveWorkspaceNameFromTitle(preferredTitle);
        // Awaited: the server merges workspaces by name and may answer with a
        // different id than the one we sent, and tracks can only be filed once
        // the workspace actually exists server-side.
        const createdWorkspaceId = workspaceName
          ? await useWorkspaceStore.getState().ensureWorkspace(workspaceName)
          : "";
        if (createdWorkspaceId) {
          finalWorkspaceId = createdWorkspaceId;
          useWorkspaceStore.getState().setSelectedWorkspaceId(createdWorkspaceId);
          onWorkspaceOpened?.(createdWorkspaceId);
          // The provider has only just accepted the job at this point: rows are
          // still being written and a second variation can appear later, so the
          // tracks are filed once the batch has settled.
          scheduleGeneratedTracksAssignment({
            workspaceId: createdWorkspaceId,
            workspaceName,
            trackIds: allTrackIds,
            knownTrackIds: existingTrackIds,
            fetchTracks,
          });
          assignmentDeferred = true;
        }
      }

      if (!assignmentDeferred) {
        if (allTrackIds.length > 0) {
          useWorkspaceStore.getState().moveTracksToWorkspace(finalWorkspaceId, allTrackIds);
        } else {
          const latestTracks = await fetchTracks();
          if (finalWorkspaceId !== DEFAULT_WORKSPACE_ID) {
            const discoveredTrackIds = latestTracks
              .map((track) => track.id)
              .filter((trackId) => !existingTrackIds.has(trackId));
            if (discoveredTrackIds.length > 0) {
              useWorkspaceStore.getState().moveTracksToWorkspace(finalWorkspaceId, discoveredTrackIds);
            }
          }
        }
      }

      if (allTrackIds.length > 0) void fetchTracks();

      if (errors.length > 0) {
        setNotice({ type: "error", message: errors.join(" |") });
        if (allTrackIds.length === 0) {
          window.alert(errors.join(" |"));
        }
      } else {
        setNotice(null);
      }
    } catch {
      setNotice({ type: "error", message: "Failed to generate track" });
    } finally {
      setGenerating(false);
      // Generating consumes provider credits server-side — refresh the
      // cached balance so the sidebar reflects it immediately instead of
      // waiting out the SWR dedupe window.
      void mutate("/api/credits");
    }
  }, [getEffectiveLanguage, handleGenerateTitle, fetchTracks, tracksRef, onWorkspaceOpened]);

  const handleReusePrompt = useCallback((track: Track, scope: ReuseScope = "both", clearTitle = false, resetVoice = false) => {
    const studio = useStudioStore.getState();
    // Clear first, then write, like the previous behaviour did.
    studio.setSongIdea("");
    studio.setLyrics("");
    // The scope from the menu's submenu is honoured here too: "Only Lyrics"
    // must not quietly carry the prompt along (and vice versa).
    studio.setSongIdea(scope === "lyrics" ? "" : track.prompt || "");
    studio.setLyrics(scope === "style" ? "" : track.lyrics || "");
    // The reuse dialog's title answer: "clear" empties the field (and the
    // track's own title is not carried over), otherwise it is.
    if (clearTitle) studio.setTitle("");
    else {
      const title = typeof track.title === "string" ? track.title.trim() : "";
      if (title) studio.setTitle(title);
    }
    // The dialog's voice answer: "carry over" selects the source track's cloned
    // voice on the server, exactly like the Voice picker does, so the next
    // generation sings with it. "Reset" leaves the current selection alone, and
    // a voice that no longer exists can't be selected.
    if (!resetVoice && track.voiceId) {
      void selectClonedVoice(track.voiceId).then((selected) => {
        if (selected) useStudioStore.getState().setUsePersonaVoice(true);
      });
    }
    studio.markStart("reuse");
  }, []);

  return {
    generating,
    notice,
    setNotice,
    handleOptimize,
    handleGenerateTitle,
    handleGenerate,
    handleReusePrompt,
  };
}
