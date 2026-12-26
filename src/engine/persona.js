// Persona prompt import for the optional Gemini study assistant.
// A persona is a user-supplied JSON file { name, description, system_prompt }
// whose system_prompt is sent as (part of) the Gemini system instruction.
// It is a prompt running on the configured model — never the real person or
// assistant it may be named after — and the UI labels it that way.
// Pure validation here; storage (localStorage) lives in the UI layer.

export const PERSONA_MAX_FILE_BYTES = 64 * 1024;
export const PERSONA_MAX_NAME_CHARS = 80;
export const PERSONA_MAX_DESCRIPTION_CHARS = 500;
export const PERSONA_MAX_PROMPT_CHARS = 20000;

const fail = (error) => ({ ok: false, error });

/**
 * Validate an already-parsed persona value.
 * Returns { ok: true, persona: { name, description, systemPrompt } } with
 * trimmed strings, or { ok: false, error } with a user-facing message.
 * Unknown extra fields (e.g. a "version") are ignored, not rejected.
 */
export function validatePersona(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return fail("Persona file must contain a JSON object with name, description, and system_prompt.");
  }
  const { name, description, system_prompt: systemPrompt } = value;
  if (typeof name !== "string" || !name.trim()) {
    return fail("Persona \"name\" must be a non-empty string.");
  }
  if (name.trim().length > PERSONA_MAX_NAME_CHARS) {
    return fail(`Persona "name" must be ${PERSONA_MAX_NAME_CHARS} characters or fewer.`);
  }
  if (description !== undefined && typeof description !== "string") {
    return fail("Persona \"description\" must be a string when present.");
  }
  if (typeof description === "string" && description.trim().length > PERSONA_MAX_DESCRIPTION_CHARS) {
    return fail(`Persona "description" must be ${PERSONA_MAX_DESCRIPTION_CHARS} characters or fewer.`);
  }
  if (typeof systemPrompt !== "string" || !systemPrompt.trim()) {
    return fail("Persona \"system_prompt\" must be a non-empty string.");
  }
  if (systemPrompt.trim().length > PERSONA_MAX_PROMPT_CHARS) {
    return fail(`Persona "system_prompt" must be ${PERSONA_MAX_PROMPT_CHARS.toLocaleString("en-US")} characters or fewer.`);
  }
  return {
    ok: true,
    persona: {
      name: name.trim(),
      description: typeof description === "string" ? description.trim() : "",
      systemPrompt: systemPrompt.trim(),
    },
  };
}

/** Parse and validate persona JSON text, enforcing the file-size cap. */
export function parsePersonaJson(text) {
  if (typeof text !== "string" || !text.trim()) {
    return fail("Persona file is empty.");
  }
  // Byte length, not character count: multibyte text must not slip the cap.
  if (new TextEncoder().encode(text).length > PERSONA_MAX_FILE_BYTES) {
    return fail(`Persona file must be ${Math.round(PERSONA_MAX_FILE_BYTES / 1024)} KB or smaller.`);
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return fail("Persona file is not valid JSON.");
  }
  return validatePersona(value);
}

/** Serialize a validated persona back to the on-disk/import JSON shape. */
export function personaToJson(persona) {
  return JSON.stringify({
    name: persona.name,
    description: persona.description,
    system_prompt: persona.systemPrompt,
  });
}

/**
 * Compose the Gemini system instruction. With a persona, its prompt leads
 * and the app's own guardrails still follow, so importing a persona cannot
 * silently drop the honest-label / study-tutor framing.
 */
export function composeSystemInstruction(baseInstruction, persona) {
  if (!persona || typeof persona.systemPrompt !== "string" || !persona.systemPrompt.trim()) {
    return baseInstruction;
  }
  return `${persona.systemPrompt.trim()}\n\n---\nStudyFlow note: the text above is a user-imported persona prompt running on the configured AI model. It is not the real person or assistant it may be named after; say so plainly if asked. ${baseInstruction}`;
}
