/**
 * 国际化：复用仓库既有 web/static/i18n/*.json 词条，保持与后端/文档一致的键名。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { activateLocale, createTranslator } from './messages.js';

export const LANGUAGES = [
    { id: 'zh-CN', label: '简体中文' },
    { id: 'zh-HK', label: '繁體中文（香港）' },
    { id: 'en-US', label: 'English' },
    { id: 'ru-RU', label: 'Русский' },
    { id: 'ar-SA', label: 'العربية' }
];

const STORAGE_KEY = 'csai_lang';
// Hong Kong Traditional Chinese is the default interface language.
const DEFAULT_LANG = 'zh-HK';
// Simplified Chinese stays the reference catalog: every other pack falls back to
// it, and stored-message indexes are built from it.
const FALLBACK_LANG = 'zh-CN';
const RESOURCE_PREFIX = '/static/i18n';
const cache = new Map();

export function detectLanguage() {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && LANGUAGES.some(item => item.id === stored)) return stored;
    } catch (error) { /* storage unavailable */ }
    const nav = String(navigator.language || '').toLowerCase();
    // Traditional Chinese readers get the Hong Kong pack; every other locale
    // keeps the previous default.
    if (nav.startsWith('zh-hk') || nav.startsWith('zh-mo') || nav.startsWith('zh-tw') || nav.startsWith('zh-hant')) return 'zh-HK';
    if (nav.startsWith('zh')) return 'zh-CN';
    if (nav.startsWith('ru')) return 'ru-RU';
    if (nav.startsWith('ar')) return 'ar-SA';
    if (nav.startsWith('en')) return 'en-US';
    return DEFAULT_LANG;
}

function loadResource(lang) {
    if (!cache.has(lang)) {
        cache.set(lang, fetch(`${RESOURCE_PREFIX}/${lang}.json`, { cache: 'no-cache' })
            .then(response => {
                if (!response.ok) throw new Error(String(response.status));
                return response.json();
            })
            .catch(() => {
                cache.delete(lang);
                return {};
            }));
    }
    return cache.get(lang);
}

const I18nContext = createContext({ lang: DEFAULT_LANG, t: createTranslator(), ready: false, setLanguage: () => {} });

export function I18nProvider({ children }) {
    const [requested, setRequested] = useState(detectLanguage);
    const [locale, setLocale] = useState(null);

    useEffect(() => {
        let cancelled = false;
        // Keep the previous tree mounted while loading. Language, direction,
        // imperative messages and React translations switch as a unit.
        Promise.all([loadResource(requested), loadResource('en-US'), loadResource(FALLBACK_LANG)])
            .then(([current, english, chinese]) => {
                if (cancelled) return;
                const next = { lang: requested, t: createTranslator(current, english, chinese) };
                activateLocale(next);
                document.documentElement.lang = requested;
                document.documentElement.dir = requested === 'ar-SA' ? 'rtl' : 'ltr';
                try { localStorage.setItem(STORAGE_KEY, requested); } catch (error) { /* ignore */ }
                setLocale(next);
            });
        return () => { cancelled = true; };
    }, [requested]);

    const previous = useRef(null);
    useEffect(() => {
        if (!locale) return;
        if (previous.current && previous.current !== locale.lang) {
            window.dispatchEvent(new CustomEvent('csai:languagechange', { detail: { lang: locale.lang } }));
        }
        previous.current = locale.lang;
    }, [locale]);

    const setLanguage = useCallback(next => {
        if (LANGUAGES.some(item => item.id === next)) setRequested(next);
    }, []);

    const value = useMemo(() => ({ ...locale, ready: locale?.lang === requested, setLanguage }),
        [locale, requested, setLanguage]);
    if (!locale) return null;
    return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
    return useContext(I18nContext);
}

export function useT() {
    return useContext(I18nContext).t;
}
