export interface Persona { name: string; description: string; systemPrompt: string }
export type PersonaResult = { ok: true; persona: Persona } | { ok: false; error: string };
export const PERSONA_MAX_FILE_BYTES: number;
export const PERSONA_MAX_NAME_CHARS: number;
export const PERSONA_MAX_DESCRIPTION_CHARS: number;
export const PERSONA_MAX_PROMPT_CHARS: number;
export function validatePersona(value: unknown): PersonaResult;
export function parsePersonaJson(text: string): PersonaResult;
export function personaToJson(persona: Persona): string;
export function composeSystemInstruction(baseInstruction: string, persona: Persona | null): string;
