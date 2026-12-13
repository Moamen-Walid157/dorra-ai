"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { BrandLogo } from "@/components/brand";
import { clearKey, readKey, saveKey } from "@/lib/access";
import { listClips, readMedia, removeClip, saveClip } from "@/lib/clips";
import { checkModel, generateImage, generateVideo } from "@/lib/gemini";
import {
  DURATIONS,
  IMAGE_RATIOS,
  IMAGE_SAMPLES,
  IMAGE_SIZES,
  KEY_LABEL,
  LOOKS,
  MODELS,
  VIDEO_RATIOS,
  VIDEO_RESOLUTIONS,
  VIDEO_SAMPLES,
  frameStyle,
  lookById,
  modelById,
  type Clip,
  type Duration,
  type LookId,
  type ModelId,
  type Ratio,
  type Resolution,
} from "@/lib/options";

type Status = { ok: boolean; name: string; reason?: string };
type Still = { id: string; data: string; preview: string };
type BatchProgress = { current: number; total: number };

const MAX_REF_IMAGES = 8;

const draftRatio = (clip: Clip | null, ratio: Ratio) => clip?.aspectRatio ?? ratio;

function formatTc(seconds: number) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const whole = Math.floor(safe % 60);
  const frames = Math.floor((safe % 1) * 24);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `00:${pad(minutes)}:${pad(whole)}:${pad(frames)}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function downloadName(clip: Clip) {
  return `dorra-${clip.id}.${clip.kind === "video" ? "mp4" : "png"}`;
}

async function stillFromFile(file: File) {
  if (!file.type.startsWith("image/")) {
    throw new Error("Use a JPG, PNG, or WebP still.");
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not read that still.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("Could not prepare that still.");
  const dataUrl = await blobToDataUrl(blob);
  return { data: dataUrl.split(",")[1] || "", preview: dataUrl };
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that still."));
    reader.readAsDataURL(blob);
  });
}

async function blobToInline(blob: Blob) {
  const dataUrl = await blobToDataUrl(blob);
  return {
    data: dataUrl.split(",")[1] || "",
    mimeType: blob.type || "image/png",
  };
}

export default function Studio() {
  const [apiKey, setApiKey] = useState("");
  const [modelId, setModelId] = useState<ModelId>(MODELS[0].id);
  const [prompt, setPrompt] = useState("");
  const [revision, setRevision] = useState("");
  const [avoid, setAvoid] = useState("");
  const [ratio, setRatio] = useState<Ratio>("16:9");
  const [duration, setDuration] = useState<Duration>("6s");
  const [resolution, setResolution] = useState<Resolution>("720p");
  const [look, setLook] = useState<LookId>("natural");
  const [images, setImages] = useState<Still[]>([]);
  const [over, setOver] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [rendering, setRendering] = useState<"new" | "edit" | null>(null);
  const [batch, setBatch] = useState<BatchProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [time, setTime] = useState(0);
  const [muted, setMuted] = useState(true);
  const [armed, setArmed] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const urlsRef = useRef<Record<string, string>>({});
  const videoRef = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const keyReady = apiKey.trim().length >= 10;

  const selectedModel = modelById(modelId);
  const isVideo = selectedModel.kind === "video";
  const samples = isVideo ? VIDEO_SAMPLES : IMAGE_SAMPLES;
  const ratioOptions = isVideo ? VIDEO_RATIOS : IMAGE_RATIOS;
  const sizeOptions = isVideo
    ? VIDEO_RESOLUTIONS
    : modelId === "gemini-nano-banana-3"
      ? IMAGE_SIZES
      : IMAGE_SIZES.filter((size) => size !== "8K");
  const active = clips.find((clip) => clip.id === activeId) ?? null;
  const frame = draftRatio(active, ratio);
  const selectedLook = lookById(look);
  const canRevise =
    Boolean(active) &&
    ((active?.kind === "video" && Boolean(active.interactionId)) || active?.kind === "image");

  useEffect(() => {
    setApiKey(readKey());
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!keyReady) {
      setStatus({
        ok: false,
        name: selectedModel.label,
        reason: "Paste your Google AI key in the top bar to render.",
      });
      return;
    }
    setStatus(null);
    checkModel(apiKey, modelId)
      .then((name) => {
        if (!cancelled) setStatus({ ok: true, name });
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setStatus({
            ok: false,
            name: selectedModel.label,
            reason: caught instanceof Error ? caught.message : "Could not reach Google.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [apiKey, keyReady, modelId, selectedModel.label]);

  useEffect(() => {
    let cancelled = false;
    listClips()
      .then(async (stored) => {
        const nextUrls: Record<string, string> = {};
        for (const clip of stored) {
          const media = await readMedia(clip.id);
          if (!media) continue;
          nextUrls[clip.id] = URL.createObjectURL(media);
        }
        if (cancelled) {
          Object.values(nextUrls).forEach((url) => URL.revokeObjectURL(url));
          return;
        }
        urlsRef.current = nextUrls;
        setUrls(nextUrls);
        setClips(stored);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  function commitKey(value: string) {
    const next = value.trim();
    setApiKey(next);
    saveKey(next);
    setError("");
  }

  useEffect(() => {
    return () => {
      Object.values(urlsRef.current).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    if (!rendering) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [rendering]);

  useEffect(() => {
    setMuted(true);
    setTime(0);
    const node = videoRef.current;
    if (!node || !active || active.kind !== "video") return;
    node.play().catch(() => undefined);
  }, [active]);

  useEffect(() => {
    if (!modelOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!modelMenuRef.current?.contains(event.target as Node)) setModelOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setModelOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [modelOpen]);

  function chooseModel(nextId: ModelId) {
    const next = modelById(nextId);
    const previous = modelById(modelId);
    setModelId(next.id as ModelId);
    setModelOpen(false);
    setError("");
    if (next.kind === "video") {
      if (previous.kind !== "video") {
        setRatio("16:9");
        setResolution("720p");
      } else {
        setRatio((current) => ((VIDEO_RATIOS as readonly string[]).includes(current) ? current : "16:9"));
        setResolution((current) =>
          (VIDEO_RESOLUTIONS as readonly string[]).includes(current) ? current : "720p",
        );
      }
    } else if (previous.kind !== "image") {
      setRatio("1:1");
      setResolution("1K");
    } else {
      setRatio((current) => ((IMAGE_RATIOS as readonly string[]).includes(current) ? current : "1:1"));
      const allow8k = next.id === "gemini-nano-banana-3";
      setResolution((current) => {
        if (current === "8K" && !allow8k) return "4K";
        return (IMAGE_SIZES as readonly string[]).includes(current) ? current : "1K";
      });
    }
  }

  async function takeFiles(list: FileList | File[] | null | undefined) {
    const files = list ? Array.from(list).filter((file) => file.type.startsWith("image/")) : [];
    if (!files.length) return;
    try {
      setError("");
      const room = MAX_REF_IMAGES - images.length;
      if (room <= 0) {
        setError(`You can attach up to ${MAX_REF_IMAGES} reference images.`);
        return;
      }
      const picked = files.slice(0, room);
      const next: Still[] = [];
      for (const file of picked) {
        const still = await stillFromFile(file);
        next.push({ id: crypto.randomUUID(), ...still });
      }
      setImages((current) => [...current, ...next].slice(0, MAX_REF_IMAGES));
      if (files.length > room) {
        setError(`Added ${picked.length}. Max is ${MAX_REF_IMAGES} reference images.`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not use that still.");
    }
  }

  function removeImage(id: string) {
    setImages((current) => current.filter((item) => item.id !== id));
  }

  async function commitClip(clip: Clip, blob: Blob) {
    const dropped = await saveClip(clip, blob);
    const url = URL.createObjectURL(blob);
    for (const id of dropped) {
      const old = urlsRef.current[id];
      if (old) URL.revokeObjectURL(old);
      delete urlsRef.current[id];
    }
    urlsRef.current[clip.id] = url;
    setUrls({ ...urlsRef.current });
    setClips((current) => [clip, ...current.filter((item) => item.id !== clip.id && !dropped.includes(item.id))]);
    setActiveId(clip.id);
  }

  async function render(kind: "new" | "edit") {
    if (busy.current) return;
    if (!keyReady) {
      setError("Paste your Google AI key in the top bar first.");
      return;
    }
    const text = kind === "edit" ? revision.trim() : prompt.trim();
    if (text.length < 8) {
      setError(kind === "edit" ? "Say what should change." : "Describe the shot in a little more detail.");
      return;
    }

    const workingKind = kind === "edit" && active ? active.kind : selectedModel.kind;
    const workingModelId = kind === "edit" && active ? active.modelId : selectedModel.id;

    if (kind === "edit" && workingKind === "video" && !active?.interactionId) {
      setError("This cut cannot be revised. Render a new shot instead.");
      return;
    }
    if (kind === "edit" && workingKind === "image" && !active) {
      setError("Open a still before revising it.");
      return;
    }

    const refs: Array<{ data: string; mimeType: string } | null> =
      kind === "new" && images.length > 0
        ? images.map((item) => ({ data: item.data, mimeType: "image/jpeg" }))
        : [null];

    busy.current = true;
    setRendering(kind);
    setBatch(refs.length > 1 ? { current: 0, total: refs.length } : null);
    setElapsed(0);
    setError("");
    const failures: string[] = [];
    let completed = 0;

    try {
      const aspectRatio = kind === "edit" && active ? active.aspectRatio : ratio;
      const resolutionChoice = kind === "edit" && active ? active.resolution : resolution;
      const durationChoice =
        kind === "edit" && active?.duration
          ? active.duration
          : workingKind === "video"
            ? duration
            : null;
      const lookChoice = kind === "edit" && active ? active.look : look;

      for (let index = 0; index < refs.length; index += 1) {
        const source = refs[index];
        if (refs.length > 1) setBatch({ current: index + 1, total: refs.length });

        try {
          let blob: Blob;
          let interactionId = "";

          if (workingKind === "video") {
            if (!durationChoice) throw new Error("Pick a length for the video.");
            const result = await generateVideo(apiKey, {
              modelId: workingModelId,
              prompt: text,
              aspectRatio,
              resolution: resolutionChoice,
              duration: durationChoice,
              look: lookChoice,
              avoid: kind === "edit" ? "" : avoid,
              image: kind === "new" ? source : null,
              previousInteractionId: kind === "edit" ? active?.interactionId ?? null : null,
            });
            blob = result.blob;
            interactionId = result.interactionId;
          } else {
            let imageSource: { data: string; mimeType: string } | null =
              kind === "new" ? source : null;
            if (kind === "edit" && active) {
              const media = await readMedia(active.id);
              if (!media) throw new Error("Could not load the still to revise.");
              imageSource = await blobToInline(media);
            }
            const result = await generateImage(apiKey, {
              modelId: workingModelId,
              prompt: text,
              aspectRatio,
              imageSize: resolutionChoice,
              look: lookChoice,
              avoid: kind === "edit" ? "" : avoid,
              image: imageSource,
            });
            blob = result.blob;
          }

          const clip: Clip = {
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            bytes: blob.size,
            prompt: text,
            kind: workingKind,
            modelId: workingModelId,
            aspectRatio,
            resolution: resolutionChoice,
            duration: durationChoice,
            look: lookChoice,
            interactionId,
            hasImage: Boolean(kind === "new" && source) || (kind === "edit" && workingKind === "image"),
            parentId: kind === "edit" ? active?.id ?? null : null,
          };
          await commitClip(clip, blob);
          completed += 1;
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : "The render failed.";
          failures.push(refs.length > 1 ? `Image ${index + 1}: ${message}` : message);
          if (refs.length === 1) throw caught;
        }
      }

      if (kind === "edit") setRevision("");
      if (kind === "new" && completed > 0 && images.length > 0) setImages([]);
      if (failures.length) {
        setError(
          completed > 0
            ? `Finished ${completed}/${refs.length}. ${failures.join(" · ")}`
            : failures.join(" · "),
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The render failed.");
    } finally {
      busy.current = false;
      setRendering(null);
      setBatch(null);
    }
  }

  async function remove(id: string) {
    if (armed !== id) {
      setArmed(id);
      return;
    }
    setArmed(null);
    try {
      await removeClip(id);
    } catch {
      setError("Could not delete that shot.");
      return;
    }
    const old = urlsRef.current[id];
    if (old) URL.revokeObjectURL(old);
    delete urlsRef.current[id];
    setUrls({ ...urlsRef.current });
    setClips((current) => current.filter((clip) => clip.id !== id));
    if (activeId === id) setActiveId(null);
  }

  function onPromptKey(event: KeyboardEvent<HTMLTextAreaElement>, kind: "new" | "edit") {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void render(kind);
    }
  }

  const frameCss = frameStyle(frame) as CSSProperties;
  const activeModelLabel = active ? modelById(active.modelId).label : selectedModel.label;
  const showingResult = Boolean(active && urls[active.id]);

  return (
    <main className={`shell ${showingResult ? "has-result" : "is-idle"}`}>
      <header className="topbar">
        <a className="brand compact" href="/" aria-label="Dorra home">
          <BrandLogo className="brand-logo-nav" />
        </a>
        <div className="status-wrap">
          <label className="key-field" htmlFor="studio-key">
            <span>Key</span>
            <input
              id="studio-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste Google AI key"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              onBlur={(event) => commitKey(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitKey(event.currentTarget.value);
                  event.currentTarget.blur();
                }
              }}
            />
          </label>
          <div className={`status ${status ? (status.ok ? "ok" : "bad") : ""}`} title={status?.reason || selectedModel.label}>
            <strong>
              <i className="dot" />
              {status?.ok ? `${KEY_LABEL} · live` : status ? "Key needs attention" : "Checking key"}
            </strong>
          </div>
          {apiKey && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                clearKey();
                setApiKey("");
                setStatus({
                  ok: false,
                  name: selectedModel.label,
                  reason: "Paste your Google AI key in the top bar to render.",
                });
              }}
            >
              Clear key
            </button>
          )}
        </div>
      </header>

      <section className="orbit">
        {!showingResult && (
          <div className="welcome">
            <BrandLogo className="brand-logo-hero" />
            <p className="welcome-copy">Where should we start?</p>
          </div>
        )}

        {showingResult && active && (
          <div className="result">
            <div className="fit">
              <div className="frame" style={frameCss}>
                {active.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={active.id} src={urls[active.id]} alt="" className="still" />
                ) : (
                  <video
                    ref={videoRef}
                    key={active.id}
                    src={urls[active.id]}
                    controls
                    playsInline
                    muted={muted}
                    onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
                  />
                )}
                <div className="marks" aria-hidden>
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                {active.kind === "video" && <div className="tc">{formatTc(rendering ? elapsed : time)}</div>}
                {rendering && (
                  <>
                    <div className="rec">
                      <i /> {(rendering === "edit" ? active.kind === "image" : !isVideo) ? "GEN" : "REC"}{" "}
                      {formatTc(elapsed).slice(3, 8)}
                    </div>
                    <div className="scan" />
                    <div className="indeterminate" aria-hidden>
                      <i />
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="under">
              <div>
                <p>{active.prompt}</p>
                <div className="meta">
                  <span>
                    {active.aspectRatio} · {active.resolution}
                    {active.duration ? ` · ${active.duration}` : ""}
                  </span>
                  <span>{lookById(active.look).label}</span>
                  <span>{activeModelLabel}</span>
                  <span>{formatBytes(active.bytes)}</span>
                </div>
              </div>
              <div className="row">
                {active.kind === "video" && (
                  <button type="button" className="ghost" onClick={() => setMuted((value) => !value)}>
                    {muted ? "Sound on" : "Mute"}
                  </button>
                )}
                {urls[active.id] && (
                  <a className="ghost" href={urls[active.id]} download={downloadName(active)}>
                    Download
                  </a>
                )}
                <button type="button" className="ghost" onClick={() => setActiveId(null)}>
                  Clear
                </button>
              </div>
            </div>
          </div>
        )}

        <form
          className="agent"
          onSubmit={(event) => {
            event.preventDefault();
            void render("new");
          }}
        >
          {status && !status.ok && status.reason && <p className="alert">{status.reason}</p>}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}

          <div className="agent-part prompt-part">
            <div className={`prompt-bar ${over ? "over" : ""} ${images.length ? "has-attach" : ""}`}>
              <div className="bar-zone attach-zone">
                <button
                  type="button"
                  className="bar-plus"
                  aria-label={isVideo ? "Add starting stills" : "Add reference images"}
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setOver(false);
                    void takeFiles(event.dataTransfer.files);
                  }}
                >
                  <span aria-hidden>+</span>
                  {images.length > 0 && <i className="attach-dot" />}
                </button>
              </div>

              <div className="bar-zone prompt-zone">
                <textarea
                  id="prompt"
                  className="bar-input"
                  value={prompt}
                  maxLength={4000}
                  rows={2}
                  placeholder={
                    images.length > 1
                      ? isVideo
                        ? `One prompt → ${images.length} videos`
                        : `One prompt → ${images.length} stills`
                      : isVideo
                        ? "Ask Dorra for a shot"
                        : "Ask Dorra for a still"
                  }
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={(event) => onPromptKey(event, "new")}
                  onFocus={() => setSettingsOpen(true)}
                />
              </div>

              <div className="bar-zone model-zone" ref={modelMenuRef}>
                <button
                  type="button"
                  className={`bar-model ${modelOpen ? "open" : ""}`}
                  aria-haspopup="listbox"
                  aria-expanded={modelOpen}
                  aria-label="Model"
                  onClick={() => setModelOpen((value) => !value)}
                >
                  <i className="model-dot" aria-hidden />
                  <span className="bar-model-label">{selectedModel.label}</span>
                  <span className="bar-model-kind">{selectedModel.kind}</span>
                  <svg className="chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                    <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </button>
                {modelOpen && (
                  <div className="model-menu" role="listbox" aria-label="Choose a model">
                    <div className="model-group">
                      <p className="model-group-label">Video</p>
                      {MODELS.filter((model) => model.kind === "video").map((model) => (
                        <button
                          key={model.id}
                          type="button"
                          role="option"
                          aria-selected={model.id === modelId}
                          className={`model-option ${model.id === modelId ? "selected" : ""}`}
                          onClick={() => chooseModel(model.id as ModelId)}
                        >
                          <span>{model.label}</span>
                          <small>{model.note}</small>
                        </button>
                      ))}
                    </div>
                    <div className="model-group">
                      <p className="model-group-label">Image</p>
                      {MODELS.filter((model) => model.kind === "image").map((model) => (
                        <button
                          key={model.id}
                          type="button"
                          role="option"
                          aria-selected={model.id === modelId}
                          className={`model-option ${model.id === modelId ? "selected" : ""}`}
                          onClick={() => chooseModel(model.id as ModelId)}
                        >
                          <span>{model.label}</span>
                          <small>{model.note}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="bar-zone send-zone">
                <button
                  className="bar-send"
                  type="submit"
                  disabled={Boolean(rendering) || !keyReady || prompt.trim().length < 8}
                  aria-label={
                    images.length > 1
                      ? isVideo
                        ? `Render ${images.length} videos`
                        : `Generate ${images.length} stills`
                      : isVideo
                        ? "Render shot"
                        : "Generate still"
                  }
                >
                  {rendering === "new" ? (
                    <span className="bar-send-label">
                      {batch ? `${batch.current}/${batch.total}` : `${elapsed}s`}
                    </span>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
                      <path d="M3 9h12M10 4l5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              </div>

              <input
                ref={fileRef}
                hidden
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  void takeFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </div>

            {images.length > 0 && (
              <div className="attach-strip" aria-label={isVideo ? "Starting stills" : "Reference images"}>
                <div className="attach-meta">
                  <span>
                    {images.length} {isVideo ? "still" : "image"}
                    {images.length === 1 ? "" : "s"}
                    {images.length > 1
                      ? isVideo
                        ? " · same prompt → one video each"
                        : " · same prompt → one still each"
                      : ""}
                  </span>
                  <button type="button" className="ghost" onClick={() => setImages([])}>
                    Clear all
                  </button>
                </div>
                <div className="attach-thumbs">
                  {images.map((item, index) => (
                    <div className="attach-chip" key={item.id}>
                      <img className="thumb" alt="" src={item.preview} />
                      <span>{index + 1}</span>
                      <button type="button" className="ghost" onClick={() => removeImage(item.id)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="agent-part suggestions-part">
            <div className="part-label">Suggestions</div>
            <div className="samples" aria-label={isVideo ? "Sample shots" : "Sample stills"}>
              {samples.map((sample) => (
                <button key={sample.title} type="button" onClick={() => setPrompt(sample.text)}>
                  {sample.title}
                </button>
              ))}
              <button
                type="button"
                className="settings-toggle"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen((value) => !value)}
              >
                {settingsOpen ? "Hide settings" : "Settings"}
              </button>
            </div>
          </div>

          <div className={`agent-part settings-tray ${settingsOpen ? "open" : ""}`}>
            <div className="settings-head">
              <div>
                <div className="part-label">Settings</div>
                <p className="fine">{selectedModel.note}</p>
              </div>
              <span className="settings-badge">{selectedModel.kind}</span>
            </div>

            <div className="setting-card">
              <div className="label">Look</div>
              <div className="looks">
                {LOOKS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={look === item.id}
                    onClick={() => setLook(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="note">{selectedLook.note}</p>
            </div>

            <div className="settings-grid">
              <div className="setting-card">
                <div className="label">Frame</div>
                <div className="segment wrap">
                  {ratioOptions.map((item) => (
                    <button key={item} type="button" aria-pressed={ratio === item} onClick={() => setRatio(item)}>
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              {isVideo && (
                <div className="setting-card">
                  <div className="label">Length</div>
                  <div className="segment">
                    {DURATIONS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={duration === item}
                        onClick={() => setDuration(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="setting-card">
                <div className="label">{isVideo ? "Resolution" : "Size"}</div>
                <div className="segment">
                  {sizeOptions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={resolution === item}
                      onClick={() => setResolution(item)}
                    >
                      {item === "4k" ? "4K" : item}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="setting-card">
              <label className="label" htmlFor="avoid">
                Leave something out
              </label>
              <textarea
                id="avoid"
                value={avoid}
                maxLength={300}
                placeholder="captions, logos, extra people"
                onChange={(event) => setAvoid(event.target.value)}
              />
            </div>

            {canRevise && active && (
              <div className="setting-card revise">
                <label htmlFor="revision">{active.kind === "image" ? "Revise this still" : "Revise this cut"}</label>
                <textarea
                  id="revision"
                  value={revision}
                  maxLength={2000}
                  placeholder={
                    active.kind === "image"
                      ? "Make the light warmer. Keep the composition."
                      : "Make the light warmer. Keep everything else the same."
                  }
                  onChange={(event) => setRevision(event.target.value)}
                  onKeyDown={(event) => onPromptKey(event, "edit")}
                />
                <button
                  className="ghost"
                  type="button"
                  disabled={Boolean(rendering) || revision.trim().length < 8}
                  onClick={() => void render("edit")}
                >
                  {rendering === "edit" ? `Revising · ${elapsed}s` : "Apply revision"}
                </button>
              </div>
            )}
          </div>
        </form>
      </section>

      <footer className="reelbar">
        <div className="reel-head">
          <h2>Screened</h2>
          <span className="hint">
            {clips.length === 0 ? "Nothing on the reel yet" : `${clips.length} piece${clips.length === 1 ? "" : "s"}`}
          </span>
        </div>
        {clips.length === 0 ? (
          <div className="empty-reel">Shots and stills collect here, newest first.</div>
        ) : (
          <div className="reel">
            {clips.map((clip, index) => (
              <div
                key={clip.id}
                className={`tile ${clip.id === activeId ? "active" : ""}`}
                style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
              >
                <button type="button" className="tile-main" onClick={() => setActiveId(clip.id)}>
                  <span>
                    {clip.parentId ? "Revision · " : ""}
                    {clip.kind === "image" ? "Still · " : ""}
                    {formatWhen(clip.createdAt)} · {clip.aspectRatio}
                    {clip.duration ? ` · ${clip.duration}` : ` · ${clip.resolution}`}
                  </span>
                </button>
                {urls[clip.id] &&
                  (clip.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={urls[clip.id]} alt="" />
                  ) : (
                    <video src={`${urls[clip.id]}#t=0.4`} muted preload="metadata" />
                  ))}
                <button type="button" className="tile-x" onClick={() => void remove(clip.id)}>
                  {armed === clip.id ? "Sure?" : "Delete"}
                </button>
              </div>
            ))}
          </div>
        )}
      </footer>
    </main>
  );
}
