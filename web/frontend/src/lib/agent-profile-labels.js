/**
 * Built-in agent profile labels (orchestrator and specialist agents).
 *
 * agents/*.md is operator-owned content: the front matter name, description and
 * the whole body are what the model receives, so they stay in their authored
 * language on disk and in API payloads. Only an unmodified shipped profile is
 * shown with a localized label, resolved by looking the stored name and
 * description up in agentProfiles.builtinNames / builtinDescriptions.
 *
 * A profile the operator renamed, re-described or added is not in those
 * sections and stays verbatim, as does every user-authored field.
 */

/** Localized name for a built-in agent profile, or the stored name when custom. */
export function agentProfileDisplayName(t, profile) {
    const name = String(profile?.name || '').trim();
    if (!name) return name;
    return t.stored('agentProfiles.builtinNames', name);
}

/** Localized description for a built-in agent profile, or the stored text when custom. */
export function agentProfileDisplayDescription(t, profile) {
    const description = String(profile?.description || '').trim();
    if (!description) return description;
    return t.stored('agentProfiles.builtinDescriptions', description);
}
