"""Citation detection, formatting, consistency checking, and DOI verification service."""
import re
from typing import Any, Dict, List
from app.services.plagiarism_service import split_academic_sentences

CITATION_INDICATORS = [
    r"\baccording to\b(?!\s+(the|a|an|this|these|those))",
    r"\bresearch (shows|suggests|indicates|demonstrates|has shown)\b",
    r"\bstudies (show|suggest|indicate|demonstrate|have shown)\b",
    r"\b(previous|prior|recent|earlier) (work|research|studies|findings)\b",
    r"\bit (has been|was) (shown|demonstrated|proven|found|reported)\b",
    r"\b\d+(?:\.\d+)?%\s+of\b",
    r"\b(significantly|substantially|markedly)\s+(increased|decreased|improved|reduced)\b",
    r"\bas (described|noted|mentioned|discussed|reported) (by|in)\b",
]

EXISTING_CITATION_PATTERNS = [
    r"\[[\d,\s\-]+\]",
    r"\([A-Z][A-Za-z-]+(?:\s+(?:et\s+al\.?|(?:&|and)\s+[A-Z][A-Za-z-]+))?,\s*\d{4}[a-z]?\)",
    r"\([A-Z][a-z]+\s+\d+\)",
]


def detect_passages_needing_citations(text: str) -> List[Dict[str, Any]]:
    """Detect uncited statements containing research claims, statistics, or prior-work references."""
    body_text = text
    ref_match = re.search(r"(?im)^\s*(?:#{1,4}\s*)?(references|bibliography)\s*$", text)
    if ref_match:
        body_text = text[: ref_match.start()]

    sentences = split_academic_sentences(body_text)
    passages = []

    for i, sentence in enumerate(sentences):
        sentence = sentence.strip()
        if len(sentence) < 20:
            continue
        if any(re.search(p, sentence) for p in EXISTING_CITATION_PATTERNS):
            continue

        for pattern in CITATION_INDICATORS:
            m = re.search(pattern, sentence, re.IGNORECASE)
            if m:
                passages.append({
                    "passage": sentence,
                    "reason": f"Contains uncited claim indicator: '{m.group()}'",
                    "sentence_index": i,
                    "suggested_citation": "[Citation needed — verify and insert authoritative source]",
                    "is_verified": False,
                })
                break

    return passages


def check_citation_consistency(text: str) -> Dict[str, Any]:
    """Compare IEEE [N] and APA (Author, Year) in-text citations against the reference list."""
    ref_match = re.search(r"(?im)^\s*(?:#{1,4}\s*)?(references|bibliography)\s*$", text)
    body = text[: ref_match.start()] if ref_match else text
    refs_section = text[ref_match.end() :] if ref_match else ""

    # IEEE numbered citations
    ieee_refs = set()
    for match in re.finditer(r"\[([\d,\s\-]+)\]", body):
        for part in match.group(1).split(","):
            part = part.strip()
            if "-" in part:
                bounds = part.split("-", 1)
                if bounds[0].isdigit() and bounds[1].isdigit():
                    start, end = int(bounds[0]), int(bounds[1])
                    if end >= start and (end - start) <= 50:
                        ieee_refs.update(range(start, end + 1))
            elif part.isdigit():
                ieee_refs.add(int(part))

    ref_list_numbers = set()
    if refs_section:
        for match in re.finditer(r"^\s*\[(\d+)\]", refs_section, re.MULTILINE):
            ref_list_numbers.add(int(match.group(1)))

    cited_not_listed = ieee_refs - ref_list_numbers
    listed_not_cited = ref_list_numbers - ieee_refs

    # APA author-year citations (single, two-author, et al.)
    apa_in_text = sorted(
        set(
            re.findall(
                r"\(([A-Z][A-Za-z-]+(?:\s+(?:et\s+al\.?|(?:&|and)\s+[A-Z][A-Za-z-]+))?,\s*\d{4}[a-z]?)\)",
                body,
            )
        )
    )
    if refs_section:
        missing_apa = [c for c in apa_in_text if c.split(",")[0].split()[0] not in refs_section]
    else:
        missing_apa = list(apa_in_text)

    # Extract DOIs found in document
    dois = sorted(set(re.findall(r"\b10\.\d{4,9}/[-._;()/:A-Za-z0-9]+\b", text)))

    return {
        "in_text_citations": sorted(ieee_refs),
        "reference_list": sorted(ref_list_numbers),
        "cited_but_not_in_references": sorted(cited_not_listed),
        "in_references_but_not_cited": sorted(listed_not_cited),
        "apa_in_text_citations": apa_in_text,
        "apa_missing_in_references": missing_apa,
        "extracted_dois": dois,
        "has_references_section": bool(ref_match),
        "has_issues": bool(cited_not_listed or listed_not_cited or missing_apa),
        "note": (
            "Consistency checked via IEEE [N] & APA (Author, Year) pattern matching. Always perform final manual verification."
            if ref_match
            else "No dedicated 'References' or 'Bibliography' heading found; any in-text citations are flagged as missing a reference list."
        ),
    }


def _clean_field(val: Any) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s in ("?", "") else s


def format_citation(style: str, **kwargs) -> Dict[str, Any]:
    """Format a citation in IEEE, APA7, MLA, or Chicago. Unverified core fields are marked explicitly; omitted optional locator fields are excluded cleanly."""
    author = _clean_field(kwargs.get("author")) or "[Author unverified]"
    title = _clean_field(kwargs.get("title")) or "[Title unverified]"
    journal = _clean_field(kwargs.get("journal")) or "[Venue/Journal unverified]"
    year = _clean_field(kwargs.get("year")) or "[Year unverified]"
    volume = _clean_field(kwargs.get("volume"))
    issue = _clean_field(kwargs.get("issue"))
    pages = _clean_field(kwargs.get("pages"))
    number = _clean_field(kwargs.get("number")) or "1"
    doi = _clean_field(kwargs.get("doi"))

    has_unverified = any(
        x.startswith("[") and x.endswith("unverified]") for x in (author, title, journal, year)
    )

    if style == "apa7":
        vol_part = f", {volume}" if volume else ""
        if volume and issue:
            vol_part = f", {volume}({issue})"
        pg_part = f", {pages}" if pages else ""
        formatted = f"{author} ({year}). {title}. {journal}{vol_part}{pg_part}."
    elif style == "mla":
        parts = [f'{author}. "{title}." {journal}']
        if volume:
            parts.append(f"vol. {volume}")
        if issue:
            parts.append(f"no. {issue}")
        parts.append(year)
        if pages:
            parts.append(f"pp. {pages}")
        formatted = ", ".join(parts) + "."
    elif style == "chicago":
        vol_str = f" {volume}" if volume else ""
        iss_str = f", no. {issue}" if issue else ""
        pg_str = f": {pages}" if pages else ""
        formatted = f'{author}. "{title}." {journal}{vol_str}{iss_str} ({year}){pg_str}.'
    else:  # ieee
        parts = [f'[{number}] {author}, "{title}," {journal}']
        if volume:
            parts.append(f"vol. {volume}")
        if issue:
            parts.append(f"no. {issue}")
        if pages:
            parts.append(f"pp. {pages}")
        parts.append(year)
        formatted = ", ".join(parts) + "."

    if doi:
        formatted += f" doi: {doi}."

    return {
        "formatted_citation": formatted,
        "style": style,
        "is_verified": not has_unverified and bool(kwargs.get("is_verified", False)),
    }


async def verify_doi_metadata(doi: str, style: str = "ieee") -> Dict[str, Any]:
    """Query Crossref public metadata API for a DOI without ever fabricating metadata."""
    import httpx

    cleaned_doi = doi.strip().removeprefix("https://doi.org/").removeprefix("http://dx.doi.org/")
    if not re.match(r"^10\.\d{4,9}/[-._;()/:A-Za-z0-9]+$", cleaned_doi):
        return {
            "doi": cleaned_doi,
            "is_verified": False,
            "error": "Invalid DOI format (expected 10.xxxx/...).",
            "formatted_citation": None,
        }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"https://api.crossref.org/works/{cleaned_doi}",
                headers={"User-Agent": "ScribeGuardAI/1.0 (academic-citation-assistant)"},
            )
            if resp.status_code == 404:
                return {
                    "doi": cleaned_doi,
                    "is_verified": False,
                    "error": "DOI not found in Crossref registry.",
                    "formatted_citation": None,
                }
            resp.raise_for_status()
            msg = resp.json().get("message", {})
            authors = []
            for a in msg.get("author", [])[:6]:
                given = (a.get("given") or "").strip()
                family = (a.get("family") or "").strip()
                if family:
                    authors.append(f"{given[0]}. {family}".strip() if given else family)
            author_str = ", ".join(authors) if authors else "[Author not listed]"
            title_list = msg.get("title", [])
            title = title_list[0] if title_list else "[Title not listed]"
            container = msg.get("container-title", [])
            journal = container[0] if container else "[Journal/Venue not listed]"
            issued = msg.get("issued", {}).get("date-parts", [[None]])[0]
            year = str(issued[0]) if issued and issued[0] else ""
            volume = msg.get("volume") or ""
            issue = msg.get("issue") or ""
            pages = msg.get("page") or ""

            fmt = format_citation(
                style,
                author=author_str,
                title=title,
                journal=journal,
                volume=volume,
                issue=issue,
                pages=pages,
                year=year,
                doi=cleaned_doi,
                is_verified=True,
            )
            return {
                "doi": cleaned_doi,
                "is_verified": True,
                "metadata": {
                    "author": author_str,
                    "title": title,
                    "journal": journal,
                    "volume": volume or None,
                    "issue": issue or None,
                    "pages": pages or None,
                    "year": year or None,
                },
                "formatted_citation": fmt["formatted_citation"],
                "style": style,
            }
    except Exception as exc:
        return {
            "doi": cleaned_doi,
            "is_verified": False,
            "error": f"Unable to verify DOI via Crossref ({str(exc)[:80]}). Marked as unverified.",
            "formatted_citation": None,
        }
