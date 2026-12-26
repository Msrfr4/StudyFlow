export interface AIMessage { role: "user" | "model"; text: string }
export const HISTORY_MAX_MESSAGES: number;
export const HISTORY_MAX_CHARS: number;
export const CHAT_TIMEOUT_MS: number;
export const TRANSLATE_TIMEOUT_MS: number;
export function capHistory(messages: AIMessage[], maxMessages?: number, maxChars?: number): AIMessage[];
export function buildRequestBody(messages: AIMessage[], instruction: string): unknown;
export interface GeminiModelOption { id: string; label: string }
export const GEMINI_MODELS: GeminiModelOption[];
export const DEFAULT_GEMINI_MODEL: string;
export function extractErrorDetail(body: unknown): string;
export function mapHttpError(status: number, body?: unknown): string;
export function describeRequestError(error: unknown, kind?: "timeout" | "cancelled" | "network" | "other"): string;
export function extractReplyText(data: unknown): string;
export interface AiSessionSnapshot { key: string; model: string; version: number }
export function normalizeAiSession(payload: unknown): AiSessionSnapshot | null;
export interface AiSessionTracker {
  accept(version: number): boolean;
  readonly appliedVersion: number;
}
export function createAiSessionTracker(): AiSessionTracker;
export type MarkdownBlock =
  | { type: "paragraph"; text: string }
  | { type: "code"; lang: string; text: string }
  | { type: "list"; ordered: boolean; items: string[] };
export function parseMarkdownLite(text: string): MarkdownBlock[];
export interface InlineToken { type: "text" | "bold" | "code"; text: string }
export function parseInline(text: string): InlineToken[];
