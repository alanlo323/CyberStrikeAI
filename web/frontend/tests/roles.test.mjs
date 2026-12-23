import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createTranslator } from '../src/lib/messages.js';
import { DEFAULT_ROLE_NAME, isDefaultRole, roleDisplayDescription, roleDisplayName } from '../src/lib/roles.js';

const languages = ['zh-CN', 'zh-HK', 'en-US', 'ru-RU', 'ar-SA'];
const catalogs = Object.fromEntries(languages.map(lang => [
    lang, JSON.parse(readFileSync(new URL(`../../static/i18n/${lang}.json`, import.meta.url), 'utf8'))
]));

// Minimal reader for the flat shipped role files: name/description are the only
// fields these tests need, and they are always single-line scalars.
function shippedRoles() {
    const dir = new URL('../../../roles/', import.meta.url);
    return readdirSync(dir)
        .filter(file => /\.ya?ml$/.test(file))
        .map(file => {
            const text = readFileSync(new URL(file, dir), 'utf8');
            const field = name => {
                const match = text.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'));
                return match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
            };
            return { name: field('name'), description: field('description') };
        });
}

const roles = shippedRoles();

test('the shipped roles directory still holds the built-in roles the catalog describes', () => {
    const names = new Set(roles.map(role => role.name));
    assert.ok(names.has(DEFAULT_ROLE_NAME));
    // Every catalog name must still be an unchanged shipped role, otherwise the
    // reverse lookup would start translating a role the operator edited.
    for (const [key, name] of Object.entries(catalogs['zh-CN'].roles.builtinNames)) {
        assert.ok(names.has(name), `${key} -> ${name}`);
    }
});

test('the reference catalog stores exactly the shipped role text', () => {
    const { builtinNames, builtinDescriptions } = catalogs['zh-CN'].roles;
    const byName = new Map(roles.map(role => [role.name, role.description]));
    for (const [key, name] of Object.entries(builtinNames)) {
        assert.equal(byName.get(name) !== undefined, true, key);
        const description = builtinDescriptions[key];
        assert.equal(byName.get(name), description, `${key} description`);
    }
    assert.equal(byName.get(DEFAULT_ROLE_NAME), builtinDescriptions.default);
});

test('built-in roles show the interface language and custom roles stay verbatim', () => {
    const zh = catalogs['zh-CN'];
    const custom = { name: '我的红队角色', description: '只用于内部演练' };
    for (const lang of languages) {
        const t = createTranslator(catalogs[lang], catalogs['en-US'], zh);
        assert.equal(roleDisplayName(t, custom), custom.name, lang);
        assert.equal(roleDisplayDescription(t, custom), custom.description, lang);
        for (const [key, name] of Object.entries(zh.roles.builtinNames)) {
            const stored = { name, description: zh.roles.builtinDescriptions[key] };
            assert.equal(roleDisplayName(t, stored), catalogs[lang].roles.builtinNames[key], `${lang} ${key}`);
            assert.equal(
                roleDisplayDescription(t, stored),
                catalogs[lang].roles.builtinDescriptions[key],
                `${lang} ${key} description`
            );
        }
    }
});

test('an edited built-in role keeps the operator wording in every language', () => {
    const zh = catalogs['zh-CN'];
    const edited = {
        name: zh.roles.builtinNames.binaryAnalysis,
        description: '只做静态分析，不改二进制'
    };
    for (const lang of languages) {
        const t = createTranslator(catalogs[lang], catalogs['en-US'], zh);
        // The name is still the shipped one, so it localizes; the description was
        // edited, so it must not be replaced by the catalog text.
        assert.equal(roleDisplayName(t, edited), catalogs[lang].roles.builtinNames.binaryAnalysis, lang);
        assert.equal(roleDisplayDescription(t, edited), edited.description, lang);
    }
});

test('the default role is recognized by its stored name, not by a translated label', () => {
    assert.equal(isDefaultRole({ name: DEFAULT_ROLE_NAME }), true);
    assert.equal(isDefaultRole({ name: ` ${DEFAULT_ROLE_NAME} ` }), true);
    assert.equal(isDefaultRole({ name: catalogs['zh-HK'].chat.defaultRole }), false);
    assert.equal(isDefaultRole({ name: '' }), false);
    assert.equal(isDefaultRole(null), false);
});
