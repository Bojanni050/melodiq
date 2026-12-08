"use client";

import { useEffect, useRef, useState } from "react";
import AutocompleteInput from "@/components/ui/AutocompleteInput";
import InfluenceSlider from "@/components/ui/InfluenceSlider";
import SliderWithInput from "@/components/ui/SliderWithInput";
import StopSlider from "@/components/ui/StopSlider";
import {
  isObjectRecord,
  isSupportedAudioFile,
  formatFileSize,
  readApiPayload,
  titleFromUploadFilename,
  MAX_UPLOAD_QUEUE,
  UPLOAD_PROVIDERS,
  UPLOAD_PROVIDER_MODELS,
  isSunoV6Model,
  MOZART_CREATIVE_VARIATION_STOPS,
  MOZART_LYRICS_STRENGTH_STOPS,
  MOZART_PROMPT_STRENGTH_STOPS,
  MOZART_VOCAL_GENDERS,
  type LibraryTrack,
  type MozartVocalGender,
  type QueuedUploadItem,
} from "./types";

interface UploadPanelProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceOptions: { id: string; label: string }[];
  defaultWorkspaceId: string;
  knownArtistNames: string[];
  knownComposerNames: string[];
  knownWriterNames: string[];
  onUploadFinished: (uploadedTracks: LibraryTrack[], workspaceId: string) => void;
}

export default function UploadPanel({
  isOpen,
  onClose,
  workspaceOptions,
  defaultWorkspaceId,
  knownArtistNames,
  knownComposerNames,
  knownWriterNames,
  onUploadFinished,
}: UploadPanelProps) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadMetadataInputRef = useRef<HTMLInputElement | null>(null);
  const uploadLicenseInputRef = useRef<HTMLInputElement | null>(null);

  const [uploadWorkspaceId, setUploadWorkspaceId] = useState<string>(defaultWorkspaceId);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [rejectedFiles, setRejectedFiles] = useState<Array<{ filename: string; reason: string }>>([]);
  const [isUploadDropzoneActive, setIsUploadDropzoneActive] = useState(false);
  const [queuedUploads, setQueuedUploads] = useState<QueuedUploadItem[]>([]);
  const [pendingMetadataTargetId, setPendingMetadataTargetId] = useState<string | null>(null);
  const [pendingLicenseTargetId, setPendingLicenseTargetId] = useState<string | null>(null);
  const [uploadInstrumental, setUploadInstrumental] = useState(false);
  const [uploadedHistory, setUploadedHistory] = useState<LibraryTrack[]>([]);

  useEffect(() => {
    setUploadWorkspaceId((current) => {
      if (current && workspaceOptions.some((workspace) => workspace.id === current)) return current;
      return defaultWorkspaceId;
    });
  }, [defaultWorkspaceId, workspaceOptions]);

  if (!isOpen) return null;

  function handleQueueAudioSelection(files: FileList | null) {
    if (!files || files.length === 0 || uploading) return;
    setUploadedHistory([]);
    setUploadNotice(null);

    const incoming = Array.from(files);
    const invalid = incoming.filter((file) => !isSupportedAudioFile(file));
    const valid = incoming.filter((file) => isSupportedAudioFile(file));

    if (invalid.length > 0) {
      setRejectedFiles((current) => [
        ...current,
        ...invalid.map((file) => ({ filename: file.name, reason: "Only MP3, WAV, FLAC, and OGG files are supported." })),
      ]);
    }

    setQueuedUploads((current) => {
      const room = Math.max(0, MAX_UPLOAD_QUEUE - current.length);
      const accepted = valid.slice(0, room).map((file) => ({
        id: typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        title: titleFromUploadFilename(file.name),
        artistName: "",
        composerName: "",
        writerName: "",
        coverFile: null,
        metadataFile: null,
        prompt: "",
        lyrics: "",
        instrumental: uploadInstrumental,
        sourceProvider: "upload",
        sourceModel: null,
        sunoStyleInfluence: 50,
        sunoWeirdness: 50,
        sunoVariety: "off",
        sunoMaxMode: false,
        sunoAudioFormat: "mp3",
        melodyGenieArtistInfluence: "",
        melodyGenieAdditions: "",
        melodyGenieStyleInfluence: 50,
        melodyGenieDnaInfluence: false,
        mozartPromptStrength: 50,
        mozartLyricsStrength: 50,
        mozartCreativeVariation: 50,
        mozartVocalGender: "auto" as MozartVocalGender,
        licenseFile: null,
      }));

      if (valid.length > room) {
        setUploadError(`Queue limit reached. Maximum ${MAX_UPLOAD_QUEUE} files per upload batch.`);
      }

      return [...current, ...accepted];
    });

    if (uploadInputRef.current) {
      uploadInputRef.current.value = "";
    }
  }

  function handleMetadataAttachSelection(files: FileList | null) {
    if (!pendingMetadataTargetId || !files || files.length === 0) return;
    const file = files[0];

    const normalizedName = file.name.toLowerCase();
    if (!normalizedName.endsWith(".txt") && !normalizedName.endsWith(".lrc")) {
      setUploadError("Metadata file must be a .txt or .lrc file.");
      return;
    }

    setQueuedUploads((current) =>
      current.map((item) =>
        item.id === pendingMetadataTargetId
          ? { ...item, metadataFile: file }
          : item
      )
    );
    setPendingMetadataTargetId(null);

    if (uploadMetadataInputRef.current) {
      uploadMetadataInputRef.current.value = "";
    }
  }

  function handleLicenseAttachSelection(files: FileList | null) {
    if (!pendingLicenseTargetId || !files || files.length === 0) return;
    const file = files[0];

    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setUploadError("License file must be a PDF.");
      return;
    }

    setQueuedUploads((current) =>
      current.map((item) =>
        item.id === pendingLicenseTargetId ? { ...item, licenseFile: file } : item
      )
    );
    setPendingLicenseTargetId(null);

    if (uploadLicenseInputRef.current) {
      uploadLicenseInputRef.current.value = "";
    }
  }

  function handleUploadDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsUploadDropzoneActive(false);

    if (uploading) return;
    handleQueueAudioSelection(event.dataTransfer.files);
  }

  function handleUploadDragOver(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    if (!uploading) {
      setIsUploadDropzoneActive(true);
    }
  }

  function handleUploadDragLeave(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();

    const relatedTarget = event.relatedTarget as Node | null;
    if (relatedTarget && event.currentTarget.contains(relatedTarget)) {
      return;
    }

    setIsUploadDropzoneActive(false);
  }

  async function handleStartUpload() {
    if (queuedUploads.length === 0 || uploading) return;

    const targetWorkspaceId = workspaceOptions.some((workspace) => workspace.id === uploadWorkspaceId)
      ? uploadWorkspaceId
      : defaultWorkspaceId;

    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    setRejectedFiles([]);

    try {
      const formData = new FormData();
      queuedUploads.forEach((item, index) => {
        formData.append("files", item.file);
        if (item.metadataFile) {
          formData.append(`metadataFile:${index}`, item.metadataFile);
        }
        if (item.coverFile) {
          formData.append(`coverFile:${index}`, item.coverFile);
        }
        if (item.licenseFile) {
          formData.append(`licenseFile:${index}`, item.licenseFile);
        }
      });

      formData.append(
        "uploadItems",
        JSON.stringify(
          queuedUploads.map((item) => ({
            title: item.title.trim() || null,
            artistName: item.artistName.trim() || null,
            composerName: item.composerName.trim() || null,
            writerName: item.writerName.trim() || null,
            prompt: item.prompt.trim() || null,
            lyrics: item.instrumental ? null : (item.lyrics.trim() || null),
            instrumental: item.instrumental,
            sourceProvider: item.sourceProvider || null,
            sourceModel: item.sourceModel || null,
            sunoStyleInfluence: item.sourceProvider === "suno" ? item.sunoStyleInfluence : null,
            sunoWeirdness: item.sourceProvider === "suno" ? item.sunoWeirdness : null,
            sunoVariety: item.sourceProvider === "suno" && isSunoV6Model(item.sourceModel) ? item.sunoVariety : null,
            sunoMaxMode: item.sourceProvider === "suno" && isSunoV6Model(item.sourceModel) ? item.sunoMaxMode : false,
            sunoAudioFormat: item.sourceProvider === "suno" && isSunoV6Model(item.sourceModel) ? item.sunoAudioFormat : null,
            melodyGenieArtistInfluence: item.sourceProvider === "melodygenie" ? (item.melodyGenieArtistInfluence.trim() || null) : null,
            melodyGenieAdditions: item.sourceProvider === "melodygenie" ? (item.melodyGenieAdditions.trim() || null) : null,
            melodyGenieStyleInfluence: item.sourceProvider === "melodygenie" ? item.melodyGenieStyleInfluence : null,
            melodyGenieDnaInfluence: item.sourceProvider === "melodygenie" ? item.melodyGenieDnaInfluence : null,
            mozartPromptStrength: item.sourceProvider === "mozart" ? item.mozartPromptStrength : null,
            // Mozart refuses lyrics_strength and vocal_gender on an
            // instrumental request, and this track had no vocals to influence.
            mozartLyricsStrength: item.sourceProvider === "mozart" && !item.instrumental ? item.mozartLyricsStrength : null,
            mozartCreativeVariation: item.sourceProvider === "mozart" ? item.mozartCreativeVariation : null,
            mozartVocalGender: item.sourceProvider === "mozart" && !item.instrumental ? item.mozartVocalGender : null,
          }))
        )
      );

      formData.append("workspaceId", targetWorkspaceId);

      const response = await fetch("/api/tracks", {
        method: "POST",
        body: formData,
      });

      const payload = await readApiPayload(response);

      const payloadRejected = isObjectRecord(payload) && Array.isArray(payload.rejected)
        ? (payload.rejected as Array<{ filename: string; reason: string }>)
        : [];

      if (payloadRejected.length > 0) {
        setRejectedFiles(payloadRejected);
      }

      if (!response.ok) {
        if (response.status === 413) {
          throw new Error("Upload is too large. Try fewer files or smaller files.");
        }

        const apiError = isObjectRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : null;
        const apiDetails = isObjectRecord(payload) && typeof payload.details === "string"
          ? payload.details
          : null;

        if (apiError) {
          throw new Error(apiDetails ? `${apiError} (${apiDetails})` : apiError);
        }

        throw new Error(`Upload failed (HTTP ${response.status}).`);
      }

      if (!isObjectRecord(payload)) {
        throw new Error("Upload failed: invalid server response.");
      }

      const uploadedTracks: LibraryTrack[] = (Array.isArray(payload.tracks) ? payload.tracks : []).filter(
        (track: LibraryTrack) => track.status === "done",
      );

      if (uploadedTracks.length > 0) {
        setUploadedHistory(uploadedTracks);
        setQueuedUploads([]);
      }

      const rejectedCount = payloadRejected.length;
      if (uploadedTracks.length > 0) {
        setUploadNotice(
          rejectedCount > 0
            ? `Uploaded ${uploadedTracks.length} file(s) successfully, but ${rejectedCount} file(s) were skipped.`
            : `Uploaded ${uploadedTracks.length} file(s) successfully.`
        );
      } else {
        setUploadError("No files were uploaded successfully.");
      }

      onUploadFinished(uploadedTracks, targetWorkspaceId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed.";
      setUploadError(message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-70">
      <button
        type="button"
        aria-label="Close upload panel"
        onClick={onClose}
        className="absolute inset-0 bg-black/55 backdrop-blur-[1px]"
      />

      <aside className="absolute left-0 top-0 h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] w-full max-w-140 border-r border-line bg-canvas shadow-[0_24px_80px_rgba(0,0,0,0.45)]">
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h3 className="text-lg font-semibold">Upload Files</h3>
              <p className="text-sm text-ink/55">Queue up to {MAX_UPLOAD_QUEUE} files, edit titles, add metadata, then upload.</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              title="Close upload panel"
              aria-label="Close upload panel"
              className="rounded-full p-2 text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="space-y-2">
              <label className="text-sm text-ink-muted" htmlFor="upload-panel-workspace-select">Workspace</label>
              <select
                id="upload-panel-workspace-select"
                value={uploadWorkspaceId}
                onChange={(event) => setUploadWorkspaceId(event.target.value)}
                className="h-10 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                disabled={uploading}
              >
                {workspaceOptions.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Instrumental toggle */}
            <div className="flex items-center justify-between  border border-line bg-white/4 px-4 py-2.5">
              <div>
                <p className="text-sm font-medium text-ink">Instrumental</p>
                <p className="text-xs text-ink-dim">Default for files you queue next — no lyrics field</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={uploadInstrumental}
                disabled={uploading}
                onClick={() => setUploadInstrumental((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${uploadInstrumental ? "bg-accent" : "bg-white/15"}`}
              >
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${uploadInstrumental ? "translate-x-5" : "translate-x-0"}`} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <input
                ref={uploadInputRef}
                type="file"
                multiple
                accept=".mp3,.wav,.ogg,.oga,.flac,audio/mpeg,audio/wav,audio/ogg,audio/flac"
                aria-label="Queue audio files"
                title="Queue audio files"
                className="hidden"
                disabled={uploading}
                onChange={(event) => handleQueueAudioSelection(event.target.files)}
              />
              <input
                ref={uploadMetadataInputRef}
                type="file"
                accept=".txt,.lrc,text/plain"
                aria-label="Attach metadata TXT or LRC file"
                title="Attach metadata TXT or LRC file"
                className="hidden"
                disabled={uploading}
                onChange={(event) => handleMetadataAttachSelection(event.target.files)}
              />
              <input
                ref={uploadLicenseInputRef}
                type="file"
                accept=".pdf,application/pdf"
                aria-label="Attach license PDF"
                title="Attach license PDF"
                className="hidden"
                disabled={uploading}
                onChange={(event) => handleLicenseAttachSelection(event.target.files)}
              />

              <button
                type="button"
                disabled={uploading || queuedUploads.length >= MAX_UPLOAD_QUEUE}
                onClick={() => uploadInputRef.current?.click()}
                className="h-10 rounded-full border border-line bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-65"
              >
                Add Audio Files
              </button>

              <span className="text-xs text-ink/55">{queuedUploads.length}/{MAX_UPLOAD_QUEUE} queued</span>
            </div>

            <div
              onDrop={handleUploadDrop}
              onDragOver={handleUploadDragOver}
              onDragEnter={handleUploadDragOver}
              onDragLeave={handleUploadDragLeave}
              className={` border-2 border-dashed px-4 py-5 text-center transition-colors ${
                isUploadDropzoneActive
                  ? "border-accent/80 bg-accent/10"
                  : "border-line-strong bg-white/3"
              } ${uploading ? "opacity-60" : ""}`}
            >
              <p className="text-sm font-medium text-ink/85">Drag and drop audio files here</p>
              <p className="mt-1 text-xs text-ink/55">Drop MP3, WAV, OGG, or FLAC files to add them to the upload queue.</p>
            </div>

            {uploadedHistory.length > 0 && queuedUploads.length === 0 ? (
              <div className="space-y-4  border border-emerald-500/30 bg-emerald-500/10 p-5 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <h4 className="text-base font-semibold text-ink">Upload Successful!</h4>
                  <p className="mt-1 text-xs text-emerald-200/80">
                    {uploadedHistory.length} {uploadedHistory.length === 1 ? "track has" : "tracks have"} been uploaded to your library.
                  </p>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1.5  border border-line bg-black/40 p-2.5 text-left">
                  {uploadedHistory.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-ink">{t.title || "Untitled"}</span>
                      <span className="shrink-0 uppercase text-emerald-400/80 font-mono text-[10px] bg-emerald-500/10 px-1.5 py-0.5 rounded">
                        {t.format || "audio"}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedHistory([]);
                      setUploadNotice(null);
                      setRejectedFiles([]);
                    }}
                    className="flex-1  border border-line-strong bg-white/5 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-white/10"
                  >
                    Upload More
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1  bg-emerald-500 py-2.5 text-xs font-semibold text-black transition-colors hover:bg-emerald-400"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : queuedUploads.length === 0 ? (
              <div className=" border border-dashed border-line bg-white/3 p-4 text-sm text-ink/55">
                No files queued yet.
              </div>
            ) : (
              <div className="space-y-2">
                {queuedUploads.map((item) => (
                  <div key={item.id} className=" border border-line bg-white/3 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{item.file.name}</p>
                        <p className="text-xs text-ink-dim">{formatFileSize(item.file.size)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQueuedUploads((current) => current.filter((upload) => upload.id !== item.id))}
                        className="rounded-full p-1.5 text-ink-dim transition-colors hover:bg-red-500/10 hover:text-red-300"
                        title="Remove from queue"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>

                    <div className="mt-2 space-y-2">
                      <label htmlFor={`upload-item-title-${item.id}`} className="text-sm text-ink-muted">Title</label>
                      <input
                        id={`upload-item-title-${item.id}`}
                        type="text"
                        value={item.title}
                        onChange={(event) => {
                          const nextTitle = event.target.value;
                          setQueuedUploads((current) =>
                            current.map((upload) =>
                              upload.id === item.id ? { ...upload, title: nextTitle } : upload
                            )
                          );
                        }}
                        disabled={uploading}
                        className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                      />

                      <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <label htmlFor={`upload-item-artist-${item.id}`} className="text-sm text-ink-muted">Artist</label>
                          <AutocompleteInput
                            id={`upload-item-artist-${item.id}`}
                            value={item.artistName}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((upload) => upload.id === item.id ? { ...upload, artistName: v } : upload)
                            )}
                            disabled={uploading}
                            placeholder="Artist name"
                            suggestions={knownArtistNames}
                            className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor={`upload-item-composer-${item.id}`} className="text-sm text-ink-muted">Composer</label>
                          <AutocompleteInput
                            id={`upload-item-composer-${item.id}`}
                            value={item.composerName}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((upload) => upload.id === item.id ? { ...upload, composerName: v } : upload)
                            )}
                            disabled={uploading}
                            placeholder="Composer name"
                            suggestions={knownComposerNames}
                            className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor={`upload-item-writer-${item.id}`} className="text-sm text-ink-muted">Written By</label>
                          <AutocompleteInput
                            id={`upload-item-writer-${item.id}`}
                            value={item.writerName}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((upload) => upload.id === item.id ? { ...upload, writerName: v } : upload)
                            )}
                            disabled={uploading}
                            placeholder="Lyrics writer"
                            suggestions={knownWriterNames}
                            className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-sm text-ink-muted">Cover art</label>
                        <div className="flex items-center gap-3">
                          <div className="h-12 w-12 shrink-0 overflow-hidden  bg-white/8 flex items-center justify-center">
                            {item.coverFile ? (
                              <img
                                src={URL.createObjectURL(item.coverFile)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <svg className="w-5 h-5 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                              </svg>
                            )}
                          </div>
                          <div className="flex gap-2">
                            <label
                              htmlFor={`upload-item-cover-${item.id}`}
                              className="cursor-pointer  border border-line bg-white/5 px-3 py-1.5 text-sm text-ink-muted hover:bg-white/10 hover:text-ink-muted transition-colors"
                            >
                              {item.coverFile ? "Change" : "Upload image"}
                            </label>
                            <input
                              id={`upload-item-cover-${item.id}`}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              disabled={uploading}
                              onChange={(e) => {
                                const f = e.target.files?.[0] ?? null;
                                setQueuedUploads((current) =>
                                  current.map((upload) => upload.id === item.id ? { ...upload, coverFile: f } : upload)
                                );
                                e.target.value = "";
                              }}
                            />
                            {item.coverFile && (
                              <button
                                type="button"
                                onClick={() => setQueuedUploads((current) =>
                                  current.map((upload) => upload.id === item.id ? { ...upload, coverFile: null } : upload)
                                )}
                                className=" border border-line bg-white/5 px-3 py-1.5 text-sm text-ink-dim hover:text-ink-muted transition-colors"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label htmlFor={`upload-item-provider-${item.id}`} className="text-sm text-ink-dim">Source</label>
                        <select
                          id={`upload-item-provider-${item.id}`}
                          value={UPLOAD_PROVIDERS.some((p) => p.value === item.sourceProvider) ? item.sourceProvider : "__custom__"}
                          onChange={(event) => {
                            const v = event.target.value;
                            const resolved = v === "__custom__" ? "" : v;
                            const models = UPLOAD_PROVIDER_MODELS[resolved];
                            setQueuedUploads((current) =>
                              current.map((upload) => upload.id === item.id ? { ...upload, sourceProvider: resolved, sourceModel: models ? models[0].value : null } : upload)
                            );
                          }}
                          disabled={uploading}
                          className="h-8 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                        >
                          {UPLOAD_PROVIDERS.map((p) => (
                            <option key={p.value} value={p.value}>{p.label}</option>
                          ))}
                          {!UPLOAD_PROVIDERS.some((p) => p.value === item.sourceProvider) && item.sourceProvider && (
                            <option value="__custom__">{item.sourceProvider}</option>
                          )}
                        </select>
                      </div>

                      {UPLOAD_PROVIDER_MODELS[item.sourceProvider] && (
                        <div className="space-y-1">
                          <label htmlFor={`upload-item-version-${item.id}`} className="text-sm text-ink-dim">Version</label>
                          <select
                            id={`upload-item-version-${item.id}`}
                            value={item.sourceModel ?? UPLOAD_PROVIDER_MODELS[item.sourceProvider][0].value}
                            onChange={(event) => setQueuedUploads((current) =>
                              current.map((upload) => upload.id === item.id ? { ...upload, sourceModel: event.target.value } : upload)
                            )}
                            disabled={uploading}
                            className="h-8 w-full border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                          >
                            {UPLOAD_PROVIDER_MODELS[item.sourceProvider].map((m) => (
                              <option key={m.value} value={m.value}>{m.label}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      {item.sourceProvider === "suno" && (
                        <div className="space-y-3  border border-line bg-white/3 px-3 py-3">
                          <SliderWithInput
                            label="Style Influence"
                            value={item.sunoStyleInfluence}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((u) => u.id === item.id ? { ...u, sunoStyleInfluence: v } : u)
                            )}
                            disabled={uploading}
                          />
                          <SliderWithInput
                            label="Weirdness"
                            value={item.sunoWeirdness}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((u) => u.id === item.id ? { ...u, sunoWeirdness: v } : u)
                            )}
                            disabled={uploading}
                          />
                        </div>
                      )}

                      {item.sourceProvider === "suno" && isSunoV6Model(item.sourceModel) && (
                        <div className="space-y-3 border border-line bg-white/3 px-3 py-3">
                          <div>
                            <label className="block text-sm text-ink-dim mb-2">Style Variety</label>
                            <div className="flex flex-wrap gap-1.5">
                              {(["off", "normal", "high", "extra", "max"] as const).map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  disabled={uploading}
                                  onClick={() => setQueuedUploads((current) =>
                                    current.map((u) => u.id === item.id ? { ...u, sunoVariety: v } : u)
                                  )}
                                  className={`px-2.5 py-1 text-xs font-medium transition-colors border ${item.sunoVariety === v ? "border-violet-400/40 bg-violet-500/40 text-violet-200" : "border-line bg-white/5 text-ink-dim hover:bg-white/10"}`}
                                >
                                  {v.charAt(0).toUpperCase() + v.slice(1)}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-ink-dim">Max Mode</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={item.sunoMaxMode}
                              disabled={uploading}
                              onClick={() => setQueuedUploads((current) =>
                                current.map((u) => u.id === item.id ? { ...u, sunoMaxMode: !u.sunoMaxMode } : u)
                              )}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${item.sunoMaxMode ? "bg-violet-500" : "bg-white/15"}`}
                            >
                              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${item.sunoMaxMode ? "translate-x-4" : "translate-x-0"}`} />
                            </button>
                          </div>
                          <div>
                            <label className="block text-sm text-ink-dim mb-2">Audio Format</label>
                            <div className="flex gap-1.5">
                              {(["mp3", "m4a", "wav"] as const).map((fmt) => (
                                <button
                                  key={fmt}
                                  type="button"
                                  disabled={uploading}
                                  onClick={() => setQueuedUploads((current) =>
                                    current.map((u) => u.id === item.id ? { ...u, sunoAudioFormat: fmt } : u)
                                  )}
                                  className={`flex-1 py-1.5 text-xs font-medium uppercase tracking-wide transition-colors border ${item.sunoAudioFormat === fmt ? "border-violet-400/40 bg-violet-500/40 text-violet-200" : "border-line bg-white/5 text-ink-dim hover:bg-white/10"}`}
                                >
                                  {fmt}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Mozart AI options — same sliders as the provider's
                          Advanced panel, kept as upload metadata only. */}
                      {item.sourceProvider === "mozart" && (
                        <div className="space-y-3 border border-line bg-white/3 px-3 py-3">
                          <StopSlider
                            label="Prompt strength"
                            value={item.mozartPromptStrength}
                            stops={MOZART_PROMPT_STRENGTH_STOPS}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((u) => u.id === item.id ? { ...u, mozartPromptStrength: v } : u)
                            )}
                            disabled={uploading}
                          />
                          <StopSlider
                            label="Lyrics strength"
                            value={item.mozartLyricsStrength}
                            stops={MOZART_LYRICS_STRENGTH_STOPS}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((u) => u.id === item.id ? { ...u, mozartLyricsStrength: v } : u)
                            )}
                            disabled={uploading || item.instrumental}
                          />
                          <StopSlider
                            label="Creative variation"
                            value={item.mozartCreativeVariation}
                            stops={MOZART_CREATIVE_VARIATION_STOPS}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((u) => u.id === item.id ? { ...u, mozartCreativeVariation: v } : u)
                            )}
                            disabled={uploading}
                          />
                          <div>
                            <label className="block text-sm text-ink-dim mb-2">Vocal gender</label>
                            <div className="flex flex-wrap gap-1.5">
                              {MOZART_VOCAL_GENDERS.map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  disabled={uploading || item.instrumental}
                                  onClick={() => setQueuedUploads((current) =>
                                    current.map((u) => u.id === item.id ? { ...u, mozartVocalGender: v } : u)
                                  )}
                                  className={`px-2.5 py-1 text-xs font-medium transition-colors border ${item.mozartVocalGender === v ? "border-violet-400/40 bg-violet-500/40 text-violet-200" : "border-line bg-white/5 text-ink-dim hover:bg-white/10"}`}
                                >
                                  {v.charAt(0).toUpperCase() + v.slice(1)}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <label className="text-sm text-ink-dim">Instrumental</label>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.instrumental}
                          disabled={uploading}
                          onClick={() => setQueuedUploads((current) =>
                            current.map((upload) =>
                              upload.id === item.id ? { ...upload, instrumental: !upload.instrumental } : upload
                            )
                          )}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${item.instrumental ? "bg-accent" : "bg-white/15"}`}
                        >
                          <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${item.instrumental ? "translate-x-4" : "translate-x-0"}`} />
                        </button>
                      </div>

                      <div className={`grid gap-2 ${item.instrumental ? "grid-cols-1" : "grid-cols-2"}`}>
                        {!item.instrumental && (
                          <div className="space-y-1">
                            <label htmlFor={`upload-item-lyrics-${item.id}`} className="text-sm text-ink-dim">Lyrics</label>
                            <textarea
                              id={`upload-item-lyrics-${item.id}`}
                              value={item.lyrics}
                              onChange={(event) => {
                                const v = event.target.value;
                                setQueuedUploads((current) =>
                                  current.map((upload) => upload.id === item.id ? { ...upload, lyrics: v } : upload)
                                );
                              }}
                              rows={2}
                              disabled={uploading}
                              placeholder="Paste lyrics"
                              className="w-full  border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line/25 resize-none"
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <label htmlFor={`upload-item-prompt-${item.id}`} className="text-sm text-ink-dim">Prompt</label>
                          <textarea
                            id={`upload-item-prompt-${item.id}`}
                            value={item.prompt}
                            onChange={(event) => {
                              const v = event.target.value;
                              setQueuedUploads((current) =>
                                current.map((upload) => upload.id === item.id ? { ...upload, prompt: v } : upload)
                              );
                            }}
                            rows={2}
                            disabled={uploading}
                            placeholder="Style / mood / context"
                            className="w-full  border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line/25 resize-none"
                          />
                        </div>
                      </div>

                      {item.sourceProvider === "melodygenie" && (
                        <div className="space-y-3  border border-line bg-white/3 px-3 py-3">
                          <div className="space-y-1">
                            <label htmlFor={`upload-item-genie-artist-${item.id}`} className="text-xs text-ink-muted">Artist Influence</label>
                            <AutocompleteInput
                              id={`upload-item-genie-artist-${item.id}`}
                              value={item.melodyGenieArtistInfluence}
                              onChange={(v) => setQueuedUploads((current) =>
                                current.map((upload) => upload.id === item.id ? { ...upload, melodyGenieArtistInfluence: v } : upload)
                              )}
                              disabled={uploading}
                              placeholder="e.g. Billie Eilish"
                              suggestions={knownArtistNames}
                              className="h-8 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor={`upload-item-genie-additions-${item.id}`} className="text-xs text-ink-muted">Additions</label>
                            <textarea
                              id={`upload-item-genie-additions-${item.id}`}
                              value={item.melodyGenieAdditions}
                              onChange={(event) => {
                                const v = event.target.value;
                                setQueuedUploads((current) =>
                                  current.map((upload) => upload.id === item.id ? { ...upload, melodyGenieAdditions: v } : upload)
                                );
                              }}
                              rows={2}
                              disabled={uploading}
                              placeholder="Extra elements you added, e.g. spanish guitar, orchestral strings"
                              className="w-full  border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line/25 resize-none"
                            />
                          </div>

                          <InfluenceSlider
                            id={`upload-item-genie-style-${item.id}`}
                            label="Style Influence"
                            value={item.melodyGenieStyleInfluence}
                            onChange={(v) => setQueuedUploads((current) =>
                              current.map((upload) => upload.id === item.id ? { ...upload, melodyGenieStyleInfluence: v } : upload)
                            )}
                            leftLabel="Freer"
                            rightLabel="Exactly their sound"
                            disabled={uploading}
                          />

                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-sm text-ink">Influence with my DNA</p>
                              <p className="text-xs text-ink-dim">Your DNA profile steered this generation</p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={item.melodyGenieDnaInfluence}
                              disabled={uploading}
                              onClick={() => setQueuedUploads((current) =>
                                current.map((upload) => upload.id === item.id ? { ...upload, melodyGenieDnaInfluence: !upload.melodyGenieDnaInfluence } : upload)
                              )}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${item.melodyGenieDnaInfluence ? "bg-emerald-400" : "bg-white/15"}`}
                            >
                              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${item.melodyGenieDnaInfluence ? "translate-x-4" : "translate-x-0"}`} />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => {
                            setPendingMetadataTargetId(item.id);
                            uploadMetadataInputRef.current?.click();
                          }}
                          className="h-8 rounded-full border border-line bg-surface px-3 text-sm font-medium text-ink-muted transition-colors hover:border-line/25 hover:text-ink"
                        >
                          {item.metadataFile ? "Replace metadata TXT/LRC" : "Attach metadata TXT/LRC"}
                        </button>
                        {item.metadataFile && (
                          <>
                            <span className="truncate text-xs text-ink/55">{item.metadataFile.name}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setQueuedUploads((current) =>
                                  current.map((upload) =>
                                    upload.id === item.id ? { ...upload, metadataFile: null } : upload
                                  )
                                );
                              }}
                              className="text-sm text-red-300/85 hover:text-red-200"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => {
                            setPendingLicenseTargetId(item.id);
                            uploadLicenseInputRef.current?.click();
                          }}
                          className="h-8 rounded-full border border-line bg-surface px-3 text-sm font-medium text-ink-muted transition-colors hover:border-line/25 hover:text-ink"
                        >
                          {item.licenseFile ? "Replace license PDF" : "Attach license PDF"}
                        </button>
                        {item.licenseFile && (
                          <>
                            <span className="truncate text-xs text-ink/55">{item.licenseFile.name}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setQueuedUploads((current) =>
                                  current.map((upload) =>
                                    upload.id === item.id ? { ...upload, licenseFile: null } : upload
                                  )
                                );
                              }}
                              className="text-sm text-red-300/85 hover:text-red-200"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {uploadError && (
              <div className=" border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-400">
                <span className="font-semibold">Error:</span> {uploadError}
              </div>
            )}

            {uploadNotice && (
              <div className=" border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm text-emerald-400">
                <span className="font-semibold">Success:</span> {uploadNotice}
              </div>
            )}

            {rejectedFiles.length > 0 && (
              <div className=" border border-amber-500/20 bg-amber-500/5 p-3">
                <p className="text-sm font-semibold text-amber-300">Rejected files</p>
                <ul className="mt-2 space-y-1 text-sm text-amber-200/80">
                  {rejectedFiles.map((file, idx) => (
                    <li key={idx}>
                      <span className="font-medium">{file.filename}</span>: {file.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="border-t border-line px-5 py-4">
            {uploadedHistory.length > 0 && queuedUploads.length === 0 ? (
              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full  bg-emerald-500 text-sm font-semibold text-black transition-colors hover:bg-emerald-400"
              >
                Done / View in Library
              </button>
            ) : (
              <button
                type="button"
                disabled={uploading || queuedUploads.length === 0}
                onClick={handleStartUpload}
                className="h-11 w-full  bg-white text-sm font-semibold text-black transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-65"
              >
                {uploading ? "Uploading..." : `Upload ${queuedUploads.length} file(s)`}
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
