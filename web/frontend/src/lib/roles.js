/**
 * Built-in role labels for the chat composer, role management and batch/ASM forms.
 *
 * roles/*.yaml is operator-owned content: the name, description and user prompt
 * are the source of truth the model receives, so they stay in their authored
 * language on disk and in API payloads. Only an unmodified shipped role is shown
 * with a localized label, resolved by looking the stored Chinese text up in the
 * roles.builtinNames / roles.builtinDescriptions catalog sections. A role the
 * operator renamed, re-described or created is not in those sections and stays
 * verbatim, as does every user-authored field.
 */
export const DEFAULT_ROLE_NAME = '默认';

/** Localized name for a built-in role, or the stored name when it is custom. */
export function roleDisplayName(t, role) {
    const name = String(role?.name || '').trim();
    if (!name) return name;
    return t.stored('roles.builtinNames', name);
}

/** Localized description for a built-in role, or the stored text when it is custom. */
export function roleDisplayDescription(t, role) {
    const description = String(role?.description || '').trim();
    if (!description) return description;
    return t.stored('roles.builtinDescriptions', description);
}

/** True when the role is the shipped default role (the backend sentinel). */
export function isDefaultRole(role) {
    return String(role?.name || '').trim() === DEFAULT_ROLE_NAME;
}
