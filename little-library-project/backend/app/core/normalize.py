"""Small pure helpers shared by catalogue normalization and duplicate detection."""

import html
import re
import unicodedata
from urllib.parse import urlparse

_ISBN = re.compile(r"([0-9]{9}[0-9X]|[0-9]{13})")
_PARTIAL_DATE = re.compile(r"([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")
_YEAR_FIRST = re.compile(r"\b(1[0-9]{3}|20[0-9]{2})\b")
_MONTH_NAME = {
    "jan": "01", "feb": "02", "mar": "03", "apr": "04", "may": "05", "jun": "06",
    "jul": "07", "aug": "08", "sep": "09", "oct": "10", "nov": "11", "dec": "12",
    "january": "01", "february": "02", "march": "03", "april": "04", "june": "06",
    "july": "07", "august": "08", "september": "09", "october": "10",
    "november": "11", "december": "12",
}
LANGUAGE_NAMES = {
    "en": "English", "eng": "English", "fr": "French", "fre": "French", "fra": "French",
    "de": "German", "ger": "German", "deu": "German", "es": "Spanish", "spa": "Spanish",
    "it": "Italian", "ita": "Italian", "pt": "Portuguese", "por": "Portuguese",
    "nl": "Dutch", "dut": "Dutch", "nld": "Dutch", "ru": "Russian", "rus": "Russian",
    "ja": "Japanese", "jpn": "Japanese", "zh": "Chinese", "chi": "Chinese", "zho": "Chinese",
    "sv": "Swedish", "swe": "Swedish", "no": "Norwegian", "nor": "Norwegian",
    "da": "Danish", "dan": "Danish", "fi": "Finnish", "fin": "Finnish",
    "pl": "Polish", "pol": "Polish", "cs": "Czech", "ces": "Czech",
    "el": "Greek", "gre": "Greek", "ell": "Greek", "la": "Latin", "lat": "Latin",
    "ar": "Arabic", "ara": "Arabic", "he": "Hebrew", "heb": "Hebrew",
    "tr": "Turkish", "tur": "Turkish", "ko": "Korean", "kor": "Korean",
}
_TAGS = re.compile(r"<[^>]+>")
_BLOCK_TAGS = re.compile(r"</?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|section)\b[^>]*>", re.IGNORECASE)


def identity_key(value: str) -> str:
    """Fold title/author text so minor punctuation and articles do not hide duplicates."""
    ascii_text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii").casefold()
    ascii_text = re.sub(r"\b(the|a|an)\b", " ", ascii_text)
    return re.sub(r"[^a-z0-9]+", " ", ascii_text).strip()


def clean_text(value: object, max_length: int) -> str | None:
    """Trim text and cap its length without padding missing values."""
    if not isinstance(value, str):
        return None
    text = " ".join(html.unescape(_TAGS.sub("", _BLOCK_TAGS.sub(" ", value))).split())
    if not text:
        return None
    if len(text) <= max_length:
        return text
    cut = text[: max_length - 1].rstrip()
    return (cut or text[: max_length - 1]) + "\u2026" if len(cut) > max_length // 2 else text[:max_length]


def normalize_isbn(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    compact = re.sub(r"[\s-]+", "", value).upper()
    return compact if _ISBN.fullmatch(compact) else None


def normalize_publication_date(value: object) -> str | None:
    """Turn partial dates ('July 1890', '1890-07-01', '1890') into YYYY[-MM[-DD]]."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    direct = _PARTIAL_DATE.search(text)
    if direct:
        year, month, day = direct.groups()
        month_ok = month is None or 1 <= int(month) <= 12
        day_ok = day is None or (month is not None and 1 <= int(day) <= 31)
        if month_ok and day_ok and month is not None:
            if day is None:
                return f"{year}-{month}"
            return f"{year}-{month}-{day}"
    year_match = _YEAR_FIRST.search(text)
    if not year_match:
        return None
    year = year_match.group(1)
    lower = text.casefold()
    for name, month in _MONTH_NAME.items():
        if re.search(rf"\b{name}\b", lower):
            return f"{year}-{month}"
    return year


def normalize_language(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    code = value.strip().casefold()
    if not code:
        return None
    return LANGUAGE_NAMES.get(code, value.strip())


def normalize_cover_url(value: object) -> str | None:
    """Keep only http(s) cover addresses; upgrade Google's plain http thumbnails."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    if text.startswith("http://"):
        text = "https://" + text[len("http://") :]
    parsed = urlparse(text)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return text[:2048]
