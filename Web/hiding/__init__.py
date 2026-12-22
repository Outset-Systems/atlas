import re
from functools import lru_cache

REMEMBER = 60000


def _remembered(said, text, ask):
    key = text if isinstance(text, str) else str(text or "")
    known = said.get(key)
    if known is None:
        if len(said) >= REMEMBER:
            said.clear()
        known = said[key] = bool(ask(key))
    return known


class HiddenWords:

    def __init__(self, words):
        edge = r"[^\W_]"
        self._pattern = re.compile(rf"(?<!{edge})(?:" + "|".join(map(re.escape, sorted(words)))
                                   + rf")(?!{edge})", re.IGNORECASE)
        self._said = {}

    def search(self, text):
        return _remembered(self._said, text, self._pattern.search)


@lru_cache(maxsize=16)
def words_of(words):
    return HiddenWords(words)


@lru_cache(maxsize=16)
def slugs_of(words):
    return HiddenSlugs(words)


_LIST_MARKS = re.compile(r"[\n,;:()\[\]]")


def slug(text, lists=False):
    import unicodedata
    plain = unicodedata.normalize("NFKD", str(text or "").lower())
    plain = "".join(ch for ch in plain if unicodedata.category(ch)[0] != "M")
    if not lists:
        return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")
    return re.sub(r"[^a-z0-9]+", lambda m: "~" if _LIST_MARKS.search(m.group()) else "-",
                  plain).strip("-~")


def _slug_worthy(word):
    import unicodedata
    symbol = False
    word = _APOSTROPHES.sub("'", str(word))
    for ch in word:
        if slug(ch) or ch.isspace():
            continue
        if all(c.isascii() for c in unicodedata.normalize("NFKD", ch)):
            continue
        kind = unicodedata.category(ch)
        if (kind[0] == "L" and not unicodedata.name(ch, "").startswith("LATIN")) or kind[0] == "N":
            return False
        if kind == "So":
            symbol = True
    s = slug(word)
    if symbol and "-" not in s:
        return False
    return sum(ch.isalnum() for ch in s) >= 3 and any(ch.isalpha() for ch in s)


_APOSTROPHES = re.compile(r"['\u2019\u02bc]")


class HiddenSlugs:

    def __init__(self, words):
        bound = r"(?<![a-z0-9])(?:{})(?![a-z0-9])"
        words = set(words) | {s for s in (_APOSTROPHES.sub("", w) for w in words)
                              if _slug_worthy(s)}
        ids = {slug(w) for w in words}
        ids |= {s[:48].strip("-") for s in ids if len(s) > 48}
        self._ids = re.compile(bound.format("|".join(map(re.escape, sorted(ids)))))
        texts = {slug(w, lists=True) for w in words} | {slug(w) for w in words}
        self._texts = re.compile(bound.format("|".join(map(re.escape, sorted(texts)))))
        self._ids_said, self._texts_said = {}, {}

    def in_id(self, text):
        return _remembered(self._ids_said, text, self._in_id)

    def in_text(self, text):
        return _remembered(self._texts_said, text, self._in_text)

    def _in_id(self, text):
        bare = _APOSTROPHES.sub("", str(text or ""))
        return bool(self._ids.search(slug(text)) or self._ids.search(slug(bare)))

    def _in_text(self, text):
        bare = _APOSTROPHES.sub("", str(text or ""))
        return bool(self._texts.search(slug(text, lists=True))
                    or self._texts.search(slug(bare, lists=True)))
