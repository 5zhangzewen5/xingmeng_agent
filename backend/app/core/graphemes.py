import unicodedata

_EMOJI_MODIFIER_START = 0x1F3FB
_EMOJI_MODIFIER_END = 0x1F3FF
_REGIONAL_INDICATOR_START = 0x1F1E6
_REGIONAL_INDICATOR_END = 0x1F1FF
_ZWJ = "\u200d"


def _is_regional_indicator(char: str) -> bool:
    return _REGIONAL_INDICATOR_START <= ord(char) <= _REGIONAL_INDICATOR_END


def _is_emoji_modifier(char: str) -> bool:
    return _EMOJI_MODIFIER_START <= ord(char) <= _EMOJI_MODIFIER_END


def _is_join_control(char: str) -> bool:
    codepoint = ord(char)
    return (
        char == _ZWJ
        or unicodedata.category(char) in {"Mn", "Mc", "Me"}
        or 0xFE00 <= codepoint <= 0xFE0F
        or 0xE0100 <= codepoint <= 0xE01EF
        or 0xE0020 <= codepoint <= 0xE007F
        or _is_emoji_modifier(char)
    )


def split_graphemes(value: str) -> list[str]:
    """Split user-perceived characters, including common composite emoji.

    Built-in Python regex does not expose Unicode extended grapheme clusters.
    This implementation covers combining marks, variation selectors, emoji
    modifiers, regional-indicator flags and ZWJ emoji sequences used by the
    history summary.
    """

    clusters: list[str] = []
    regional_indicator_count = 0

    for char in value:
        if not clusters:
            clusters.append(char)
            regional_indicator_count = int(_is_regional_indicator(char))
            continue

        current = clusters[-1]
        previous = current[-1]
        is_crlf = previous == "\r" and char == "\n"
        joins_previous = (
            is_crlf
            or _is_join_control(char)
            or previous == _ZWJ
            or (
                _is_regional_indicator(char)
                and _is_regional_indicator(previous)
                and regional_indicator_count % 2 == 1
            )
        )

        if joins_previous:
            clusters[-1] = current + char
        else:
            clusters.append(char)

        if _is_regional_indicator(char):
            regional_indicator_count += 1
        else:
            regional_indicator_count = 0

    return clusters


def truncate_graphemes(value: str, limit: int, *, ellipsis: str = "…") -> str:
    if limit < 0:
        raise ValueError("limit must be non-negative")
    clusters = split_graphemes(value)
    if len(clusters) <= limit:
        return value
    return "".join(clusters[:limit]) + ellipsis
