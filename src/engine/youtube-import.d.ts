export function youtubeVideoId(input: string): string;
export function canonicalYoutubeWatchUrl(input: string): string;
export function parseYtdlpProgress(line: string): number | null;
export function audioFormat(extension: string): { extension: string; mimeType: string } | null;
export function safeAudioFileName(title: string, extension?: string): string;
export function decodeBase64Bytes(base64: string, chunkChars?: number): Uint8Array<ArrayBuffer>;
