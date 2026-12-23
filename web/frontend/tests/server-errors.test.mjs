import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { activateLocale, createTranslator } from '../src/lib/messages.js';

const languages = ['zh-CN', 'zh-HK', 'en-US', 'ru-RU', 'ar-SA'];
const catalogs = Object.fromEntries(languages.map(lang => [
    lang, JSON.parse(readFileSync(new URL(`../../static/i18n/${lang}.json`, import.meta.url), 'utf8'))
]));

// Mirror of the readError mapping in lib/http.js: an exact known backend message
// is localized, anything else is left alone.
const mapServerError = (t, message) => t.stored('common.serverErrors', message);

test('backend validation messages are shown in the interface language', () => {
    const zh = catalogs['zh-CN'];
    const raw = zh.common.serverErrors.unsupportedLanguage;
    for (const lang of languages) {
        const t = createTranslator(catalogs[lang], catalogs['en-US'], zh);
        assert.equal(mapServerError(t, raw), catalogs[lang].common.serverErrors.unsupportedLanguage, lang);
    }
    // zh-HK must be Traditional, not the reference Simplified text.
    assert.notEqual(catalogs['zh-HK'].common.serverErrors.unsupportedLanguage, raw);
    assert.match(catalogs['zh-HK'].common.serverErrors.taskChanged, /重新整理/);
});

test('a backend message carrying extra detail is never rewritten', () => {
    const zh = catalogs['zh-CN'];
    const t = createTranslator(catalogs['en-US'], catalogs['en-US'], zh);
    const raw = zh.common.serverErrors.projectArchived;
    // Handlers append the underlying error after the prefix, and upstream
    // providers return their own text. Neither is a catalog entry.
    assert.equal(mapServerError(t, raw + ': dial tcp timeout'), raw + ': dial tcp timeout');
    assert.equal(mapServerError(t, 'upstream provider returned 503'), 'upstream provider returned 503');
    assert.equal(mapServerError(t, ''), '');
});

test('every server error key resolves to a non-empty string in every pack', () => {
    const keys = Object.keys(catalogs['zh-CN'].common.serverErrors);
    assert.ok(keys.length > 0);
    for (const lang of languages) {
        for (const key of keys) {
            const value = catalogs[lang].common.serverErrors[key];
            assert.equal(typeof value, 'string', `${lang} ${key}`);
            assert.ok(value.trim(), `${lang} ${key}`);
        }
        assert.deepEqual(Object.keys(catalogs[lang].common.serverErrors).sort(), [...keys].sort(), lang);
    }
});
