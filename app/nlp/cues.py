import re
from typing import Any, Dict, List, Optional

NEG_AFTER_RE = re.compile(
    r"^\s*(?:lagbe\s+na|dorkar\s+nai|dorkar\s+nei|chai\s+na|hobe\s+na|na|nai|nei|"
    r"নয়|না|নাই|নেই|লাগবে\s+না|দরকার\s+নাই|দরকার\s+নেই)(?=\s|[.,!?;:]|$)",
    re.IGNORECASE,
)
NEG_BEFORE_RE = re.compile(
    r"(?:^|\s)(?:no|not|without|don't\s+need|do\s+not\s+need|bina|ছাড়া)\s+(?:[\w\u0980-\u09FF]{1,12}\s+)?$",
    re.IGNORECASE,
)
NEGATED_CLAUSE_RE = re.compile(
    r"\b(?:[\w\u0980-\u09FF]+)\s+(?:lagbe\s+na|dorkar\s+nai|dorkar\s+nei|chai\s+na|hobe\s+na)\b|"
    r"(?:[\u0980-\u09FF]+)\s+(?:লাগবে\s+না|দরকার\s+নাই|দরকার\s+নেই|চাই\s+না|হবে\s+না)",
    re.IGNORECASE,
)

TRADE_CUE_RULES: List[Dict[str, Any]] = [
    {
        "trade": "cleaning_sanitation",
        "source": "cleaning_sanitation_cue",
        "min_mass": 0.88,
        "cues": [
            "clean", "cleaning", "cleaner", "sanitation", "deep clean",
            "porishkar", "wash", "ক্লিন", "ক্লিনিং", "পরিষ্কার", "ধোয়া", "ধোলাই",
        ],
        "block_if_any": [
            "plumber", "plumbing", "pipe", "leak", "commode", "basin", "tap",
            "প্লাম্বার", "পাইপ", "লিক", "কমোড", "বেসিন",
        ],
    },
    {
        "trade": "moving_shifting",
        "source": "moving_shifting_cue",
        "min_mass": 0.88,
        "cues": [
            "basa bodol", "basha bodol", "basabodol", "house shift", "home shift",
            "shift", "shifting", "relocate", "relocation", "moving", "packing",
            "বাসা বদল", "শিফট", "ট্রাক", "ভ্যান",
        ],
    },
    {
        "trade": "plumbing",
        "source": "plumbing_cue",
        "min_mass": 0.84,
        "cues": [
            "pani", "panir", "pipe", "leak", "plumber", "plumbing",
            "tank", "basin", "commode", "tap",
            "পানি", "পাইপ", "লিক", "প্লাম্বার", "টাংকি", "বেসিন", "কমোড",
        ],
    },
    {
        "trade": "carpentry",
        "source": "carpentry_cue",
        "min_mass": 0.86,
        "cues": [
            "kathmistri", "carpenter", "carpentry", "partition", "furniture",
            "কাঠমিস্ত্রি", "ফার্নিচার মিস্ত্রি", "পার্টিশন", "কব্জা",
        ],
        "block_if_any": [
            "basa bodol", "basha bodol", "shift", "shifting", "relocate", "moving", "বাসা বদল", "শিফট",
        ],
    },
    {
        "trade": "appliance_repair",
        "source": "device_repair_cue",
        "min_mass": 0.86,
        "cues": [
            "pc", "computer", "laptop", "desktop", "printer", "monitor", "ups",
            "tv", "television", "fridge", "ac", "fan", "motor", "washing machine", "geyser",
            "টিভি", "টেলিভিশন", "ফ্রিজ", "এসি", "ফ্যান", "মোটর",
            "কম্পিউটার", "ল্যাপটপ", "প্রিন্টার", "মনিটর",
        ],
        "require_any": [
            "nosto", "nasto", "kharap", "problem", "somossa", "shomosha",
            "repair", "sarabo", "thik", "tik", "dekhay na", "chole na", "cholche na",
            "on hocche na", "spinning", "cooling",
            "নষ্ট", "খারাপ", "সমস্যা", "ঠিক", "চলছে না", "দেখায় না", "দেখায় না",
        ],
    },
    {
        "trade": "painting",
        "source": "painting_cue",
        "min_mass": 0.84,
        "cues": [
            "rong", "paint", "painting", "painter", "distemper", "putty", "primer",
            "deyal rong", "রং", "পেইন্ট", "পুটি",
        ],
    },
]

FALLBACK_KEYWORDS: Dict[str, List[str]] = {
    "plumbing": ["plumber", "pipe", "leak", "pani", "panir", "প্লাম্বার", "পাইপ", "লিক", "পানি"],
    "electrical": ["electric", "electracian", "wiring", "short circuit", "switchboard", "তার", "বোর্ড", "কারেন্ট"],
    "masonry": ["mistri", "raj", "plaster", "tile", "রাজমিস্ত্রি", "টাইলস", "প্লাস্টার"],
    "carpentry": ["carpenter", "door", "wood", "furniture", "partition", "কাঠমিস্ত্রি", "দরজা", "পার্টিশন"],
    "painting": ["paint", "rong", "distemper", "putty", "রং", "পুটি"],
    "general_labor": ["kuli", "helper", "load", "কুলি", "হেল্পার"],
    "appliance_repair": ["fridge", "ac", "tv", "television", "fan", "motor", "washing machine", "geyser", "pc", "computer", "laptop", "ফ্রিজ", "এসি", "টিভি", "ফ্যান", "মোটর", "কম্পিউটার"],
    "welding_metalwork": ["welding", "welder", "grill", "shutter", "gate", "ওয়েল্ডিং", "গ্রিল"],
    "cleaning_sanitation": ["cleaning", "cleaner", "sanitation", "deep clean", "porishkar", "ক্লিনার", "পরিষ্কার"],
    "moving_shifting": ["basa bodol", "shift", "moving", "relocation", "packing", "শিফট", "বাসা বদল"],
}

CUE_GROUPS: Dict[str, List[str]] = {str(rule["trade"]): list(rule["cues"]) for rule in TRADE_CUE_RULES}


def strip_negated_clauses(text: str) -> str:
    return re.sub(r"\s+", " ", NEGATED_CLAUSE_RE.sub(" ", text)).strip() or text


def match_cue_non_negated(text: str, cue: str) -> bool:
    if cue.isascii() and re.fullmatch(r"[a-z0-9\s]+", cue):
        pattern = re.compile(rf"(?<!\w){re.escape(cue)}(?!\w)", re.IGNORECASE)
    else:
        pattern = re.compile(re.escape(cue), re.IGNORECASE)

    for m in pattern.finditer(text):
        before = text[max(0, m.start() - 24): m.start()]
        after = text[m.end(): min(len(text), m.end() + 28)]
        if NEG_BEFORE_RE.search(before):
            continue
        if NEG_AFTER_RE.search(after):
            continue
        return True
    return False


def match_any_cue(text: str, cues: List[str], check_negation: bool = True) -> bool:
    for cue in cues:
        if check_negation:
            if match_cue_non_negated(text, cue):
                return True
        else:
            if cue.isascii() and re.fullmatch(r"[a-z0-9\s]+", cue):
                if re.search(rf"(?<!\w){re.escape(cue)}(?!\w)", text, re.IGNORECASE):
                    return True
            elif cue.lower() in text.lower():
                return True
    return False


def find_matching_rule(raw_text: str, norm_text: str) -> Optional[Dict[str, Any]]:
    combined = f"{raw_text.lower()} {norm_text}"
    for rule in TRADE_CUE_RULES:
        block_cues = rule.get("block_if_any")
        if block_cues and match_any_cue(combined, block_cues, check_negation=True):
            continue
        if not match_any_cue(combined, rule["cues"], check_negation=True):
            continue
        req_cues = rule.get("require_any")
        if req_cues and not match_any_cue(combined, req_cues, check_negation=False):
            continue
        return rule
    return None


def has_meaningful_text(text: str) -> bool:
    """Return True if text contains at least one Latin, digit, or Bengali word character."""
    return bool(re.search(r"[a-zA-Z\u0980-\u09FF]", text))


def detect_matched_trades(raw_text: str, norm_text: str) -> Dict[str, List[str]]:
    """Return all trades with at least one non-negated lexical cue/keyword signal."""
    combined = f"{raw_text.lower()} {norm_text}"
    hits: Dict[str, List[str]] = {}
    for trade, kws in FALLBACK_KEYWORDS.items():
        matched = [kw for kw in kws if match_cue_non_negated(combined, kw)]
        if matched:
            hits[trade] = matched
    # Also include strong rule cues (respecting require_any / block_if_any)
    rule = find_matching_rule(raw_text, norm_text)
    if rule is not None:
        t = str(rule["trade"])
        hits.setdefault(t, []).append(f"rule:{rule['source']}")
    return hits


def find_cues(raw_text: str, normalized_text: str, extra: Optional[Dict[str, List[str]]] = None) -> List[Dict[str, Any]]:
    combined = f"{raw_text.lower()} {normalized_text}"
    groups: Dict[str, List[str]] = {t: list(v) for t, v in (extra or CUE_GROUPS).items()}
    found: List[Dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for trade, cues in groups.items():
        for cue in cues:
            if match_cue_non_negated(combined, cue) and (trade, cue) not in seen:
                seen.add((trade, cue))
                found.append({"cue": cue, "trade": trade, "word": cue.isascii() and len(cue) <= 3})
    return found[:24]
