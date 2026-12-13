export type MediaKind = "video" | "image";

export type StudioModel = {
  id: string;
  label: string;
  kind: MediaKind;
  note: string;
};

export const MODELS: StudioModel[] = [
  {
    id: "gemini-omni-1.1-flash",
    label: "Omni Flash 1.1",
    kind: "video",
    note: "Fast video with sound. Landscape or portrait only.",
  },
  {
    id: "gemini-nano-banana-3",
    label: "Nano Banana 3",
    kind: "image",
    note: "Latest stills model. Alpha, layers, up to 8K.",
  },
  {
    id: "gemini-nano-banana-2.1",
    label: "Nano Banana 2.1",
    kind: "image",
    note: "Current image workhorse. Strong text and editing.",
  },
  {
    id: "gemini-3.1-flash-image",
    label: "Nano Banana 2",
    kind: "image",
    note: "Fast Flash image model with 4K output.",
  },
  {
    id: "gemini-3.1-flash-lite-image",
    label: "Nano Banana 2 Lite",
    kind: "image",
    note: "Cheapest and quickest stills. Best for drafts.",
  },
  {
    id: "gemini-3-pro-image",
    label: "Nano Banana Pro",
    kind: "image",
    note: "Premium stills with deeper instruction following.",
  },
];

export const DEFAULT_MODEL_ID = MODELS[0].id;
export const MODEL_ID = DEFAULT_MODEL_ID;
export const MODEL_NAME = MODELS[0].label;
export const KEY_LABEL = "Moamen api";

export const VIDEO_RATIOS = ["16:9", "9:16"] as const;
export const IMAGE_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "4:5", "5:4", "21:9"] as const;
export const RATIOS = VIDEO_RATIOS;

export const VIDEO_RESOLUTIONS = ["360p", "720p", "1080p", "4k"] as const;
export const IMAGE_SIZES = ["1K", "2K", "4K", "8K"] as const;
export const RESOLUTIONS = VIDEO_RESOLUTIONS;

export const DURATIONS = ["4s", "6s", "8s", "10s"] as const;

export const LOOKS = [
  {
    id: "natural",
    label: "Natural",
    note: "Your prompt, with nothing added.",
    suffix: "",
  },
  {
    id: "noir",
    label: "Noir",
    note: "Hard light, deep shadow, 35mm grain.",
    suffix:
      "Photographed like 35mm noir: hard key light, deep shadows, restrained color, fine grain.",
  },
  {
    id: "golden",
    label: "Golden hour",
    note: "Warm sun and a soft flare.",
    suffix: "Golden-hour sunlight, warm color, soft lens flare, gentle air.",
  },
  {
    id: "aerial",
    label: "Aerial",
    note: "A smooth, wide drone move.",
    suffix:
      "Smooth aerial camera, wide geography, crisp detail, light wind in the audio.",
  },
  {
    id: "product",
    label: "Product",
    note: "Clean studio light and a slow move.",
    suffix:
      "Clean studio product cinematography, soft controlled light, slow camera move, uncluttered background, no titles.",
  },
  {
    id: "neon",
    label: "Night city",
    note: "Wet streets and neon color.",
    suffix:
      "Rain-soaked city at night, neon reflections, anamorphic bokeh, atmospheric street audio.",
  },
] as const;

export type Ratio = (typeof VIDEO_RATIOS)[number] | (typeof IMAGE_RATIOS)[number];
export type Resolution = (typeof VIDEO_RESOLUTIONS)[number] | (typeof IMAGE_SIZES)[number];
export type Duration = (typeof DURATIONS)[number];
export type LookId = (typeof LOOKS)[number]["id"];
export type ModelId = (typeof MODELS)[number]["id"];

export type Clip = {
  id: string;
  createdAt: string;
  bytes: number;
  prompt: string;
  kind: MediaKind;
  modelId: string;
  aspectRatio: Ratio;
  resolution: Resolution;
  duration: Duration | null;
  look: LookId;
  interactionId: string;
  hasImage: boolean;
  parentId: string | null;
};

export function modelById(id: string) {
  return MODELS.find((model) => model.id === id) ?? MODELS[0];
}

export function isModelId(value: string): value is ModelId {
  return MODELS.some((model) => model.id === value);
}

export function isVideoRatio(value: string): value is (typeof VIDEO_RATIOS)[number] {
  return (VIDEO_RATIOS as readonly string[]).includes(value);
}

export function isImageRatio(value: string): value is (typeof IMAGE_RATIOS)[number] {
  return (IMAGE_RATIOS as readonly string[]).includes(value);
}

export function isRatio(value: string): value is Ratio {
  return isVideoRatio(value) || isImageRatio(value);
}

export function isVideoResolution(value: string): value is (typeof VIDEO_RESOLUTIONS)[number] {
  return (VIDEO_RESOLUTIONS as readonly string[]).includes(value);
}

export function isImageSize(value: string): value is (typeof IMAGE_SIZES)[number] {
  return (IMAGE_SIZES as readonly string[]).includes(value);
}

export function isResolution(value: string): value is Resolution {
  return isVideoResolution(value) || isImageSize(value);
}

export function isDuration(value: string): value is Duration {
  return (DURATIONS as readonly string[]).includes(value);
}

export function isLook(value: string): value is LookId {
  return LOOKS.some((look) => look.id === value);
}

export function lookById(id: string) {
  return LOOKS.find((look) => look.id === id) ?? LOOKS[0];
}

export function composePrompt(prompt: string, look: LookId, avoid: string) {
  const parts = [prompt.trim()];
  const suffix = lookById(look).suffix;
  if (suffix) parts.push(suffix);
  const cleaned = avoid.trim();
  if (cleaned) parts.push(`Do not include: ${cleaned}.`);
  return parts.join("\n\n");
}

export function frameStyle(ratio: string): { aspectRatio: string; width: string } {
  const [widthRaw, heightRaw] = ratio.split(":");
  const width = Number(widthRaw) || 16;
  const height = Number(heightRaw) || 9;
  const landscape = width >= height;
  return {
    aspectRatio: `${width} / ${height}`,
    width: landscape
      ? `min(100cqi, calc(100cqb * ${width} / ${height}), 960px)`
      : `min(100cqi, calc(100cqb * ${width} / ${height}))`,
  };
}

export function normalizeClip(raw: Partial<Clip> & { id: string }): Clip {
  const model = modelById(raw.modelId || DEFAULT_MODEL_ID);
  const kind = raw.kind === "image" || raw.kind === "video" ? raw.kind : model.kind;
  const aspectRatio = isRatio(String(raw.aspectRatio || ""))
    ? (raw.aspectRatio as Ratio)
    : kind === "image"
      ? "1:1"
      : "16:9";
  const resolution = isResolution(String(raw.resolution || ""))
    ? (raw.resolution as Resolution)
    : kind === "image"
      ? "1K"
      : "720p";
  const duration =
    kind === "video" && isDuration(String(raw.duration || ""))
      ? (raw.duration as Duration)
      : kind === "video"
        ? "6s"
        : null;

  return {
    id: raw.id,
    createdAt: raw.createdAt || new Date().toISOString(),
    bytes: typeof raw.bytes === "number" ? raw.bytes : 0,
    prompt: raw.prompt || "",
    kind,
    modelId: model.id,
    aspectRatio,
    resolution,
    duration,
    look: isLook(String(raw.look || "")) ? (raw.look as LookId) : "natural",
    interactionId: raw.interactionId || "",
    hasImage: Boolean(raw.hasImage),
    parentId: raw.parentId ?? null,
  };
}

export const VIDEO_SAMPLES = [
  {
    title: "Paper boat",
    text: "A paper boat crosses a sunlit stone courtyard fountain. The camera stays low with the water. Soft courtyard ambience, no dialogue.",
  },
  {
    title: "Ink in water",
    text: "Macro of black ink blooming through clear water, then a slow pull back to a glass desk by a window. Quiet piano, no text.",
  },
  {
    title: "Candle dessert",
    text: "A chef plates a dark chocolate dessert beside one candle. Steam rises as the camera slowly orbits. Close, tactile, no talking.",
  },
];

export const IMAGE_SAMPLES = [
  {
    title: "Lantern still",
    text: "A single brass lantern on wet cobblestones at dusk, soft fog, shallow depth of field, no text.",
  },
  {
    title: "Window portrait",
    text: "A quiet portrait by a tall window, soft side light, linen shirt, muted room tones, photographic, no logos.",
  },
  {
    title: "Marble product",
    text: "A ceramic perfume bottle on white marble, clean studio light, subtle reflection, catalog still, no text.",
  },
];

export const SAMPLES = VIDEO_SAMPLES;
