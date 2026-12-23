VERDICTS = ("", "unwatched", "offline", "planned", "theirs", "ours", "unconfirmed", "unheard")

_TROUBLE = ("degraded", "down")


def _half(reading, key):
    if not isinstance(reading, dict):
        return None
    half = reading.get(key)
    return half if isinstance(half, dict) else None


def feed_stance(reading):
    half = _half(reading, "feed")
    if half is None:
        return "none"
    state = half.get("state")
    if state in _TROUBLE:
        return "trouble"
    if state == "maintenance":
        return "maintenance"
    if state == "healthy":
        return "healthy"
    return "quiet"


def last_word(reading):
    if feed_stance(reading) != "quiet":
        return ""
    last = _half(reading, "feed").get("last")
    return last if isinstance(last, str) and last in _TROUBLE else ""


def check_stance(reading):
    half = _half(reading, "probe")
    if half is None:
        return "none"
    state = half.get("state")
    if state in _TROUBLE:
        return "failing"
    if state == "healthy":
        return "healthy"
    return "unheard"


def all_checks_fail(readings):
    if not readings:
        return False
    stances = [check_stance(r) for r in readings if _half(r, "probe") is not None]
    return len(stances) >= 2 and all(s == "failing" for s in stances)


def _answer(state, verdict, said_by, feed_silent=False):
    return {"state": state, "verdict": verdict, "said_by": said_by,
            "feed_silent": feed_silent, "watched": verdict != "unwatched"}


def judge(reading, relay, all_fail):
    if reading is None:
        return _answer(None, "unwatched", "")
    if relay == "silent":
        return _answer("unknown", "offline", "relay")
    feed, check = feed_stance(reading), check_stance(reading)
    if feed == "maintenance":
        return _answer("maintenance", "planned", "feed")
    if feed == "trouble":
        return _answer(_half(reading, "feed")["state"], "theirs", "feed")
    if check == "failing":
        own = _half(reading, "probe")["state"]
        if all_fail:
            return _answer(own if feed == "none" else "degraded", "ours", "probe")
        if feed == "none":
            return _answer(own, "unconfirmed", "probe")
        return _answer("degraded", "unconfirmed", "probe")
    if feed == "healthy":
        return _answer("healthy", "", "feed")
    if check == "healthy" and not last_word(reading):
        return _answer("healthy", "", "probe", feed_silent=(feed == "quiet"))
    return _answer("unknown", "unheard", "")
