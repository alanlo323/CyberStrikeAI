// Shared locale facts for the browser and unit tests.
//
// Two packs are written in Han characters (Simplified zh-CN and Hong Kong
// Traditional zh-HK), so "contains Han text" only proves an untranslated string
// for the non-Chinese packs. Tests use this instead of comparing to 'zh-CN'.

export const LOCALES = ['zh-CN', 'zh-HK', 'en-US', 'ru-RU', 'ar-SA'];

const HAN_LOCALES = new Set(['zh-CN', 'zh-HK']);

/** True when the locale is written in Han characters, so Han text is expected. */
export function usesHanScript(locale) {
    return HAN_LOCALES.has(locale);
}

/** Right-to-left locales need dir="rtl" and a mirrored layout. */
export function isRightToLeft(locale) {
    return locale === 'ar-SA';
}
