import re
import unicodedata
from typing import Optional

from trade_taxonomy import normalize_text

_DIACRITIC_MAP = str.maketrans({
    "ā": "a", "á": "a", "à": "a", "â": "a", "ä": "a", "ã": "a",
    "ē": "e", "é": "e", "è": "e", "ê": "e", "ë": "e",
    "ī": "i", "í": "i", "ì": "i", "î": "i", "ï": "i",
    "ō": "o", "ó": "o", "ò": "o", "ô": "o", "ö": "o", "õ": "o",
    "ū": "u", "ú": "u", "ù": "u", "û": "u", "ü": "u",
    "č": "c", "ć": "c", "ṭ": "t", "ḍ": "d", "ṇ": "n", "ṅ": "n", "ñ": "n",
    "ś": "s", "ṣ": "s", "š": "s", "ṛ": "r", "ṝ": "r",
})

_DEVANAGARI_SYLLABLE_MAP = [
    ("राज्मिस्ट्री", "rajmistri"),
    ("राजमिस्त्री", "rajmistri"),
    ("काठमिस्त्री", "kathmistri"),
    ("पार्टीशन", "partition"),
    ("पार्टिशन", "partition"),
    ("फर्नीचर", "furniture"),
    ("कंप्यूटर", "computer"),
    ("लैपटॉप", "laptop"),
    ("इलेक्ट्रिशियन", "electrician"),
    ("प्लंबर", "plumber"),
    ("पल्टून", "paltan"),
    ("रेलाका", "elaka"),
    ("इलाका", "elaka"),
    ("भालो", "bhalo"),
    ("लाग भे", "lagbe"),
    ("लागबे", "lagbe"),
    ("काच", "kaj"),
    ("करते हो बे", "korte hobe"),
    ("जोगजो खुरून्", "jogajog korun"),
    ("नष्ट", "nosto"),
    ("खराब", "kharap"),
    ("पानी", "pani"),
    ("पाइप", "pipe"),
    ("लीक", "leak"),
    ("सफाई", "cleaning"),
    ("क्ष", "ksh"),
    ("त्र", "tr"),
    ("ज्ञ", "gy"),
]

_DEVANAGARI_CHAR_MAP = str.maketrans({
    "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
    "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au",
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
    "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "w", "श": "sh",
    "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
    "ा": "a", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo",
    "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au",
    "्": "", "ं": "n", "ः": "h", "ँ": "n", "़": "",
    "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
    "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
})

_BANGLA_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def strip_diacritics(text: str) -> str:
    folded = text.translate(_DIACRITIC_MAP)
    decomposed = unicodedata.normalize("NFKD", folded)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def transliterate_devanagari(text: str) -> str:
    if not re.search(r"[\u0900-\u097F]", text):
        return text
    out = text
    for src, dst in _DEVANAGARI_SYLLABLE_MAP:
        out = out.replace(src, f" {dst} ")
    out = out.translate(_DEVANAGARI_CHAR_MAP)
    return re.sub(r"\s+", " ", out).strip()


def normalize_banglish(raw_text: str) -> str:
    """Normalize Devanagari transliteration, diacritics, and colloquial Banglish spellings."""
    cleaned = transliterate_devanagari(raw_text)
    cleaned = strip_diacritics(cleaned.lower())
    return normalize_text(cleaned)


def extract_text_wage(raw_text: str) -> Optional[float]:
    """Extract a plausible daily wage amount mentioned in raw_text (EN / Banglish / Bangla / '2k' shorthand)."""
    text = transliterate_devanagari(raw_text).translate(_BANGLA_DIGITS)

    # Shorthand like '2k', '1.5k', '2.5 k'
    for m in re.finditer(r"(?<!\w)(\d{1,3}(?:\.\d{1,2})?)\s*k\b", text, flags=re.IGNORECASE):
        val = float(m.group(1)) * 1000.0
        if 100.0 <= val <= 10_000_000.0:
            return val

    patterns = [
        r"(?:৳|bdt|tk|taka|টাকা)\s*[:\-]?\s*(\d{2,7}(?:\.\d+)?)",
        r"(\d{2,7}(?:\.\d+)?)\s*(?:৳|bdt|tk|taka|টাকা|/-)(?:\s*(?:per\s*day|daily|a\s*day|sara\s*din|din|e|er))?",
        r"(?:wage|salary|rate|pay|বেতন|মজুরি|দর)\s*(?:is|of|:|=|tk|bdt|টাকা)?\s*(\d{2,7}(?:\.\d+)?)",
    ]
    for pat in patterns:
        for m in re.finditer(pat, text, flags=re.IGNORECASE):
            val = float(m.group(1))
            if 100.0 <= val <= 10_000_000.0:
                return val
    return None
