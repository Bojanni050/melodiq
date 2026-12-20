/**
 * Client-side submit for the "cover from file" flow — the Studio form tab
 * posts the user's audio file plus whatever the regular form fields hold
 * (style, lyrics, title, singer, sliders) to /api/tracks/cover-from-file.
 *
 * The singer is resolved the same way VoiceCloneToggle reads it: whichever
 * completed persona / DNA model is marked `isSelected` on the server. The
 * store flags say whether that selection should actually sing.
 */

export interface CoverFromFileInput {
  file: File;
  /** Target style (the form's song idea). Required by APIMart. */
  tags: string;
  lyrics: string;
  title?: string;
  vocalGender?: "auto" | "female" | "male";
  negativeTags?: string;
  /** Form sliders are 0–100; they go over the wire as 0–1. */
  styleInfluence?: number;
  weirdness?: number;
  audioWeight?: number;
  artistName?: string;
  writerName?: string;
  usePersonaVoice: boolean;
  useDnaModel: boolean;
}

export interface CoverFromFileResult {
  ok: boolean;
  error?: string;
}

interface VoiceOption {
  isSelected?: boolean;
  personaId?: string | null;
  status?: string;
}

interface DnaModelOption {
  isSelected?: boolean;
  modelId?: string | null;
  status?: string;
}

export async function startCoverFromFile(input: CoverFromFileInput): Promise<CoverFromFileResult> {
  let personaId: string | undefined;
  let dnaModelId: string | undefined;

  // Only completed clones can sing; a pending one has no persona_id / model_id
  // yet. Persona beats DNA when both flags are on — same exclusivity the
  // server enforces.
  try {
    const requests: [Promise<VoiceOption[] | null>, Promise<DnaModelOption[] | null>] = [
      fetch("/api/voice")
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => (data?.voices ?? null) as VoiceOption[] | null)
        .catch(() => null),
      fetch("/api/dna-model")
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => (data?.models ?? null) as DnaModelOption[] | null)
        .catch(() => null),
    ];
    const [voices, models] = await Promise.all(requests);
    if (input.usePersonaVoice) {
      const selected = (voices ?? []).find(
        (voice) => voice.isSelected && voice.status === "completed" && voice.personaId
      );
      if (selected?.personaId) personaId = selected.personaId;
    }
    if (!personaId && input.useDnaModel) {
      const selected = (models ?? []).find(
        (model) => model.isSelected && model.status === "completed" && model.modelId
      );
      if (selected?.modelId) dnaModelId = selected.modelId;
    }
  } catch {
    // Singer resolution is best-effort: the cover just goes on the default voice.
  }

  const to01 = (value: number | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? String(Math.min(1, Math.max(0, Math.round(value) / 100)))
      : null;

  const form = new FormData();
  form.append("file", input.file);
  form.append("tags", input.tags.trim());
  form.append("lyrics", input.lyrics.trim());
  if (input.title?.trim()) form.append("title", input.title.trim());
  if (personaId) form.append("personaId", personaId);
  if (dnaModelId) form.append("dnaModelId", dnaModelId);
  if (input.vocalGender === "female" || input.vocalGender === "male") {
    form.append("vocalGender", input.vocalGender);
  }
  if (input.negativeTags?.trim()) form.append("negativeTags", input.negativeTags.trim());
  const styleWeight = to01(input.styleInfluence);
  if (styleWeight !== null) form.append("styleWeight", styleWeight);
  const weirdness = to01(input.weirdness);
  if (weirdness !== null) form.append("weirdness", weirdness);
  const audioWeight = to01(input.audioWeight);
  if (audioWeight !== null) form.append("audioWeight", audioWeight);
  if (input.artistName?.trim()) form.append("artistName", input.artistName.trim());
  if (input.writerName?.trim()) form.append("writerName", input.writerName.trim());

  try {
    const res = await fetch("/api/tracks/cover-from-file", { method: "POST", body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: data?.error || "Could not start the cover" };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not start the cover" };
  }
}
