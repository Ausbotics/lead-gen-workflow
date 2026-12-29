"""Small text comparisons used by the checks."""
import re

STRAIGHT = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-"})


def plain(text: str) -> str:
    return " ".join(text.translate(STRAIGHT).split()).casefold()


def numbers(text: str) -> set[str]:
    return {n.replace(",", "") for n in re.findall(r"\d[\d,]*", text)}


def mentions(phrases: list[str], text: str) -> list[str]:
    """The phrases that appear in the text as whole words, ignoring case."""
    found = plain(text)
    return [p for p in phrases if re.search(rf"(?<!\w){re.escape(plain(p))}(?!\w)", found)]
