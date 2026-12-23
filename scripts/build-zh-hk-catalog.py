#!/usr/bin/env python3
"""Generate web/static/i18n/zh-HK.json from the Simplified Chinese catalog.

The Hong Kong Traditional Chinese pack is derived mechanically with OpenCC
(s2hk) so every key stays in sync with zh-CN, then corrected for Hong Kong
technical vocabulary. OpenCC handles character conversion but keeps mainland
word choices, so the term table below maps those to Hong Kong usage. Run from
the repository root:

    python scripts/build-zh-hk-catalog.py

Only string leaves are converted. Keys, placeholders, numbers and markup are
preserved so the shared translation contract in web/frontend/CONTRACT.md holds.
"""

import json
import re
import sys
from pathlib import Path

import opencc

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "web" / "static" / "i18n" / "zh-CN.json"
TARGET = ROOT / "web" / "static" / "i18n" / "zh-HK.json"

# OpenCC s2hk keeps some mainland character forms that Hong Kong writing does
# not use. These are character-level corrections, applied after conversion.
CHARACTER_FORMS = {
    "户": "戶",
    "説": "說",
    "閲": "閱",
    "脱": "脫",
    "衞": "衛",
    "爲": "為",
    "覈": "核",
    "啓": "啟",
    "綫": "線",
    "衆": "眾",
    "麪": "麵",
    # OpenCC reads 发现 after a full stop as 髮; the verb is always 發現.
    "髮現": "發現",
}

# Hong Kong technical vocabulary, keyed by the Traditional form OpenCC emits.
# Applied longest-first so compound terms win over their parts.
VOCABULARY = {
    # Systems and infrastructure
    "服務器": "伺服器",
    "數據庫": "資料庫",
    "數據": "資料",
    "高速緩存": "快取記憶體",
    "緩存": "快取",
    "內存": "記憶體",
    "硬盤": "硬碟",
    "磁盤": "磁碟",
    "固件": "韌體",
    "集羣": "叢集",
    "帶寬": "頻寬",
    "網關": "閘道",
    "端口": "連接埠",
    "域名": "網域",
    "鏡像": "映像",
    "負載均衡": "負載平衡",
    "隊列": "佇列",
    "堆棧": "堆疊",
    "進程": "行程",
    "線程": "執行緒",
    "字節": "位元組",
    "字符": "字元",
    "字符串": "字串",
    # Security
    "令牌": "權杖",
    "密鑰": "金鑰",
    "證書": "憑證",
    "簽名": "簽章",
    "哈希": "雜湊",
    "校驗": "驗證",
    "審計": "稽核",
    "告警": "警示",
    "閾值": "臨界值",
    # Application UI
    "默認": "預設",
    "缺省": "預設",
    "鼠標": "滑鼠",
    "光標": "游標",
    "打印機": "印表機",
    "打印": "列印",
    "登錄": "登入",
    "註銷": "登出",
    "下拉菜單": "下拉選單",
    "菜單": "選單",
    "鏈接": "連結",
    "文件夾": "資料夾",
    "驅動程序": "驅動程式",
    "程序": "程式",
    "源碼": "原始碼",
    "代碼": "程式碼",
    "創建": "建立",
    "加載": "載入",
    "刷新": "重新整理",
    "重啓": "重新啟動",
    "剪切板": "剪貼簿",
    "粘貼": "貼上",
    "彈窗": "彈出視窗",
    "複選框": "核取方塊",
    "單選框": "選項按鈕",
    "圖標": "圖示",
    "導航": "導覽",
    "儀表盤": "儀表板",
    "會話": "工作階段",
    "模板": "範本",
    "字段": "欄位",
    "賬號": "帳號",
    "賬單": "帳單",
    "智能體": "智能代理",
    "插件": "外掛",
    "備份": "備份",
    "恢復": "還原",
    "幫助": "說明",
    "文檔": "文件",
    "聯繫": "聯絡",
    "反饋": "回饋",
    "在線": "線上",
    "保存": "儲存",
    "搜索": "搜尋",
    "篩選": "篩選",
    "全屏": "全螢幕",
    "截屏": "截圖",
    "信息": "資訊",
    "文件": "檔案",
    "配置": "設定",
    "設置": "設定",
    # Hong Kong Microsoft style uses 用戶名稱, not the mainland 用戶名.
    "用戶名": "用戶名稱",
    # OpenCC converts a standalone 里 to 裏 but leaves it in some compounds that
    # are positional in mainland writing; Hong Kong writes the locative 裏.
    "文本里": "文本裏",
    # Mainland word choices whose characters are already Traditional, so OpenCC
    # leaves them alone. These are the remaining high-volume divergences.
    "調用": "呼叫",
    "調試": "除錯",
    "接口": "介面",
    "歸檔": "封存",
    "不支持": "不支援",
    "配置文件": "設定檔",
    # 簡體直轉的痕跡：這些詞在大陸常用，香港寫法不同。
    "分診": "分流",
    "枚舉": "列舉",
    "回滾": "回退",
    "測繪": "測繪",
    "幹擾": "干擾",
    "外泄": "外洩",
}

# Mainland vocabulary that must never survive into the Hong Kong pack. Checked
# after conversion so a missed mapping fails the build instead of shipping a
# mixed catalog.
FORBIDDEN_TERMS = [
    "服務器", "數據庫", "數據", "緩存", "內存", "硬盤", "磁盤", "固件", "集羣",
    "帶寬", "網關", "端口", "鏡像", "隊列", "堆棧", "進程", "線程", "字節",
    "字符串", "令牌", "密鑰", "證書", "簽名", "哈希", "校驗", "審計", "告警",
    "閾值", "默認", "缺省", "鼠標", "光標", "打印", "登錄", "註銷", "菜單",
    "鏈接", "文件夾", "程序", "源碼", "代碼", "創建", "加載", "刷新", "重啓",
    "粘貼", "彈窗", "複選框", "單選框", "圖標", "導航", "儀表盤", "會話",
    "模板", "字段", "賬號", "智能體", "插件", "恢復", "幫助", "文檔", "聯繫",
    "反饋", "在線", "保存", "搜索", "全屏", "截屏", "信息",
    # Mainland word choices whose characters are already Traditional.
    "調用", "調試", "接口", "歸檔", "不支持",
    # Simplified-derived wording that Hong Kong writes differently.
    "分診", "枚舉", "回滾", "幹擾", "外泄",
]

PLACEHOLDER = re.compile(r"\{\{\s*\w+\s*\}\}")


def ordered_vocabulary():
    """Longest source term first so compound terms are replaced before parts."""
    return sorted(VOCABULARY.items(), key=lambda item: len(item[0]), reverse=True)


def convert_text(text, converter, vocabulary):
    """Convert one catalog string, protecting placeholders from conversion."""
    tokens = []

    def protect(match):
        tokens.append(match.group(0))
        return f"\x00{len(tokens) - 1}\x00"

    protected = PLACEHOLDER.sub(protect, text)
    converted = converter.convert(protected)
    # Character forms first so vocabulary keys can be written in the final
    # Hong Kong form (e.g. 戶 rather than the 户 that s2hk leaves behind).
    for word, replacement in CHARACTER_FORMS.items():
        converted = converted.replace(word, replacement)
    for word, replacement in vocabulary:
        converted = converted.replace(word, replacement)
    return re.sub(r"\x00(\d+)\x00", lambda m: tokens[int(m.group(1))], converted)


def convert_node(node, converter, vocabulary):
    if isinstance(node, str):
        return convert_text(node, converter, vocabulary)
    if isinstance(node, dict):
        return {key: convert_node(value, converter, vocabulary) for key, value in node.items()}
    if isinstance(node, list):
        return [convert_node(item, converter, vocabulary) for item in node]
    return node


def leaves(node, prefix=""):
    for key, value in node.items():
        if isinstance(value, str):
            yield prefix + key, value
        elif isinstance(value, dict):
            yield from leaves(value, prefix + key + ".")
        elif isinstance(value, list):
            for index, item in enumerate(value):
                if isinstance(item, str):
                    yield f"{prefix}{key}.{index}", item


def main():
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    converter = opencc.OpenCC("s2hk")
    vocabulary = ordered_vocabulary()
    target = convert_node(source, converter, vocabulary)

    # The language picker shows each pack in its own script.
    target.setdefault("lang", {})["zhHK"] = "繁體中文（香港）"

    source_leaves = dict(leaves(source))
    target_leaves = dict(leaves(target))
    problems = []

    # lang.zhHK is the one key the Hong Kong pack adds on purpose.
    expected = set(source_leaves) | {"lang.zhHK"}
    missing = sorted(expected - set(target_leaves))
    extra = sorted(set(target_leaves) - expected)
    if missing:
        problems.append(f"missing keys: {missing[:5]}")
    if extra:
        problems.append(f"unexpected keys: {extra[:5]}")

    for key, text in source_leaves.items():
        converted = target_leaves.get(key, "")
        if sorted(PLACEHOLDER.findall(text)) != sorted(PLACEHOLDER.findall(converted)):
            problems.append(f"placeholder mismatch at {key}: {text!r} -> {converted!r}")

    # A pack that still carries mainland vocabulary is a mixed catalog, not a
    # Hong Kong one. Report the term and the key so the mapping can be fixed.
    leftovers = {}
    for key, text in target_leaves.items():
        hits = [term for term in FORBIDDEN_TERMS if term in text]
        if hits:
            leftovers[key] = hits
    if leftovers:
        sample = list(leftovers.items())[:10]
        problems.append(f"{len(leftovers)} strings keep mainland vocabulary, e.g. {sample}")

    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1

    TARGET.write_text(json.dumps(target, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {TARGET.relative_to(ROOT)} ({len(target_leaves)} strings)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
