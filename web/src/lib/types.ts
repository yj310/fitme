// Mirrors docs/api-contract.md. Keep in sync with the API.

export type Category = "outer" | "top" | "bottom" | "dress" | "shoes" | "bag" | "accessory";
export type Task = "chat" | "tagging" | "style";
export type Provider = "gemini" | "anthropic" | "openai";
export type TimeOfDay = "morning" | "afternoon" | "evening" | "all";
export type MoodCode = "neat" | "comfy" | "dressy" | "warm";
export type FeedbackChip = "change_top" | "too_plain" | "warmer" | "reroll";

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export interface Health {
  status: string;
  app_env: string;
  models: { chat: string; tagging: string; style: string } | null;
}

export type OnboardingStep = "body" | "style" | "closet";

export interface PersistentExclusion {
  id: string;
  type: string;
  target: string;
  target_label: string;
  scope: string[] | null;
  created_at: string;
}

export interface BodyMeasurements {
  shoulder?: number | null;
  chest?: number | null;
  waist?: number | null;
  hip?: number | null;
}

export interface User {
  id: string;
  nickname: string | null;
  avatar_url: string | null;
  personal_color: string | null;
  home_region: string | null;
  region_code: string | null;
  grid_nx: number | null;
  grid_ny: number | null;
  gender: Gender | null;
  height_cm: number | null;
  usual_sizes: { top?: "S" | "M" | "L" | "XL"; bottom_waist?: number };
  body_traits: string[];
  body_measurements: BodyMeasurements | null;
  onboarding_state: {
    steps?: Partial<Record<OnboardingStep, { status: "done" | "skipped"; at: string }>>;
    completed_at?: string;
  };
  persistent_exclusions: PersistentExclusion[];
  default_style: { id: string; style_name: string } | null;
  closet_count: number;
  /** 피드백 게시판 관리자 (ADMIN_USER_IDS on the server) */
  is_admin: boolean;
  created_at: string;
}

export type Gender = "female" | "male";

export type UserPatch = Partial<
  Pick<
    User,
    | "nickname"
    | "personal_color"
    | "gender"
    | "height_cm"
    | "usual_sizes"
    | "body_traits"
    | "body_measurements"
    | "region_code"
  >
> & {
  onboarding_step?: { step: OnboardingStep; status: "done" | "skipped" };
  complete_onboarding?: boolean;
};

export interface LearningEvent {
  type: "exclusion" | "dislike" | "favorite" | "style_added";
  date: string;
  text: string;
}

export interface LearningLog {
  events: LearningEvent[];
  total: number;
  last_updated: string | null;
}

export interface TagSuggestion {
  category: Category;
  subcategory: string;
  color: string;
  pattern: string;
  fit: string;
  material: string | null;
  seasons: string[];
  style_tags: string[];
  formality: 1 | 2 | 3;
  warmth: 1 | 2 | 3;
}

/** Extra photos of one item. worn = the user wearing it (the AI's first reference); model/product = shop photos. */
export type PhotoRole = "worn" | "model" | "product";

export interface PhotoRef {
  path: string;
  role: PhotoRole;
  /** A photo of another colour: fit reference only. */
  other_color: boolean;
}

export interface ItemPhoto extends PhotoRef {
  url: string | null;
}

/** A shop's 실측 사이즈 table: one row of numbers (cm) per size; null where the shop left it blank. */
export interface SizeTable {
  unit: "cm";
  columns: string[];
  rows: { size: string; values: (number | null)[] }[];
}

/** The garment's measurements for the size the user owns (from the size table). */
export interface Measurements {
  size: string;
  unit: "cm";
  values: Record<string, number>;
}

export interface Item extends TagSuggestion {
  id: string;
  image_path: string | null;
  image_url: string | null;
  photos: ItemPhoto[];
  /** What the main photo shows. */
  main_role: PhotoRole;
  name: string;
  brand: string | null;
  size_label: string | null;
  memo: string | null;
  tag_confidence: Record<string, number>;
  tag_source: "ai" | "user_edited" | "manual";
  is_active: boolean;
  created_at: string;
  measurements?: Measurements | null;
  /** The shop product page it was imported from. */
  source_url?: string | null;
}

export interface ItemCreate extends TagSuggestion {
  image_path: string | null;
  name?: string;
  brand?: string | null;
  size_label?: string | null;
  memo?: string | null;
  tag_confidence?: Record<string, number>;
  tag_source: "ai" | "user_edited" | "manual";
  photos?: PhotoRef[];
  main_role?: PhotoRole;
  measurements?: Measurements | null;
  source_url?: string | null;
}

export type ItemPatch = Partial<Omit<ItemCreate, "image_path">> & { is_active?: boolean; image_path?: string };

export interface ItemCounts {
  all: number;
  outer: number;
  top: number;
  bottom: number;
  dress: number;
  shoes: number;
  bag: number;
  accessory: number;
  archived: number;
}

export interface ItemList {
  items: Item[];
  counts: ItemCounts;
}

/** A product read from a shopping page (feedback #20) — by the API from a URL, or by the 'FITME에 담기' bookmarklet. */
export interface ImportedProduct {
  url: string;
  host: string;
  title: string;
  brand: string;
  images: string[];
  variants: { label: string; image: string }[];
  option_groups: { name: string; values: string[] }[];
  size_table?: SizeTable | null;
  /** Came from an older saved 'FITME에 담기' bookmark that can't read everything yet. */
  outdated?: boolean;
}

export interface TagResult {
  tags: TagSuggestion;
  confidence: Record<string, number>;
  name: string;
}

export interface StyleAttributes {
  style_tags: string[];
  preferred_colors: string[];
  silhouette: { top: string[]; bottom: string[] };
  mood: string[];
  avoid: { subcategories: string[]; colors: string[] };
}

export interface StyleProfile {
  id: string;
  style_name: string;
  source_text: string | null;
  attributes: StyleAttributes;
  is_default: boolean;
  created_at: string;
}


export interface OutfitItem {
  id: string;
  role: Category;
  name: string;
  image_url: string | null;
  subcategory: string;
  color: string;
}

export interface OutfitCard {
  id: string;
  rank: number;
  title: string;
  score: number;
  score_detail: { style: number; harmony: number; situation: number; preference: number };
  reasons: string[];
  is_favorite: boolean;
  items: OutfitItem[];
  occasion: string | null;
  target_date: string | null;
  version: number;
  source: "chat" | "today";
  created_at: string;
}

export interface WeatherSummary {
  available: true;
  date: string;
  time_of_day: TimeOfDay;
  temp: number;
  min: number | null;
  max: number | null;
  sky: string;
  pty: string;
  pop: number;
  wind: number;
  label: string;
  base_datetime: string;
  stale: boolean;
}

export interface WeatherUnavailable {
  available: false;
  date: string;
  reason: "OUT_OF_RANGE" | "UNAVAILABLE" | "NO_REGION";
}

export type Weather = WeatherSummary | WeatherUnavailable;

export interface Region {
  code: string;
  name: string;
  sido: string;
  sigungu: string;
  nx: number;
  ny: number;
}

export interface MissingCategory {
  category: Category;
  have: number;
  need: number;
}

export interface Notice {
  code: string;
  message: string;
}

// ── Chat SSE ──
export interface Step {
  tool: string;
  summary: string;
  status: "running" | "done" | "failed";
  ms?: number;
}

export interface OutfitsEvent {
  version: number;
  label: string | null;
  occasion: string | null;
  title: string;
  outfits: OutfitCard[];
  missing?: MissingCategory[];
}

export interface AskOption {
  label: string;
  value: string;
}

export interface AskEvent {
  ask_id: string;
  kind: "remember" | "clarify";
  question: string;
  options: AskOption[];
}

export interface DoneEvent {
  run_id: string;
  conversation_id: string;
  steps: number;
  ms: number;
}

export type ChatEvent =
  | { event: "meta"; data: { conversation_id: string; run_id: string } }
  | { event: "step"; data: Step }
  | { event: "notice"; data: Notice }
  | { event: "message"; data: { delta: string } }
  | { event: "outfits"; data: OutfitsEvent }
  | { event: "ask"; data: AskEvent }
  | { event: "done"; data: DoneEvent }
  | { event: "favorite"; data: { outfit_id: string; is_favorite: boolean } }
  | { event: "error"; data: { code: string; message: string } };

export interface ChatRequest {
  conversation_id: string | null;
  message: string;
  answer?: { ask_id: string; value: string };
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  payload: {
    steps?: Step[];
    run?: { steps: number; ms: number };
    outfits?: OutfitsEvent;
    ask?: AskEvent;
    answered?: boolean;
  } | null;
}

/** One chat in the history list (GET /chat/conversations). */
export interface ChatSummary {
  id: string;
  title: string | null;
  updated_at: string;
  pinned: boolean;
  /** The situation the agent understood (소개팅, 출근…), when it has one. */
  occasion: string | null;
  /** Outfits in the latest result. */
  outfit_count: number;
  /** At least one outfit from this chat is saved (♥). */
  has_saved: boolean;
}

export interface ChatList {
  conversations: ChatSummary[];
  /** Cursor for the next page; null at the end. */
  next_before: string | null;
  /** First page only: all chats / chats with a saved outfit. */
  total?: number;
  saved_total?: number;
}

export interface ChatListQuery {
  q?: string;
  before?: string;
  limit?: number;
  saved?: boolean;
}

export interface ChatPatch {
  title?: string;
  pinned?: boolean;
}

export interface ChatLatest {
  conversation: ChatSummary | null;
  messages: ChatMessage[];
  current: OutfitsEvent | null;
}

// ── Today ──
export interface GenerateRequest {
  date: string;
  time_of_day?: TimeOfDay;
  nx?: number;
  ny?: number;
  region_code?: string;
  schedule?: string;
  moods?: MoodCode[];
  temp_band?: string;
  /** Answers to "조건을 풀어 볼까요?" on the today page. */
  relax?: ("exclusions" | "weather")[];
}

export interface TodayResult {
  weather: Weather;
  outfits: OutfitCard[];
  missing: MissingCategory[];
  message: string | null;
  /** Set when nothing could be picked and the agent asks (e.g. "조건을 풀어 볼까요?"). */
  ask?: AskEvent | null;
  run_id: string;
  notice?: Notice;
}

// ── AI ──
export interface AiConnection {
  provider: Provider;
  key_last4: string;
  status: "active" | "invalid";
  monthly_limit_usd: number | null;
  verified_at: string | null;
  /** Tasks the API moved onto this key because they were still on the free model (connect only). */
  switched_tasks?: string[];
}

export interface AiConnections {
  free: { provider: string; model_label: string; notice: string };
  connections: AiConnection[];
  providers: Provider[];
}

export interface TaskSetting {
  task: Task;
  label: string;
  provider: string;
  model: string;
  source: "free" | "byok";
  choices: { provider: string; model: string; label: string }[];
}

export interface AiUsage {
  month: string;
  byok: {
    provider: Provider;
    requests: number;
    input_tokens: number;
    output_tokens: number;
    est_cost_usd: number;
    monthly_limit_usd: number | null;
  }[];
  free: {
    agent_runs_today: number;
    agent_runs_limit: number;
    tagging_today: number;
    tagging_limit: number;
  };
  notices: { code: string; provider: string; message: string; at: string }[];
}

// ── 피드백 게시판 ──
export type BoardKind = "bug" | "idea" | "etc";
export type BoardStatus = "new" | "doing" | "done" | "hold";

export interface BoardImage {
  path: string;
  url: string | null;
}

export interface BoardComment {
  id: number;
  /** "status": the admin changed the status (shown as a line in the timeline) */
  kind: "comment" | "status";
  is_admin: boolean;
  body: string;
  status: BoardStatus | null;
  images: BoardImage[];
  created_at: string;
}

export interface BoardPost {
  id: number;
  kind: BoardKind;
  title: string;
  body: string;
  status: BoardStatus;
  page: string | null;
  device: string | null;
  images: BoardImage[];
  comments: BoardComment[];
  created_at: string;
  updated_at: string | null;
  admin_updated_at: string | null;
  /** 내 피드백: the admin changed something the author hasn't seen yet */
  unread?: boolean;
  /** admin view: author's nickname */
  author?: string;
}

/** A version of 내 아바타, or a try-on image of a saved outfit (kind "tryon"). */
export interface AvatarImage {
  id: string;
  kind: "avatar" | "tryon";
  source: "photo" | "body" | "edit" | "tryon";
  prompt: string | null;
  parent_id: string | null;
  outfit_id: string | null;
  is_current: boolean;
  created_at: string;
  image_url: string | null;
}

export interface AvatarState {
  versions: AvatarImage[];
  /** The connected key that draws (Gemini first, then OpenAI); null when neither is connected. */
  engine: { provider: string; label: string } | null;
}
