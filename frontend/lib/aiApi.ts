import type { LyricsDocument, LyricsLine, LyricsSegment } from "@/lib/types";

export type AiApiSettings = {
  baseUrl: string;
  model: string;
  apiKey: string;
  useForTranslation: boolean;
  useForReading: boolean;
};

export const DEFAULT_AI_SETTINGS: AiApiSettings = {
  baseUrl: "https://api.deepseek.com/v1",
  model: "deepseek-chat",
  apiKey: "",
  useForTranslation: true,
  useForReading: true,
};

const SETTINGS_KEY = "kana:ai-api-settings:v1";
const REQUEST_TIMEOUT_MS = 90_000;
const TRANSLATION_BATCH_LINES = 18;
const TRANSLATION_BATCH_CHARACTERS = 4_500;
const READING_BATCH_LINES = 10;
const KANJI_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff]/u;
const HIRAGANA_PATTERN = /^[ぁ-ゖー]+$/u;

type ChatMessage = {
  role: "system" | "user";
  content: string;
};

type ReadingCandidate = {
  line: LyricsLine;
  segment: LyricsSegment;
};

export type AiReadingCorrection = {
  corrections: Record<string, Record<string, string>>;
  changedCount: number;
};

function normalizeString(
  value: unknown,
  fallback: string,
  allowEmpty = false,
): string {
  return typeof value === "string" && (allowEmpty || value.trim())
    ? value.trim()
    : fallback;
}

export function normalizeAiSettings(
  value: Partial<AiApiSettings> | null | undefined,
): AiApiSettings {
  return {
    baseUrl: normalizeString(
      value?.baseUrl,
      DEFAULT_AI_SETTINGS.baseUrl,
    ).replace(/\/+$/, ""),
    model: normalizeString(value?.model, DEFAULT_AI_SETTINGS.model),
    apiKey: normalizeString(
      value?.apiKey,
      DEFAULT_AI_SETTINGS.apiKey,
      true,
    ),
    useForTranslation:
      typeof value?.useForTranslation === "boolean"
        ? value.useForTranslation
        : DEFAULT_AI_SETTINGS.useForTranslation,
    useForReading:
      typeof value?.useForReading === "boolean"
        ? value.useForReading
        : DEFAULT_AI_SETTINGS.useForReading,
  };
}

export function loadAiSettings(): AiApiSettings {
  if (typeof window === "undefined") {
    return DEFAULT_AI_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return DEFAULT_AI_SETTINGS;
    }
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null
      ? normalizeAiSettings(parsed as Partial<AiApiSettings>)
      : DEFAULT_AI_SETTINGS;
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}

export function saveAiSettings(
  settings: Partial<AiApiSettings>,
): AiApiSettings {
  const normalized = normalizeAiSettings(settings);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(normalized),
      );
    } catch {
      // The settings still apply for the current session.
    }
  }
  return normalized;
}

export function isAiConfigured(
  purpose: "translation" | "reading",
  settings: AiApiSettings = loadAiSettings(),
): boolean {
  return Boolean(
    settings.apiKey.trim() &&
      settings.model.trim() &&
      settings.baseUrl.trim() &&
      (purpose === "translation"
        ? settings.useForTranslation
        : settings.useForReading),
  );
}

function getChatEndpoint(baseUrl: string): string {
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl.trim());
  } catch {
    throw new Error("API 地址格式不正确。");
  }
  if (!["http:", "https:"].includes(endpoint.protocol)) {
    throw new Error("API 地址必须使用 http 或 https。");
  }
  const path = endpoint.pathname.replace(/\/+$/, "");
  endpoint.pathname = path.endsWith("/chat/completions")
    ? path
    : `${path}/chat/completions`;
  return endpoint.toString();
}

function getResponseContent(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("API 返回了无法识别的数据。");
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices[0]) {
    throw new Error("API 没有返回有效内容。");
  }
  const message = (choices[0] as { message?: unknown }).message;
  const content =
    typeof message === "object" && message !== null
      ? (message as { content?: unknown }).content
      : null;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        if (typeof part === "object" && part !== null) {
          const value = (part as { text?: unknown }).text;
          return typeof value === "string" ? value : "";
        }
        return "";
      })
      .join("");
  }
  throw new Error("API 返回的内容为空。");
}

async function getApiError(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null) {
      const detail =
        (payload as { error?: unknown }).error ??
        (payload as { detail?: unknown }).detail ??
        (payload as { message?: unknown }).message;
      if (typeof detail === "string" && detail.trim()) {
        return detail.trim().slice(0, 180);
      }
      if (typeof detail === "object" && detail !== null) {
        const message = (detail as { message?: unknown }).message;
        if (typeof message === "string" && message.trim()) {
          return message.trim().slice(0, 180);
        }
      }
    }
  } catch {
    // Use the HTTP status when the error body is not JSON.
  }
  return `请求失败（HTTP ${response.status}）`;
}

async function requestChat(
  settings: AiApiSettings,
  messages: ChatMessage[],
  signal?: AbortSignal,
): Promise<string> {
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(getChatEndpoint(settings.baseUrl), {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${settings.apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: settings.model.trim(),
        messages,
        temperature: 0.1,
        stream: false,
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`AI API 请求失败：${await getApiError(response)}`);
    }
    return getResponseContent(await response.json());
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      if (timedOut) {
        throw new Error("AI API 请求超时，请检查网络或模型配置。");
      }
      throw error;
    }
    if (error instanceof TypeError) {
      throw new Error("无法连接 AI API，请检查地址、网络和跨域设置。");
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onAbort);
  }
}

function extractJsonValue(content: string): unknown {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const startCandidates = [cleaned.indexOf("["), cleaned.indexOf("{")].filter(
    (index) => index >= 0,
  );
  if (startCandidates.length === 0) {
    throw new Error("AI 返回内容中没有 JSON 数据。");
  }
  const start = Math.min(...startCandidates);
  const opening = cleaned[start];
  const closing = opening === "[" ? "]" : "}";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < cleaned.length; index += 1) {
    const character = cleaned[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === opening) {
      depth += 1;
    } else if (character === closing) {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(cleaned.slice(start, index + 1));
      }
    }
  }
  throw new Error("AI 返回的 JSON 不完整。");
}

function buildBatches(
  lines: string[],
  maxLines: number,
  maxCharacters: number,
): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let characters = 0;

  for (const line of lines) {
    if (
      batch.length > 0 &&
      (batch.length >= maxLines ||
        characters + line.length > maxCharacters)
    ) {
      batches.push(batch);
      batch = [];
      characters = 0;
    }
    batch.push(line);
    characters += line.length;
  }
  if (batch.length > 0) {
    batches.push(batch);
  }
  return batches;
}

export async function translateLinesWithAi(
  lines: string[],
  settings: AiApiSettings = loadAiSettings(),
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  if (!isAiConfigured("translation", settings)) {
    throw new Error("尚未配置 AI 翻译 API。");
  }
  const uniqueLines = Array.from(
    new Set(lines.map((line) => line.trim()).filter(Boolean)),
  );
  const result: Record<string, string> = {};

  for (const batch of buildBatches(
    uniqueLines,
    TRANSLATION_BATCH_LINES,
    TRANSLATION_BATCH_CHARACTERS,
  )) {
    const content = await requestChat(
      settings,
      [
        {
          role: "system",
          content:
            "You are a professional Japanese-to-Simplified-Chinese lyrics translator. Translate every item in the input JSON array into natural, faithful Simplified Chinese, preserving tone, punctuation and order. Return only a JSON array of strings with exactly the same length. Do not add explanations.",
        },
        {
          role: "user",
          content: JSON.stringify(batch),
        },
      ],
      signal,
    );
    const parsed = extractJsonValue(content);
    if (
      !Array.isArray(parsed) ||
      parsed.length !== batch.length ||
      !parsed.every((item) => typeof item === "string")
    ) {
      throw new Error("AI 翻译返回的条数或格式不一致。");
    }
    batch.forEach((line, index) => {
      const translation = parsed[index].trim();
      if (translation) {
        result[line] = translation;
      }
    });
  }

  if (Object.keys(result).length === 0) {
    throw new Error("AI 翻译没有返回有效结果。");
  }
  return result;
}

function toHiraganaReading(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const normalized = Array.from(value.trim().replace(/\s+/g, ""))
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 0x30a1 && code <= 0x30f6
        ? String.fromCodePoint(code - 0x60)
        : character;
    })
    .join("");
  return HIRAGANA_PATTERN.test(normalized) ? normalized : "";
}

function getReadingCandidates(document: LyricsDocument): ReadingCandidate[] {
  const candidates: ReadingCandidate[] = [];
  for (const line of document.lines) {
    if (line.is_blank || !line.original_text.trim()) {
      continue;
    }
    for (const segment of line.segments) {
      if (
        segment.confirmed_reading ||
        !segment.surface.trim() ||
        (!KANJI_PATTERN.test(segment.surface) &&
          !segment.needs_review)
      ) {
        continue;
      }
      candidates.push({ line, segment });
    }
  }
  return candidates;
}

function buildReadingBatches(
  candidates: ReadingCandidate[],
): ReadingCandidate[][] {
  const groups = new Map<number, ReadingCandidate[]>();
  for (const candidate of candidates) {
    const current = groups.get(candidate.line.line_index) ?? [];
    current.push(candidate);
    groups.set(candidate.line.line_index, current);
  }
  const lines = Array.from(groups.entries()).map(([lineIndex, segments]) => ({
    lineIndex,
    segments,
  }));
  const batches: Array<typeof lines> = [];
  for (let index = 0; index < lines.length; index += READING_BATCH_LINES) {
    batches.push(lines.slice(index, index + READING_BATCH_LINES));
  }
  return batches.map((batch) => batch.flatMap((entry) => entry.segments));
}

export async function correctReadingsWithAi(
  document: LyricsDocument,
  settings: AiApiSettings = loadAiSettings(),
  signal?: AbortSignal,
): Promise<AiReadingCorrection> {
  if (!isAiConfigured("reading", settings)) {
    throw new Error("尚未配置 AI 读音校正 API。");
  }
  const candidates = getReadingCandidates(document);
  if (candidates.length === 0) {
    return { corrections: {}, changedCount: 0 };
  }

  const corrections: Record<string, Record<string, string>> = {};
  let changedCount = 0;
  for (const batch of buildReadingBatches(candidates)) {
    const lineMap = new Map<number, LyricsLine>();
    for (const { line } of batch) {
      lineMap.set(line.line_index, line);
    }
    const input = Array.from(lineMap.values()).map((line) => ({
      line_index: line.line_index,
      text: line.original_text,
      segments: line.segments.map((segment) => ({
        segment_index: segment.segment_index,
        surface: segment.surface,
        dictionary_form: segment.dictionary_form,
        part_of_speech: segment.part_of_speech,
        current_reading:
          segment.confirmed_reading ||
          segment.effective_reading ||
          segment.detected_reading,
        confirmed: Boolean(segment.confirmed_reading),
        needs_review: segment.needs_review,
      })),
    }));
    const content = await requestChat(
      settings,
      [
        {
          role: "system",
          content:
            "You are a Japanese lyric reading editor. Use the full lyric line to choose the most natural context-appropriate hiragana reading for each non-confirmed kanji segment. Do not change manually confirmed segments, punctuation, English or numbers. Return only JSON in this exact shape: {\"readings\":[{\"line_index\":0,\"segment_index\":0,\"reading\":\"よみ\"}]}. Readings must contain hiragana and optional ー only.",
        },
        {
          role: "user",
          content: JSON.stringify(input),
        },
      ],
      signal,
    );
    const parsed = extractJsonValue(content);
    const readings =
      typeof parsed === "object" &&
      parsed !== null &&
      Array.isArray((parsed as { readings?: unknown }).readings)
        ? (parsed as { readings: unknown[] }).readings
        : Array.isArray(parsed)
          ? parsed
          : null;
    if (!readings) {
      throw new Error("AI 读音校正返回格式不正确。");
    }

    for (const item of readings) {
      if (typeof item !== "object" || item === null) {
        continue;
      }
      const value = item as Record<string, unknown>;
      const lineIndex = Number(value.line_index);
      const segmentIndex = Number(value.segment_index);
      const line = lineMap.get(lineIndex);
      if (!line) {
        continue;
      }
      const segment = line.segments.find(
        (entry) =>
          entry.segment_index === segmentIndex &&
          !entry.confirmed_reading,
      );
      if (!segment) {
        continue;
      }
      const reading = toHiraganaReading(value.reading);
      const current =
        segment.confirmed_reading ||
        segment.effective_reading ||
        segment.detected_reading;
      if (!reading || reading === current) {
        continue;
      }
      corrections[line.id] ??= {};
      corrections[line.id][segment.id] = reading;
      changedCount += 1;
    }
  }

  return { corrections, changedCount };
}
