"use client";

import { env } from "./env";
import { getAccessToken } from "./supabase";
import type {
  AiConnection,
  AiConnections,
  AiUsage,
  AvatarImage,
  AvatarState,
  BoardKind,
  BoardPost,
  BoardStatus,
  BoardComment,
  ChatEvent,
  ChatLatest,
  ChatList,
  ChatListQuery,
  ChatPatch,
  ChatSummary,
  ChatRequest,
  FeedbackChip,
  GenerateRequest,
  Health,
  ImportedProduct,
  Item,
  ItemCreate,
  ItemList,
  ItemPatch,
  LearningLog,
  PhotoRef,
  PhotoRole,
  OutfitCard,
  Provider,
  Region,
  StyleAttributes,
  StyleProfile,
  TagResult,
  TaskSetting,
  TimeOfDay,
  TodayResult,
  User,
  UserPatch,
  Weather,
} from "./types";

export const QUOTA_MESSAGE = "오늘 무료 사용량을 다 썼어요. 내일 다시 쓰거나 내 AI 키를 연결하세요.";

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${env.apiBase}/api/v1${path}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    if (body?.error?.code) return new ApiError(body.error.code, body.error.message, res.status);
  } catch {
    /* not JSON */
  }
  if (res.status === 401) return new ApiError("UNAUTHORIZED", "다시 로그인해 주세요.", 401);
  return new ApiError("HTTP_ERROR", "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.", res.status);
}

async function request<T>(
  method: string,
  path: string,
  opts: { body?: unknown; query?: Query; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = opts.auth === false ? {} : await authHeaders();
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", 0);
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.code === "FREE_QUOTA_EXCEEDED" ? QUOTA_MESSAGE : e.message;
  if (e instanceof Error) return e.message;
  return "알 수 없는 오류가 났어요.";
}

// ── 상태 · 개발 ──
export const getHealth = () => request<Health>("GET", "/health", { auth: false });
export const devSession = (account: "a" | "b") =>
  request<{ access_token: string; refresh_token: string }>("POST", "/dev/session", {
    body: { account },
    auth: false,
  });

// ── 프로필 ──
export const getMe = () => request<User>("GET", "/me");
export const patchMe = (body: UserPatch) => request<User>("PATCH", "/me", { body });
export const deleteMe = () => request<void>("DELETE", "/me");
export const deleteExclusion = (id: string) => request<void>("DELETE", `/me/exclusions/${id}`);
export const getLearningLog = () => request<LearningLog>("GET", "/me/learning-log");

// ── 옷장 ──
export const getUploadUrl = (content_type: string) =>
  request<{ path: string; upload_url: string }>("POST", "/items/upload-url", { body: { content_type } });
export const tagItem = (image_path: string, extra: { main_role?: PhotoRole; photos?: PhotoRef[]; hint?: string } = {}) =>
  request<TagResult>("POST", "/items/tag", { body: { image_path, ...extra } });
export const createItem = (body: ItemCreate) => request<Item>("POST", "/items", { body });
export const listItems = (q: { category?: string; color?: string; season?: string; active?: "true" | "false" | "all" } = {}) =>
  request<ItemList>("GET", "/items", { query: q });
export const patchItem = (id: string, body: ItemPatch) => request<Item>("PATCH", `/items/${id}`, { body });
export const deleteItem = (id: string) => request<void>("DELETE", `/items/${id}`);

// ── 쇼핑몰 주소로 가져오기 (피드백 #20) ──
export const importPage = (url: string) => request<ImportedProduct>("POST", "/items/import/page", { body: { url } });

/** The chosen product photo, fetched by the API (public addresses only) so the browser can resize it. */
export async function importImage(url: string, referer?: string): Promise<File> {
  let res: Response;
  try {
    res = await fetch(buildUrl("/items/import/image"), {
      method: "POST",
      headers: { ...(await authHeaders()), "Content-Type": "application/json" },
      body: JSON.stringify({ url, referer: referer || null }),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", 0);
  }
  if (!res.ok) throw await toApiError(res);
  const blob = await res.blob();
  return new File([blob], "import", { type: blob.type || "image/jpeg" });
}

export async function uploadImage(blob: Blob, contentType: string): Promise<string> {
  const { path, upload_url } = await getUploadUrl(contentType);
  return putSigned(upload_url, path, blob, contentType);
}

async function putSigned(upload_url: string, path: string, blob: Blob, contentType: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(upload_url, { method: "PUT", headers: { "content-type": contentType }, body: blob });
  } catch {
    throw new ApiError("UPLOAD_FAILED", "사진을 올리지 못했어요. 다시 시도해 주세요.", 0);
  }
  if (!res.ok) throw new ApiError("UPLOAD_FAILED", "사진을 올리지 못했어요. 다시 시도해 주세요.", res.status);
  return path;
}

// ── 피드백 게시판 ──
export async function uploadBoardImage(blob: Blob, contentType: string): Promise<string> {
  const { path, upload_url } = await request<{ path: string; upload_url: string }>("POST", "/board/upload-url", {
    body: { content_type: contentType },
  });
  return putSigned(upload_url, path, blob, contentType);
}
export const createBoardPost = (body: { kind: BoardKind; body: string; page?: string; device?: string; image_paths: string[] }) =>
  request<BoardPost>("POST", "/board/posts", { body });
export const getMyBoard = () => request<{ posts: BoardPost[]; unread: number }>("GET", "/board/mine");
export const markBoardSeen = () => request<void>("POST", "/board/mine/seen");
export const addBoardComment = (id: number, body: { body: string; image_paths: string[] }) =>
  request<BoardComment>("POST", `/board/posts/${id}/comments`, { body });
export const adminListBoard = () =>
  request<{ posts: BoardPost[]; counts: Record<BoardStatus, number> }>("GET", "/admin/board");
export const adminSetBoardStatus = (id: number, status: BoardStatus) =>
  request<BoardPost>("PATCH", `/admin/board/${id}`, { body: { status } });
export const adminReplyBoard = (id: number, body: { body: string; image_paths: string[] }) =>
  request<BoardPost>("POST", `/admin/board/${id}/comments`, { body });

// ── 추구미 ──
export const createStyleProfile = (body: {
  attributes: StyleAttributes;
  style_name?: string;
  source_text?: string;
  is_default?: true;
}) => request<StyleProfile>("POST", "/style-profiles", { body });
/** Free text → attributes for the user to check in the steps (not saved). */
export const analyzeStyle = (text: string) =>
  request<{ style_name: string; attributes: StyleAttributes }>("POST", "/style-profiles/analyze", { body: { text } });
export const listStyleProfiles = () => request<{ profiles: StyleProfile[] }>("GET", "/style-profiles");
export const patchStyleProfile = (
  id: string,
  body: { style_name?: string; attributes?: StyleAttributes; is_default?: true },
) => request<StyleProfile>("PATCH", `/style-profiles/${id}`, { body });
export const deleteStyleProfile = (id: string) => request<void>("DELETE", `/style-profiles/${id}`);

// ── 날씨·지역 ──
export const getWeather = (q: { date: string; time_of_day?: TimeOfDay; nx?: number; ny?: number }) =>
  request<Weather>("GET", "/weather", { query: q });
export const searchRegions = (q: string) => request<{ regions: Region[] }>("GET", "/regions", { query: { q } });
export const nearestRegion = (lat: number, lon: number) =>
  request<{ region: Region }>("GET", "/regions/nearest", { query: { lat, lon } });

// ── 대화 ──
export const getChatLatest = () => request<ChatLatest>("GET", "/chat/latest");
export const listChats = (q: ChatListQuery = {}) =>
  request<ChatList>("GET", "/chat/conversations", { query: { ...q, saved: q.saved || undefined } });
export const getChat = (id: string) => request<ChatLatest>("GET", `/chat/conversations/${encodeURIComponent(id)}`);
export const patchChat = (id: string, body: ChatPatch) =>
  request<ChatSummary>("PATCH", `/chat/conversations/${encodeURIComponent(id)}`, { body });
export const deleteChat = (id: string) => request<void>("DELETE", `/chat/conversations/${encodeURIComponent(id)}`);

/** POST /chat as SSE. EventSource can't POST, so parse the stream manually. */
export async function streamChat(
  body: ChatRequest,
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const headers = { ...(await authHeaders()), "Content-Type": "application/json", Accept: "text/event-stream" };
  let res: Response;
  try {
    res = await fetch(buildUrl("/chat"), { method: "POST", headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return;
    throw new ApiError("NETWORK_ERROR", "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", 0);
  }
  if (!res.ok || !res.body) throw await toApiError(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (block: string) => {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (!data.length) return;
    try {
      onEvent({ event, data: JSON.parse(data.join("\n")) } as ChatEvent);
    } catch {
      /* ignore malformed event */
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      flush(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  if (buffer.trim()) flush(buffer);
}

// ── 오늘의 코디 · 저장 ──
export const generateOutfits = (body: GenerateRequest) => request<TodayResult>("POST", "/outfits/generate", { body });
export const outfitFeedback = (id: string, body: { chip?: FeedbackChip; message?: string }) =>
  request<TodayResult>("POST", `/outfits/${id}/feedback`, { body });
export const setFavorite = (id: string, on: boolean) =>
  request<{ id: string; is_favorite: boolean }>(on ? "POST" : "DELETE", `/outfits/${id}/favorite`);
export const listOutfits = (q: { favorite?: boolean; occasion?: string; limit?: number }) =>
  request<{ outfits: OutfitCard[]; occasions: string[] }>("GET", "/outfits", { query: q });

// ── AI 연결 ──
export const getAiConnections = () => request<AiConnections>("GET", "/ai/connections");
export const connectAi = (provider: Provider, api_key: string, monthly_limit_usd?: number | null) =>
  request<AiConnection>("POST", `/ai/connections/${provider}`, { body: { api_key, monthly_limit_usd } });
export const patchAiConnection = (provider: Provider, monthly_limit_usd: number | null) =>
  request<AiConnection>("PATCH", `/ai/connections/${provider}`, { body: { monthly_limit_usd } });
export const disconnectAi = (provider: Provider) => request<void>("DELETE", `/ai/connections/${provider}`);
export const getTaskSettings = () => request<{ tasks: TaskSetting[] }>("GET", "/ai/task-settings");
export const testTaskSetting = (task: string, provider: string, model: string) =>
  request<{ ok: boolean; label: string; ms?: number; message?: string }>("POST", "/ai/task-settings/test", {
    body: { task, provider, model },
  });
export const putTaskSettings = (tasks: { task: string; provider: string; model: string }[]) =>
  request<{ tasks: TaskSetting[] }>("PUT", "/ai/task-settings", { body: { tasks } });
export const getAiUsage = (month?: string) => request<AiUsage>("GET", "/ai/usage", { query: { month } });

// ── 내 아바타 · 입어 보기 (made with the user's own Gemini/OpenAI key) ──
export const getAvatar = () => request<AvatarState>("GET", "/avatar");
export const createAvatar = (body: { mode: "photo" | "body"; photo_path?: string; note?: string }) =>
  request<AvatarImage>("POST", "/avatar", { body });
export const editAvatar = (from_id: string, message: string) =>
  request<AvatarImage>("POST", "/avatar/edit", { body: { from_id, message } });
export const setCurrentAvatar = (id: string) => request<void>("POST", `/avatar/${id}/current`);
export const deleteAvatarImage = (id: string) => request<void>("DELETE", `/avatar/${id}`);
export const getTryons = (outfitId: string) =>
  request<{ tryons: AvatarImage[] }>("GET", `/outfits/${outfitId}/tryon`);
export const makeTryon = (outfitId: string) => request<AvatarImage>("POST", `/outfits/${outfitId}/tryon`);
/** The newest try-on of each outfit, keyed by outfit id (outfits never tried on are left out). */
export const getLatestTryons = (outfitIds: string[]) =>
  request<{ tryons: Record<string, AvatarImage> }>("GET", "/tryons/latest", { query: { outfit_ids: outfitIds.join(",") } });
