import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createTranslator } from '../src/lib/messages.js';
import { agentProfileDisplayDescription, agentProfileDisplayName } from '../src/lib/agent-profile-labels.js';

const languages = ['zh-CN', 'zh-HK', 'en-US', 'ru-RU', 'ar-SA'];
const catalogs = Object.fromEntries(languages.map(lang => [
    lang, JSON.parse(readFileSync(new URL(`../../static/i18n/${lang}.json`, import.meta.url), 'utf8'))
]));

// agents/*.md front matter is the shipped content. Only the two scalar fields the
// label lookup needs are read here; they are always single-line.
function shippedProfiles() {
    const dir = new URL('../../../agents/', import.meta.url);
    return readdirSync(dir)
        .filter(file => /\.md$/.test(file))
        .map(file => {
            const text = readFileSync(new URL(file, dir), 'utf8');
            const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
            if (!front) return null;
            const field = name => {
                const match = front[1].match(new RegExp(`^${name}:\\s*(.*)$`, 'm'));
                return match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
            };
            return { file, id: field('id'), name: field('name'), description: field('description') };
        })
        .filter(profile => profile && profile.id && profile.name);
}

const profiles = shippedProfiles();

test('the reference catalog stores exactly the shipped agent profile text', () => {
    const { builtinNames, builtinDescriptions } = catalogs['zh-CN'].agentProfiles;
    // Every shipped profile must be described, otherwise it falls back to the
    // raw front matter under a non-Chinese locale.
    assert.equal(Object.keys(builtinNames).length, profiles.length);
    const byName = new Map(profiles.map(profile => [profile.name, profile.description]));
    for (const [key, name] of Object.entries(builtinNames)) {
        assert.equal(byName.has(name), true, `${key} -> ${name} is not a shipped profile name`);
        assert.equal(byName.get(name), builtinDescriptions[key], `${key} description`);
    }
});

test('every catalog describes the same profile keys', () => {
    const reference = Object.keys(catalogs['zh-CN'].agentProfiles.builtinNames).sort();
    for (const lang of languages) {
        assert.deepEqual(Object.keys(catalogs[lang].agentProfiles.builtinNames).sort(), reference, `${lang} names`);
        assert.deepEqual(
            Object.keys(catalogs[lang].agentProfiles.builtinDescriptions).sort(),
            reference,
            `${lang} descriptions`
        );
    }
});

test('built-in agent profiles show the interface language and custom ones stay verbatim', () => {
    const zh = catalogs['zh-CN'];
    const custom = { name: '我的渗透小组', description: '只用于内部演练' };
    for (const lang of languages) {
        const t = createTranslator(catalogs[lang], catalogs['en-US'], zh);
        assert.equal(agentProfileDisplayName(t, custom), custom.name, lang);
        assert.equal(agentProfileDisplayDescription(t, custom), custom.description, lang);
        for (const [key, name] of Object.entries(zh.agentProfiles.builtinNames)) {
            const stored = { name, description: zh.agentProfiles.builtinDescriptions[key] };
            assert.equal(agentProfileDisplayName(t, stored), catalogs[lang].agentProfiles.builtinNames[key], `${lang} ${key}`);
            assert.equal(
                agentProfileDisplayDescription(t, stored),
                catalogs[lang].agentProfiles.builtinDescriptions[key],
                `${lang} ${key} description`
            );
        }
    }
});

test('an edited built-in agent profile keeps the operator wording', () => {
    const zh = catalogs['zh-CN'];
    const edited = {
        name: zh.agentProfiles.builtinNames.recon,
        description: '只做被动侦察，不触碰目标'
    };
    for (const lang of languages) {
        const t = createTranslator(catalogs[lang], catalogs['en-US'], zh);
        // The name is still the shipped one, so it localizes; the description was
        // edited, so the catalog must not replace it.
        assert.equal(agentProfileDisplayName(t, edited), catalogs[lang].agentProfiles.builtinNames.recon, lang);
        assert.equal(agentProfileDisplayDescription(t, edited), edited.description, lang);
    }
});

test('a profile without a name or description is passed through unchanged', () => {
    const t = createTranslator(catalogs['zh-HK'], catalogs['en-US'], catalogs['zh-CN']);
    assert.equal(agentProfileDisplayName(t, { name: '' }), '');
    assert.equal(agentProfileDisplayName(t, null), '');
    assert.equal(agentProfileDisplayDescription(t, { description: '  ' }), '');
    assert.equal(agentProfileDisplayDescription(t, undefined), '');
});
