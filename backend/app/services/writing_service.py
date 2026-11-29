"""AI Writing Service - rewriting, passage improvement, humanizing, grammar, and 8-dimension writing quality."""
import re
from collections import Counter
from typing import Any, Dict, List, Optional, Tuple
from app.core.config import settings
from app.services.plagiarism_service import split_academic_sentences

MODE_PROMPTS = {
    "academic": "Rewrite the text in formal academic language suitable for research papers. Preserve all technical terms, equations, numbers, citations, and direct quotes verbatim. Do not introduce unsupported facts.",
    "simple": "Rewrite the text in simple, clear, easy-to-understand English while preserving all technical terms, equations, numbers, citations, and original meaning.",
    "professional": "Rewrite the text in polished, clear professional prose. Preserve all technical terms, equations, numbers, citations, and original meaning.",
    "ieee": "Rewrite the text for an IEEE research paper using formal technical phrasing and IEEE conventions. Preserve all technical terms, equations, numerical results, citations, and references.",
    "journal": "Rewrite the text for a peer-reviewed academic journal publication with rigorous scholarly tone. Preserve all equations, numerical values, citations, and technical terminology.",
    "thesis": "Rewrite the text for a thesis or dissertation with clear scholarly progression and appropriate academic hedging. Preserve all equations, numbers, and citations.",
    "technical": "Rewrite the text as clear, unambiguous technical documentation. Preserve all equations, units, numbers, and citations.",
    "natural": "Rewrite the text in natural academic English with smooth transitions and varied sentence flow. Preserve all equations, numbers, citations, and meaning.",
}

HUMANIZE_PROMPTS = {
    "natural": "Refine this text into clear, natural human-sounding writing without robotic phrasing. Preserve original meaning, facts, equations, numbers, and technical terms.",
    "academic": "Refine this text into natural-sounding academic prose that flows smoothly while keeping scholarly precision. Preserve equations, numbers, and citations.",
    "professional": "Refine this text into natural, crisp professional writing without stiff boilerplate. Preserve meaning, facts, and numbers.",
    "simple": "Refine this text into plain, natural English that is clear and accessible. Preserve meaning, facts, and numbers.",
    "formal": "Refine this text into natural-sounding formal prose. Preserve meaning, facts, equations, and technical terms.",
    "concise": "Make this text concise, clear, and natural by removing redundancy while preserving all facts, numbers, equations, and citations.",
    "ieee": "Refine this text for an IEEE manuscript so it reads cleanly and authoritatively while keeping equations, metrics, and citations intact.",
    "journal": "Refine this text for an academic journal so transitions and sentence rhythm read naturally. Preserve facts, equations, and citations.",
    "thesis": "Refine this text for a thesis/dissertation with natural scholarly flow. Preserve equations, numbers, and citations.",
    "technical": "Refine this technical text for maximum clarity and smooth reading without changing terminology, numbers, or equations.",
}

# Protect direct quotes, inline/display LaTeX equations, citations, and numbers with units
_PROTECT_PATTERN = re.compile(
    r'(\$\$[\s\S]+?\$\$|\$[^$]+\$|\\\[[\s\S]+?\\\]|\[[\d,\s\-]+\]|\([A-Z][A-Za-z\s.&-]+,\s*\d{4}\)|"[^"]{4,}"|“[^”]{4,}”)'
)


def _protect_tokens(text: str) -> Tuple[str, Dict[str, str]]:
    tokens: Dict[str, str] = {}

    def _repl(match):
        key = f"__SGPROT_{len(tokens)}__"
        tokens[key] = match.group(0)
        return key

    return _PROTECT_PATTERN.sub(_repl, text), tokens


def _restore_tokens(text: str, tokens: Dict[str, str]) -> str:
    restored = text
    for key, val in tokens.items():
        restored = restored.replace(key, val)
    return restored


async def rewrite_text(
    text: str,
    mode: str = "academic",
    formality_level: int = 3,
    sentence_complexity: int = 3,
    vocabulary_level: int = 3,
    conciseness: int = 3,
    preserve_tone: bool = True,
    allow_external_llm: bool = True,
) -> Dict[str, Any]:
    if settings.has_llm and allow_external_llm:
        return await _llm_rewrite(
            text, mode, formality_level, sentence_complexity, vocabulary_level, conciseness, preserve_tone
        )
    res = _local_rewrite(text, mode, formality_level, conciseness)
    if settings.has_llm and not allow_external_llm:
        res["changes_summary"] = (
            "Processed locally per your privacy consent setting (external AI disabled). " + res["changes_summary"]
        )
    return res


async def improve_passage(
    passage: str,
    matching_passage: Optional[str] = None,
    source_name: Optional[str] = None,
    mode: str = "academic",
    preserve_citations: bool = True,
    allow_external_llm: bool = True,
) -> Dict[str, Any]:
    """Generate structured plagiarism passage improvement with rewrite, explanation, and citation guidance."""
    if settings.has_llm and allow_external_llm:
        import httpx

        prompt = (
            f"{MODE_PROMPTS.get(mode, MODE_PROMPTS['academic'])}\n"
            "Return JSON with keys: suggested_rewrite, similarity_explanation, "
            "sentence_structure_notes, vocabulary_improvements (array of strings), citation_recommendation. "
            "Keep direct quotations unchanged unless unattributed. Never invent facts or references."
        )
        user_msg = f"Original passage:\n{passage}\n"
        if matching_passage:
            user_msg += f"\nMatched passage ({source_name or 'source'}):\n{matching_passage}\n"

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                response = await client.post(
                    f"{settings.LLM_API_URL}/chat/completions",
                    headers={"Authorization": f"Bearer {settings.LLM_API_KEY}"},
                    json={
                        "model": settings.LLM_MODEL,
                        "messages": [
                            {"role": "system", "content": prompt},
                            {"role": "user", "content": user_msg},
                        ],
                        "temperature": 0.4,
                        "max_tokens": 1200,
                    },
                )
                response.raise_for_status()
                content = response.json()["choices"][0]["message"]["content"]
                import json

                # Try extracting JSON block
                json_match = re.search(r"\{[\s\S]*\}", content)
                if json_match:
                    parsed = json.loads(json_match.group(0))
                    return {
                        "original_passage": passage,
                        "matching_passage": matching_passage,
                        "source_name": source_name,
                        "mode": mode,
                        "suggested_rewrite": parsed.get("suggested_rewrite", passage),
                        "similarity_explanation": parsed.get(
                            "similarity_explanation",
                            "Overlapping phrasing detected relative to matched text.",
                        ),
                        "sentence_structure_notes": parsed.get(
                            "sentence_structure_notes",
                            "Restructured clause order while preserving technical findings.",
                        ),
                        "vocabulary_improvements": parsed.get("vocabulary_improvements", []),
                        "citation_recommendation": parsed.get(
                            "citation_recommendation",
                            "Retain or verify source attribution if referencing external claims.",
                        ),
                        "is_demo": False,
                    }
        except Exception:
            pass

    # Deterministic local passage improvement fallback
    rewritten = _local_rewrite(passage, mode, formality=4 if mode in ("academic", "ieee", "journal") else 3, conciseness=3)
    has_cite = bool(re.search(r"\[[\d,\s\-]+\]|\([A-Z][a-z]+,\s*\d{4}\)", passage))
    citation_rec = (
        "Existing citation markers preserved; ensure page/reference details match your bibliography."
        if has_cite
        else "Consider adding an explicit in-text citation (e.g., [Author, Year] or [N]) if this passage draws on prior work."
    )
    explanation = (
        f"This passage shows textual overlap with '{source_name}'. Rewriting sentence structure and replacing "
        "formulaic phrasing helps express the idea in your own words while preserving technical terms and numbers."
        if source_name
        else "Sentence structure and repetitive phrasing were refined to strengthen originality and readability."
    )
    return {
        "original_passage": passage,
        "matching_passage": matching_passage,
        "source_name": source_name,
        "mode": mode,
        "suggested_rewrite": rewritten["revised_text"],
        "similarity_explanation": explanation,
        "sentence_structure_notes": "Refined clause phrasing, normalized spacing, and protected equations/citations/quotations.",
        "vocabulary_improvements": [
            "Replaced verbose filler expressions with concise academic equivalents",
            "Preserved numerical metrics, equations, and citations verbatim",
        ],
        "citation_recommendation": citation_rec if preserve_citations else "Review attribution requirements.",
        "is_demo": True,
    }


async def humanize_text(
    text: str,
    style: str = "natural",
    formality_level: int = 3,
    sentence_complexity: int = 3,
    vocabulary_level: int = 3,
    conciseness: int = 3,
    preserve_tone: bool = True,
    allow_external_llm: bool = True,
) -> Dict[str, Any]:
    if settings.has_llm and allow_external_llm:
        return await _llm_humanize(
            text, style, formality_level, sentence_complexity, vocabulary_level, conciseness, preserve_tone
        )
    res = _local_humanize(text, style, conciseness)
    if settings.has_llm and not allow_external_llm:
        res["changes_summary"] = (
            "Processed locally per your privacy consent setting (external AI disabled). " + res["changes_summary"]
        )
    return res


async def check_grammar(text: str, allow_external_llm: bool = True) -> Dict[str, Any]:
    if settings.has_llm and allow_external_llm:
        return await _llm_grammar_check(text)
    return _local_grammar_check(text)


def analyze_writing_quality(text: str) -> Dict[str, Any]:
    """Independent 8-dimension writing quality analysis (strictly separate from plagiarism similarity)."""
    sentences = split_academic_sentences(text) or [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if s.strip()]
    words = re.findall(r"\b[\w'-]+\b", text)
    unique_words = set(w.lower() for w in words)

    word_count = len(words)
    sentence_count = max(len(sentences), 1)
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    paragraph_count = max(len(paragraphs), 1)

    syllable_count = sum(_count_syllables(w) for w in words)
    avg_sentence_length = word_count / sentence_count
    avg_syllables_per_word = syllable_count / max(word_count, 1)

    # 1. Readability (Flesch Reading Ease normalized to 0-100)
    readability = max(
        0.0,
        min(100.0, 206.835 - 1.015 * avg_sentence_length - 84.6 * avg_syllables_per_word),
    )

    # 2. Grammar
    grammar_issues = _basic_grammar_issues(text)
    grammar_score = max(0.0, min(100.0, 100.0 - len(grammar_issues) * 6.0))

    # 3. Vocabulary
    vocab_diversity = len(unique_words) / max(word_count, 1)
    long_words = sum(1 for w in words if len(w) >= 7)
    vocab_score = max(0.0, min(100.0, vocab_diversity * 110.0 + (long_words / max(word_count, 1)) * 45.0))

    # 4. Repetition
    repeated_phrases = _detect_repeated_phrases(text)
    repetition_score = max(0.0, min(100.0, 100.0 - len(repeated_phrases) * 8.0))

    # 5. Paragraph flow (transitions + balanced paragraph length)
    transition_words = r"\b(however|moreover|furthermore|therefore|consequently|nevertheless|additionally|meanwhile|similarly|contrast)\b"
    transition_hits = len(re.findall(transition_words, text, re.IGNORECASE))
    paragraph_flow_score = max(
        0.0,
        min(100.0, 55.0 + min(transition_hits * 8.0, 35.0) + (10.0 if paragraph_count >= 2 else 0.0)),
    )

    # 6. Passive voice & Clarity
    passive_patterns = [
        r"\b(is|are|was|were|be|been|being)\s+\w+ed\b",
        r"\b(is|are|was|were|be|been|being)\s+\w+en\b",
    ]
    passive_count = sum(len(re.findall(p, text, re.IGNORECASE)) for p in passive_patterns)
    passive_pct = (passive_count / sentence_count) * 100.0
    length_penalty = max(0.0, (avg_sentence_length - 24.0) * 1.5)
    clarity_score = max(
        0.0,
        min(100.0, (readability * 0.45) + (grammar_score * 0.35) + max(0.0, 20.0 - length_penalty)),
    )

    # 7. Academic tone (penalizes informal contractions/slang, rewards formal markers)
    informal_hits = len(re.findall(r"\b(can't|won't|don't|isn't|aren't|kinda|sorta|stuff|things|a lot|gonna|wanna)\b", text, re.IGNORECASE))
    academic_tone_score = max(0.0, min(100.0, 88.0 - informal_hits * 9.0 + min(transition_hits * 2.0, 12.0)))

    # 8. Structural consistency (sentence length variance + paragraph balance)
    sent_lengths = [len(s.split()) for s in sentences] if sentences else [0]
    mean_len = sum(sent_lengths) / max(len(sent_lengths), 1)
    variance = sum((l - mean_len) ** 2 for l in sent_lengths) / max(len(sent_lengths), 1)
    structural_consistency_score = max(0.0, min(100.0, 72.0 + (18.0 if 15 <= variance <= 120 else 8.0) + (10.0 if paragraph_count > 1 else 0.0)))

    overall = (
        readability * 0.15
        + grammar_score * 0.20
        + clarity_score * 0.15
        + vocab_score * 0.15
        + paragraph_flow_score * 0.10
        + repetition_score * 0.10
        + academic_tone_score * 0.10
        + structural_consistency_score * 0.05
    )

    suggestions: List[str] = []
    if avg_sentence_length > 24:
        suggestions.append("Break longer sentences (avg > 24 words) into concise statements for higher clarity.")
    if vocab_diversity < 0.45:
        suggestions.append("Increase lexical variety to reduce word repetition.")
    if passive_pct > 30:
        suggestions.append("Reduce passive-voice constructions where active phrasing improves directness.")
    if len(repeated_phrases) > 0:
        suggestions.append(f"Detected {len(repeated_phrases)} repeated multi-word phrase(s); vary expression.")
    if informal_hits > 0:
        suggestions.append("Replace informal contractions or colloquial terms for stronger academic tone.")
    if transition_hits == 0 and paragraph_count > 1:
        suggestions.append("Add logical transition markers (e.g., However, Consequently, Moreover) between paragraphs.")
    if not suggestions:
        suggestions.append("Strong overall clarity, structure, and lexical balance.")

    metric_explanations = {
        "readability_score": "Flesch Reading Ease approximation based on words per sentence and syllables per word (0–100).",
        "grammar_score": "Starts at 100 and deducts 6 points per detected spacing, punctuation, agreement, or repeated-word issue.",
        "vocabulary_score": "Weighted combination of Type-Token Ratio (unique/total words) and substantive multi-syllable word share.",
        "paragraph_flow_score": "Measures logical transition cue density and multi-paragraph organization.",
        "repetition_score": "Starts at 100 and penalizes repeated 3-gram/4-gram expressions across the text.",
        "clarity_score": "Combines readability, grammatical cleanliness, and sentence length moderation.",
        "academic_tone_score": "Evaluates absence of informal contractions/slang alongside formal scholarly connectors.",
        "structural_consistency_score": "Evaluates sentence-length rhythm variety and paragraph segmentation.",
        "overall_score": "Weighted composite of the 8 writing quality metrics above. Completely independent from plagiarism similarity.",
    }

    return {
        "readability_score": round(readability, 1),
        "grammar_score": round(grammar_score, 1),
        "clarity_score": round(clarity_score, 1),
        "vocabulary_score": round(vocab_score, 1),
        "paragraph_flow_score": round(paragraph_flow_score, 1),
        "repetition_score": round(repetition_score, 1),
        "academic_tone_score": round(academic_tone_score, 1),
        "structural_consistency_score": round(structural_consistency_score, 1),
        "vocabulary_diversity": round(vocab_diversity, 3),
        "avg_sentence_length": round(avg_sentence_length, 1),
        "passive_voice_percentage": round(passive_pct, 1),
        "overall_score": round(overall, 1),
        "grammar_issue_count": len(grammar_issues),
        "repeated_phrase_count": len(repeated_phrases),
        "repeated_phrases": repeated_phrases,
        "grammar_issues": grammar_issues,
        "suggestions": suggestions,
        "metric_explanations": metric_explanations,
        "word_count": word_count,
        "sentence_count": len(sentences),
        "paragraph_count": paragraph_count,
    }


def _detect_repeated_phrases(text: str) -> List[Dict[str, Any]]:
    words = re.findall(r"\b[a-zA-Z0-9'-]+\b", text.lower())
    if len(words) < 4:
        return []
    grams = [" ".join(words[i : i + 3]) for i in range(len(words) - 2)]
    counts = Counter(grams)
    return [{"phrase": p, "count": c} for p, c in counts.most_common(10) if c >= 3]


def _count_syllables(word: str) -> int:
    word = word.lower().strip(".,!?;:'\"")
    if len(word) <= 3:
        return 1
    vowels = "aeiouy"
    count = 0
    prev_vowel = False
    for char in word:
        is_vowel = char in vowels
        if is_vowel and not prev_vowel:
            count += 1
        prev_vowel = is_vowel
    if word.endswith("e"):
        count -= 1
    return max(count, 1)


_CONSONANT_VOWEL_PREFIXES = (
    "uni", "use", "user", "usual", "util", "utop", "uk", "url", "usb", "eu", "one", "once",
)
_PRONOUN_I_VERBS = r"(?:am|was|have|had|will|would|can|could|should|may|might|do|did|think|believe|found|observe|propose|note)"


def _basic_grammar_issues(text: str) -> List[Dict[str, Any]]:
    issues = []

    for match in re.finditer(r"\b([A-Za-z]+)\s+\1\b", text, re.IGNORECASE):
        issues.append({
            "original": match.group(),
            "suggestion": match.group(1),
            "rule": "Repeated consecutive word",
            "position": match.start(),
            "length": len(match.group()),
        })

    for match in re.finditer(r"[ \t]{2,}", text):
        issues.append({
            "original": match.group(),
            "suggestion": " ",
            "rule": "Multiple consecutive spaces",
            "position": match.start(),
            "length": len(match.group()),
        })

    for match in re.finditer(r"[ \t]+([.,!?;:])", text):
        issues.append({
            "original": match.group(),
            "suggestion": match.group(1),
            "rule": "Extra space before punctuation",
            "position": match.start(),
            "length": len(match.group()),
        })

    for match in re.finditer(r"[!?]{2,}", text):
        issues.append({
            "original": match.group(),
            "suggestion": match.group()[0],
            "rule": "Repeated punctuation mark",
            "position": match.start(),
            "length": len(match.group()),
        })

    for match in re.finditer(r"\b(a)\s+([aeiou][a-z]{2,})\b", text, re.IGNORECASE):
        word = match.group(2)
        if word.lower().startswith(_CONSONANT_VOWEL_PREFIXES):
            continue
        article = "An" if match.group(1) == "A" else "an"
        issues.append({
            "original": match.group(),
            "suggestion": f"{article} {word}",
            "rule": "Indefinite article 'a' before vowel sound should be 'an'",
            "position": match.start(),
            "length": len(match.group()),
        })

    for match in re.finditer(rf"\bi\s+({_PRONOUN_I_VERBS})\b", text):
        issues.append({
            "original": match.group(),
            "suggestion": f"I {match.group(1)}",
            "rule": "Lowercase pronoun 'i'",
            "position": match.start(),
            "length": len(match.group()),
        })

    issues.sort(key=lambda item: item["position"])
    return issues


async def _llm_rewrite(
    text: str,
    mode: str,
    formality: int,
    complexity: int,
    vocab: int,
    conciseness: int,
    preserve_tone: bool,
) -> Dict[str, Any]:
    import httpx

    system_prompt = MODE_PROMPTS.get(mode, MODE_PROMPTS["academic"])
    system_prompt += (
        f"\nFormality: {formality}/5. Complexity: {complexity}/5. Vocabulary: {vocab}/5. "
        f"Conciseness: {conciseness}/5. Do not alter numbers, equations, references, or direct quotations."
    )
    if preserve_tone:
        system_prompt += " Preserve the original author's tone."

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                f"{settings.LLM_API_URL}/chat/completions",
                headers={"Authorization": f"Bearer {settings.LLM_API_KEY}"},
                json={
                    "model": settings.LLM_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": text},
                    ],
                    "temperature": 0.6,
                    "max_tokens": 4000,
                },
            )
            response.raise_for_status()
            revised = response.json()["choices"][0]["message"]["content"]
            return {
                "original_text": text,
                "revised_text": revised,
                "mode": mode,
                "is_demo": False,
                "changes_summary": f"Rewritten in {mode} mode via configured LLM ({settings.LLM_MODEL}).",
            }
    except Exception as exc:
        result = _local_rewrite(text, mode, formality, conciseness)
        result["changes_summary"] = f"LLM request failed ({str(exc)[:60]}). Applied local deterministic refinement."
        return result


async def _llm_humanize(
    text: str,
    style: str,
    formality: int,
    complexity: int,
    vocab: int,
    conciseness: int,
    preserve_tone: bool,
) -> Dict[str, Any]:
    import httpx

    system_prompt = HUMANIZE_PROMPTS.get(style, HUMANIZE_PROMPTS["natural"])
    system_prompt += (
        f" Formality: {formality}/5. Complexity: {complexity}/5. Vocabulary: {vocab}/5. Conciseness: {conciseness}/5. "
        "Goal: clarity, flow, and naturalness — never claim to bypass AI detectors."
    )
    if preserve_tone:
        system_prompt += " Preserve original author tone."

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                f"{settings.LLM_API_URL}/chat/completions",
                headers={"Authorization": f"Bearer {settings.LLM_API_KEY}"},
                json={
                    "model": settings.LLM_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": text},
                    ],
                    "temperature": 0.7,
                    "max_tokens": 4000,
                },
            )
            response.raise_for_status()
            revised = response.json()["choices"][0]["message"]["content"]
            return {
                "original_text": text,
                "revised_text": revised,
                "style": style,
                "is_demo": False,
                "changes_summary": f"Refined in {style} style via configured LLM ({settings.LLM_MODEL}).",
            }
    except Exception:
        result = _local_humanize(text, style, conciseness)
        result["changes_summary"] = "LLM unavailable; applied deterministic local refinement."
        return result


async def _llm_grammar_check(text: str) -> Dict[str, Any]:
    import httpx

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                f"{settings.LLM_API_URL}/chat/completions",
                headers={"Authorization": f"Bearer {settings.LLM_API_KEY}"},
                json={
                    "model": settings.LLM_MODEL,
                    "messages": [
                        {
                            "role": "system",
                            "content": "Correct grammar, spelling, and punctuation errors while preserving structure, equations, and citations. Return only the corrected text.",
                        },
                        {"role": "user", "content": text},
                    ],
                    "temperature": 0.2,
                    "max_tokens": 4000,
                },
            )
            response.raise_for_status()
            corrected = response.json()["choices"][0]["message"]["content"]
            local_issues = _basic_grammar_issues(text)
            return {
                "issues": local_issues,
                "corrected_text": corrected,
                "issue_count": len(local_issues),
                "is_demo": False,
            }
    except Exception:
        return _local_grammar_check(text)


def _local_rewrite(text: str, mode: str, formality: int = 3, conciseness: int = 3) -> Dict[str, Any]:
    """Deterministic academic/plain rewriting that preserves equations, quotes, numbers, and citations."""
    protected, tokens = _protect_tokens(text)
    paragraphs = re.split(r"\n\s*\n", protected)

    # Academic vs plain lexical substitutions (context-safe so nouns like 'the use of' stay grammatical)
    academic_map = [
        (r"\ba lot of\b", "substantial"),
        (r"\bbig\b", "significant"),
        (r"\bshowed that\b", "demonstrated that"),
        (r"\bshows that\b", "indicates that"),
        (r"\bfound out\b", "determined"),
        (r"\bwe get\b", "we obtain"),
        (r"\bto get\b", "to obtain"),
        (r"\bwe use\b", "we utilize"),
        (r"\bto use\b", "to utilize"),
        (r"\bcan use\b", "can utilize"),
        (r"\bwe used\b", "we utilized"),
        (r"\bis used\b", "is utilized"),
        (r"\bare used\b", "are utilized"),
        (r"\bmake sure\b", "ensure"),
        (r"\bcan't\b", "cannot"),
        (r"\bwon't\b", "will not"),
        (r"\bdon't\b", "do not"),
        (r"\bisn't\b", "is not"),
        (r"\baren't\b", "are not"),
    ]
    plain_map = [
        (r"\butilize\b", "use"),
        (r"\butilized\b", "used"),
        (r"\bdemonstrate\b", "show"),
        (r"\bin order to\b", "to"),
        (r"\bdue to the fact that\b", "because"),
        (r"\bat the present time\b", "currently"),
        (r"\bwith regard to\b", "about"),
        (r"\bin the event that\b", "if"),
    ]
    concise_map = [
        (r"\bin order to\b", "to"),
        (r"\bdue to the fact that\b", "because"),
        (r"\bfor the purpose of\b", "for"),
        (r"\bin spite of the fact that\b", "although"),
        (r"\bit is important to note that\s+", ""),
        (r"\bit should be noted that\s+", ""),
    ]

    active_rules = list(concise_map)
    if mode in ("academic", "ieee", "journal", "thesis", "technical") or formality >= 4:
        active_rules.extend(academic_map)
    elif mode in ("simple", "natural") or conciseness >= 4:
        active_rules.extend(plain_map)
    else:
        active_rules.extend(plain_map[:4])

    revised_paragraphs = []
    for p in paragraphs:
        stripped = p.strip()
        if not stripped:
            continue
        # Preserve Markdown pipe tables & headings intact
        if stripped.startswith("|") or stripped.startswith("#"):
            revised_paragraphs.append(stripped)
            continue
        cleaned = re.sub(r"[ \t]+", " ", stripped)
        cleaned = re.sub(r"\b([A-Za-z]+)\s+\1\b", r"\1", cleaned, flags=re.IGNORECASE)
        for pattern, repl in active_rules:
            cleaned = re.sub(pattern, repl, cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"[ \t]+([.,!?;:])", r"\1", cleaned)
        cleaned = re.sub(r"  +", " ", cleaned).strip()
        if cleaned and cleaned[0].isalpha():
            cleaned = cleaned[0].upper() + cleaned[1:]
        revised_paragraphs.append(cleaned)

    revised = _restore_tokens("\n\n".join(revised_paragraphs), tokens)
    return {
        "original_text": text,
        "revised_text": revised,
        "mode": mode,
        "is_demo": True,
        "changes_summary": (
            f"Applied local rule-based {mode} refinement (equations, numbers, citations, and quotations preserved). "
            "Configure LLM_API_KEY for full generative AI rewriting."
        ),
    }


def _local_humanize(text: str, style: str, conciseness: int = 3) -> Dict[str, Any]:
    """Deterministic text refinement removing robotic boilerplate while preserving meaning & technical tokens."""
    protected, tokens = _protect_tokens(text)
    paragraphs = re.split(r"\n\s*\n", protected)

    replacements = [
        (r"\bIn conclusion,\s*", "Overall, "),
        (r"\bIt is important to note that\s+", "Notably, "),
        (r"\bIt should be noted that\s+", ""),
        (r"\bIn order to\b", "to"),
        (r"\bDue to the fact that\b", "because"),
        (r"\bAt the present time\b", "currently"),
        (r"\bIn the event that\b", "if"),
        (r"\bWith regard to\b", "regarding"),
        (r"\bIn light of the fact that\b", "since"),
        (r"\bMoreover,\s+it is worth noting that\s+", "Moreover, "),
        (r"\bFurthermore,\s+it can be observed that\s+", "Furthermore, "),
        (r"\bdelve into\b", "examine"),
        (r"\btapestry of\b", "mix of"),
        (r"\butilize\b", "use"),
    ]
    if style == "simple":
        replacements.extend([
            (r"\bsubsequently\b", "later"),
            (r"\bconsequently\b", "so"),
            (r"\bnevertheless\b", "still"),
            (r"\bfacilitate\b", "help"),
        ])

    revised_paragraphs = []
    for p in paragraphs:
        stripped = p.strip()
        if not stripped:
            continue
        if stripped.startswith("|") or stripped.startswith("#"):
            revised_paragraphs.append(stripped)
            continue
        cur = stripped
        for pattern, repl in replacements:
            cur = re.sub(pattern, repl, cur, flags=re.IGNORECASE)
        cur = re.sub(r"\b([A-Za-z]+)\s+\1\b", r"\1", cur, flags=re.IGNORECASE)
        cur = re.sub(r"[ \t]+", " ", cur)
        cur = re.sub(r"[ \t]+([.,!?;:])", r"\1", cur).strip()
        if cur and cur[0].isalpha():
            cur = cur[0].upper() + cur[1:]
        revised_paragraphs.append(cur)

    revised = _restore_tokens("\n\n".join(revised_paragraphs), tokens)
    return {
        "original_text": text,
        "revised_text": revised,
        "style": style,
        "is_demo": True,
        "changes_summary": (
            f"Applied local naturalness and clarity pass ({style} style). "
            "Configure LLM_API_KEY for full AI paraphrasing. This tool improves readability and does not guarantee AI-detector outcomes."
        ),
    }


def _local_grammar_check(text: str) -> Dict[str, Any]:
    issues = _basic_grammar_issues(text)
    corrected = re.sub(r"[ \t]{2,}", " ", text)
    corrected = re.sub(r"[ \t]+([.,!?;:])", r"\1", corrected)
    corrected = re.sub(r"\b([A-Za-z]+)\s+\1\b", r"\1", corrected, flags=re.IGNORECASE)
    corrected = re.sub(r"([!?]){2,}", r"\1", corrected)
    corrected = re.sub(rf"\bi\s+({_PRONOUN_I_VERBS})\b", r"I \1", corrected)

    def _fix_article(match: re.Match) -> str:
        word = match.group(2)
        if word.lower().startswith(_CONSONANT_VOWEL_PREFIXES):
            return match.group(0)
        article = "An" if match.group(1) == "A" else "an"
        return f"{article} {word}"

    corrected = re.sub(r"\b(a)\s+([aeiou][a-z]{2,})\b", _fix_article, corrected, flags=re.IGNORECASE)
    return {
        "issues": issues,
        "corrected_text": corrected,
        "issue_count": len(issues),
        "is_demo": True,
    }
