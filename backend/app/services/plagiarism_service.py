"""Plagiarism detection service with modular provider architecture and advanced local analysis."""
import asyncio
import re
from abc import ABC, abstractmethod
from collections import Counter
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

_ABBREV_PATTERN = re.compile(
    r"\b(?:et al|Fig|Figs|Eq|Eqs|Dr|Prof|Mr|Mrs|Ms|St|vs|vol|no|pp|e\.g|i\.e)\.",
    re.IGNORECASE,
)


def split_academic_sentences(text: str) -> List[str]:
    """Split sentences while avoiding breaks at common academic abbreviations."""
    protected = _ABBREV_PATTERN.sub(lambda m: m.group(0).replace(".", "__SG_DOT__"), text)
    raw = re.split(r"(?<=[.!?])\s+", protected)
    return [s.replace("__SG_DOT__", ".").strip() for s in raw if len(s.strip()) > 10]


class PlagiarismProvider(ABC):
    """Abstract base class for plagiarism check providers."""

    @abstractmethod
    async def check(
        self,
        text: str,
        corpus_docs: Optional[List[Dict[str, Any]]] = None,
        exclude_quotes: bool = False,
        exclude_references: bool = False,
        exclude_common_phrases: bool = True,
    ) -> Dict[str, Any]:
        pass

    @abstractmethod
    def is_available(self) -> bool:
        pass


COMMON_ACADEMIC_PATTERNS = [
    r"in this paper[,]?\s+we\s+(present|propose|introduce|investigate)",
    r"the results (show|indicate|demonstrate) that",
    r"in conclusion[,]?",
    r"further research is needed",
    r"the purpose of this study",
    r"as shown in (table|figure|fig\.)\s*\d+",
    r"remainder of this paper is organized as follows",
    r"state of the art",
]

CITATION_MARKERS = [
    r"\[[\d,\s\-]+\]",
    r"\([A-Z][A-Za-z\s.&-]+,\s*\d{4}[a-z]?\)",
]


def _strip_references_section(text: str) -> str:
    """Split off references/bibliography section if requested."""
    match = re.search(r"(?im)^\s*(?:#{1,4}\s*)?(references|bibliography)\s*$", text)
    if match:
        return text[: match.start()].strip()
    return text


def _is_quoted_with_citation(sentence: str) -> bool:
    has_quotes = bool(re.search(r'["“][^"”]{12,}["”]', sentence))
    has_cite = any(re.search(p, sentence) for p in CITATION_MARKERS)
    return has_quotes and has_cite


def _has_citation(sentence: str) -> bool:
    return any(re.search(p, sentence) for p in CITATION_MARKERS)


class LocalPlagiarismProvider(PlagiarismProvider):
    """
    Transparent local & private-corpus overlap analyzer.
    Performs:
    - Exact & partial sentence matching (internal + user's own private corpus)
    - Paragraph-level TF-IDF semantic similarity against user's prior documents
    - Repeated n-gram phrase detection
    - Citation & direct-quote classification
    - Common academic phrase detection
    NOTE: Clearly labeled as local analysis — NOT an internet-wide plagiarism scan.
    """

    def is_available(self) -> bool:
        return True

    async def check(
        self,
        text: str,
        corpus_docs: Optional[List[Dict[str, Any]]] = None,
        exclude_quotes: bool = False,
        exclude_references: bool = False,
        exclude_common_phrases: bool = True,
    ) -> Dict[str, Any]:
        working_text = _strip_references_section(text) if exclude_references else text
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", working_text) if len(p.strip()) > 15]
        sentences = self._split_sentences(working_text)

        if len(sentences) < 1:
            return {
                "similarity_score": 0.0,
                "matched_text_percentage": 0.0,
                "matched_sources": [],
                "matched_passages": [],
                "paragraph_scores": [],
                "repeated_phrases": [],
                "analysis_mode": "local",
                "is_demo": True,
                "disclaimer": (
                    "Limited Local & Private-Corpus Overlap Check — not a complete internet-wide plagiarism scan. "
                    "Configure PLAGIARISM_API_KEY and PLAGIARISM_API_URL for external web/journal matching."
                ),
                "stats": {
                    "total_sentences": 0,
                    "total_paragraphs": len(paragraphs),
                    "overlapping_passages": 0,
                    "repeated_passages": 0,
                    "common_phrases_detected": 0,
                    "cited_quotations": 0,
                    "missing_citation_candidates": 0,
                    "unique_word_ratio": 1.0,
                    "corpus_documents_compared": len(corpus_docs or []),
                },
            }

        matched_passages: List[Dict[str, Any]] = []
        source_stats: Dict[str, Dict[str, Any]] = {}
        matched_sentence_indices: set[int] = set()
        counted_sentence_words: Dict[int, int] = {}
        counted_semantic_para_words: Dict[int, int] = {}

        # 1. Cross-document exact & partial sentence comparison against user's own previous docs
        corpus_docs = corpus_docs or []
        if corpus_docs:
            for cdoc in corpus_docs:
                doc_name = cdoc["document_name"]
                doc_id = cdoc["id"]
                corpus_sents = self._split_sentences(cdoc.get("text", ""))
                if not corpus_sents:
                    continue

                src_counted_sent_words: set[int] = set()
                for idx, sent in enumerate(sentences):
                    is_quoted_cite = _is_quoted_with_citation(sent)
                    if exclude_quotes and is_quoted_cite:
                        continue
                    norm_s = sent.lower().strip()
                    if len(norm_s) < 25:
                        continue

                    best_ratio = 0.0
                    best_match = ""
                    for cs in corpus_sents:
                        ratio = SequenceMatcher(None, norm_s, cs.lower().strip()).ratio()
                        if ratio > best_ratio:
                            best_ratio = ratio
                            best_match = cs

                    if best_ratio >= 0.72:
                        match_type = "exact_match" if best_ratio >= 0.92 else "partial_match"
                        has_cite = _has_citation(sent)
                        effective_type = "cited_quotation" if is_quoted_cite else match_type
                        sim_pct = round(best_ratio * 100, 1)
                        src_key = f"private_doc_{doc_id}"
                        if src_key not in source_stats:
                            source_stats[src_key] = {
                                "source_id": src_key,
                                "name": f"Your Document: {doc_name}",
                                "type": "private_corpus",
                                "url": None,
                                "matched_passages": 0,
                                "matched_words": 0,
                            }
                        source_stats[src_key]["matched_passages"] += 1
                        if idx not in src_counted_sent_words:
                            source_stats[src_key]["matched_words"] += len(sent.split())
                            src_counted_sent_words.add(idx)

                        matched_sentence_indices.add(idx)
                        if not is_quoted_cite:
                            counted_sentence_words[idx] = len(sent.split())

                        if is_quoted_cite:
                            rec = "Properly cited direct quotation — verify quotation formatting."
                        elif has_cite:
                            rec = "Contains a citation marker, but phrasing closely mirrors source; paraphrase or quote directly."
                        else:
                            rec = "Paraphrase in original words or add explicit attribution."

                        matched_passages.append({
                            "text": sent,
                            "matching_text": best_match,
                            "similarity": sim_pct,
                            "source": f"Your Document: {doc_name}",
                            "source_url": None,
                            "location": f"Sentence {idx + 1}",
                            "match_type": effective_type,
                            "is_citation": is_quoted_cite or has_cite,
                            "recommended_action": rec,
                        })

        # 2. Paragraph-level TF-IDF semantic similarity against private corpus
        paragraph_scores: List[Dict[str, Any]] = []
        if corpus_docs:
            corpus_paras: List[str] = []
            corpus_labels: List[str] = []
            corpus_ids: List[int] = []
            for cdoc in corpus_docs:
                for cp in re.split(r"\n\s*\n", cdoc.get("text", "")):
                    if len(cp.strip()) > 30:
                        corpus_paras.append(cp.strip())
                        corpus_labels.append(cdoc["document_name"])
                        corpus_ids.append(cdoc["id"])
        else:
            corpus_paras, corpus_labels, corpus_ids = [], [], []

        for p_idx, para in enumerate(paragraphs):
            p_sim = 0.0
            p_source = None
            if corpus_paras:
                try:
                    vec = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
                    matrix = vec.fit_transform([para] + corpus_paras)
                    sims = cosine_similarity(matrix[0:1], matrix[1:]).flatten()
                    if len(sims) > 0:
                        max_i = int(sims.argmax())
                        if sims[max_i] >= 0.45:
                            p_sim = round(float(sims[max_i]) * 100, 1)
                            p_source = f"Your Document: {corpus_labels[max_i]}"
                            already_sentence_matched = any(
                                m["text"][:40] in para and m["source"] == p_source
                                for m in matched_passages
                            )
                            if p_sim >= 55.0 and not already_sentence_matched:
                                src_key = f"private_doc_{corpus_ids[max_i]}"
                                if src_key not in source_stats:
                                    source_stats[src_key] = {
                                        "source_id": src_key,
                                        "name": p_source,
                                        "type": "private_corpus",
                                        "url": None,
                                        "matched_passages": 0,
                                        "matched_words": 0,
                                    }
                                source_stats[src_key]["matched_passages"] += 1
                                source_stats[src_key]["matched_words"] += len(para.split())
                                counted_semantic_para_words[p_idx] = len(para.split())

                                matched_passages.append({
                                    "text": para[:500],
                                    "matching_text": corpus_paras[max_i][:500],
                                    "similarity": p_sim,
                                    "source": p_source,
                                    "source_url": None,
                                    "location": f"Paragraph {p_idx + 1}",
                                    "match_type": "semantic_similarity",
                                    "is_citation": _has_citation(para),
                                    "recommended_action": "Paragraph shares strong conceptual and lexical overlap with your earlier document.",
                                })
                except Exception:
                    pass

            paragraph_scores.append({
                "paragraph_index": p_idx + 1,
                "preview": para[:140] + ("..." if len(para) > 140 else ""),
                "similarity": p_sim,
                "source": p_source,
            })

        # 3. Internal repeated / duplicated sentences
        repeated_count = 0
        for i, sent in enumerate(sentences):
            if i in matched_sentence_indices:
                continue
            if exclude_quotes and _is_quoted_with_citation(sent):
                continue
            norm_i = sent.lower().strip()
            if len(norm_i) < 30:
                continue
            for j in range(i):
                ratio = SequenceMatcher(None, norm_i, sentences[j].lower().strip()).ratio()
                if ratio >= 0.80:
                    repeated_count += 1
                    matched_sentence_indices.add(i)
                    counted_sentence_words[i] = len(sent.split())
                    matched_passages.append({
                        "text": sent,
                        "matching_text": sentences[j],
                        "similarity": round(ratio * 100, 1),
                        "source": f"Internal repetition (Sentence {j + 1})",
                        "source_url": None,
                        "location": f"Sentence {i + 1}",
                        "match_type": "internal_repeat",
                        "is_citation": False,
                        "recommended_action": "Remove redundancy or synthesize repeated point concisely.",
                    })
                    break

        # 4. Cited quotations & common academic phrases (annotated transparently)
        cited_quotations = 0
        common_phrases_count = 0
        missing_citation_candidates = 0
        for i, sent in enumerate(sentences):
            if _is_quoted_with_citation(sent):
                cited_quotations += 1
                if not exclude_quotes and i not in matched_sentence_indices:
                    matched_passages.append({
                        "text": sent,
                        "matching_text": None,
                        "similarity": 0.0,
                        "source": "Properly cited direct quotation (not plagiarism)",
                        "source_url": None,
                        "location": f"Sentence {i + 1}",
                        "match_type": "cited_quotation",
                        "is_citation": True,
                        "recommended_action": "Retain quotation marks and citation intact.",
                    })
                continue

            if not _has_citation(sent) and re.search(
                r"\b(research|studies)\s+(show|indicate|demonstrate|suggest)\b|\b\d+(?:\.\d+)?%\s+of\b",
                sent,
                re.IGNORECASE,
            ):
                missing_citation_candidates += 1

            for pattern in COMMON_ACADEMIC_PATTERNS:
                if re.search(pattern, sent.lower()):
                    common_phrases_count += 1
                    if not exclude_common_phrases and i not in matched_sentence_indices:
                        matched_passages.append({
                            "text": sent,
                            "matching_text": None,
                            "similarity": 0.0,
                            "source": "Common academic phrasing (not plagiarism)",
                            "source_url": None,
                            "location": f"Sentence {i + 1}",
                            "match_type": "common_phrase",
                            "is_citation": False,
                            "recommended_action": "Standard academic phrase; no rewrite required unless repetitive.",
                        })
                    break

        # 5. Repeated n-gram expressions (4-grams)
        repeated_phrases = self._find_repeated_ngrams(working_text, n=4)

        # Deduplicated matched word count so multiple sources never double-count the same sentence
        total_words = max(len(working_text.split()), 1)
        unique_matched_words = sum(counted_sentence_words.values()) + sum(counted_semantic_para_words.values())
        matched_text_pct = round(min((unique_matched_words / total_words) * 100, 100.0), 1)
        internal_ngram_overlap = self._calculate_internal_similarity(sentences) * 100
        similarity_score = round(min(max(matched_text_pct, internal_ngram_overlap * 0.6), 100.0), 1)

        matched_sources = []
        for s in source_stats.values():
            contrib = round(min((s["matched_words"] / total_words) * 100, 100.0), 1)
            matched_sources.append({
                "name": s["name"],
                "type": s["type"],
                "url": s["url"],
                "matched_passages": s["matched_passages"],
                "similarity_contribution": contrib,
            })
        matched_sources.sort(key=lambda x: x["similarity_contribution"], reverse=True)

        return {
            "similarity_score": similarity_score,
            "matched_text_percentage": matched_text_pct,
            "matched_sources": matched_sources,
            "matched_passages": matched_passages,
            "paragraph_scores": paragraph_scores,
            "repeated_phrases": repeated_phrases,
            "analysis_mode": "local",
            "is_demo": True,
            "disclaimer": (
                "Limited Local & Private-Corpus Overlap Check — compares internal structure, repeated phrases, "
                "and your own uploaded documents. This is NOT an internet-wide plagiarism scan. "
                "Indicative similarity bands (0–10% Low, 11–25% Moderate, 26–50% High, 51–100% Very High) "
                "are general visual guides, not universal academic misconduct thresholds."
            ),
            "stats": {
                "total_sentences": len(sentences),
                "total_paragraphs": len(paragraphs),
                "overlapping_passages": len([m for m in matched_passages if m["similarity"] > 0]),
                "repeated_passages": repeated_count,
                "common_phrases_detected": common_phrases_count,
                "cited_quotations": cited_quotations,
                "missing_citation_candidates": missing_citation_candidates,
                "unique_word_ratio": self._unique_word_ratio(working_text),
                "corpus_documents_compared": len(corpus_docs),
                "total_sources": len(matched_sources),
            },
        }

    def _split_sentences(self, text: str) -> List[str]:
        return split_academic_sentences(text)

    def _find_repeated_ngrams(self, text: str, n: int = 4) -> List[Dict[str, Any]]:
        words = re.findall(r"\b[a-zA-Z0-9'-]+\b", text.lower())
        if len(words) < n:
            return []
        grams = [" ".join(words[i : i + n]) for i in range(len(words) - n + 1)]
        counts = Counter(grams)
        return [
            {"phrase": phrase, "count": count}
            for phrase, count in counts.most_common(12)
            if count >= 2
        ]

    def _calculate_internal_similarity(self, sentences: List[str]) -> float:
        if len(sentences) < 3:
            return 0.0
        ngram_size = 3
        all_ngrams = []
        for sent in sentences:
            words = sent.lower().split()
            ngrams = [" ".join(words[i : i + ngram_size]) for i in range(len(words) - ngram_size + 1)]
            all_ngrams.extend(ngrams)
        if not all_ngrams:
            return 0.0
        counter = Counter(all_ngrams)
        repeated = sum(count - 1 for count in counter.values() if count > 1)
        return min(repeated / max(len(all_ngrams), 1), 1.0)

    def _unique_word_ratio(self, text: str) -> float:
        words = text.lower().split()
        if not words:
            return 1.0
        return round(len(set(words)) / len(words), 3)


class ExternalPlagiarismProvider(PlagiarismProvider):
    """Adapter for configured external plagiarism checking REST APIs with retry & rate-limit handling."""

    def __init__(self, api_key: str, api_url: str):
        self.api_key = api_key
        self.api_url = api_url

    def is_available(self) -> bool:
        return bool(self.api_key and self.api_url)

    async def check(
        self,
        text: str,
        corpus_docs: Optional[List[Dict[str, Any]]] = None,
        exclude_quotes: bool = False,
        exclude_references: bool = False,
        exclude_common_phrases: bool = True,
    ) -> Dict[str, Any]:
        import httpx

        payload = {
            "text": text,
            "options": {
                "exclude_quotes": exclude_quotes,
                "exclude_references": exclude_references,
                "exclude_common_phrases": exclude_common_phrases,
            },
        }
        last_error: Optional[Exception] = None
        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=60.0) as client:
                    response = await client.post(
                        self.api_url,
                        headers={"Authorization": f"Bearer {self.api_key}"},
                        json=payload,
                    )
                    if response.status_code == 429:
                        if attempt < 2:
                            await asyncio.sleep(2 ** attempt)
                            continue
                        raise RuntimeError("External plagiarism API rate limit exceeded. Please try again shortly.")
                    response.raise_for_status()
                    result = response.json()
                    score = float(result.get("similarity_score", 0.0))
                    raw_sources = result.get("sources", [])
                    raw_passages = result.get("passages", [])

                    sources = [
                        {
                            "name": s.get("name") or s.get("title") or "External Source",
                            "type": s.get("type", "external_web"),
                            "url": s.get("url") or s.get("source_url"),
                            "matched_passages": int(s.get("matched_passages", 1)),
                            "similarity_contribution": float(s.get("similarity_contribution", 0.0)),
                        }
                        for s in raw_sources
                    ]
                    passages = [
                        {
                            "text": p.get("text", ""),
                            "matching_text": p.get("matching_text"),
                            "similarity": float(p.get("similarity", 0.0)),
                            "source": p.get("source"),
                            "source_url": p.get("source_url") or p.get("url"),
                            "location": p.get("location"),
                            "match_type": p.get("match_type", "exact_match"),
                            "is_citation": bool(p.get("is_citation", False)),
                            "recommended_action": p.get(
                                "recommended_action",
                                "Review external source match and verify quotation or paraphrasing.",
                            ),
                        }
                        for p in raw_passages
                    ]

                    return {
                        "similarity_score": round(score, 1),
                        "matched_text_percentage": float(result.get("matched_text_percentage", score)),
                        "matched_sources": sources,
                        "matched_passages": passages,
                        "paragraph_scores": result.get("paragraph_scores", []),
                        "repeated_phrases": result.get("repeated_phrases", []),
                        "analysis_mode": "api",
                        "is_demo": False,
                        "disclaimer": (
                            "Similarity percentages reflect provider-matched text and may include properly cited quotations "
                            "or standard terminology. Indicative display bands are not universal misconduct thresholds."
                        ),
                        "stats": result.get(
                            "stats",
                            {
                                "overlapping_passages": len(passages),
                                "total_sources": len(sources),
                            },
                        ),
                    }
            except httpx.TimeoutException as exc:
                last_error = exc
                if attempt < 2:
                    await asyncio.sleep(1.5)
                    continue
                raise RuntimeError("External plagiarism API timed out. Please try again.")
            except httpx.HTTPStatusError as exc:
                raise RuntimeError(f"External plagiarism API error: HTTP {exc.response.status_code}")
            except RuntimeError:
                raise
            except Exception as exc:
                last_error = exc
                if attempt < 2:
                    await asyncio.sleep(1.0)
                    continue
                raise RuntimeError(f"External plagiarism check failed: {str(exc)}")
        raise RuntimeError(f"External plagiarism check failed: {str(last_error)}")


def get_similarity_category(score: float) -> Dict[str, Any]:
    """Categorize similarity score into indicative display bands."""
    if score <= 10:
        return {
            "label": "Low",
            "color": "#22c55e",
            "range": "0–10%",
            "description": "Low overlap band (indicative display category, not a universal academic rule).",
        }
    elif score <= 25:
        return {
            "label": "Moderate",
            "color": "#f59e0b",
            "range": "11–25%",
            "description": "Moderate overlap band — review matched passages and verify citations.",
        }
    elif score <= 50:
        return {
            "label": "High",
            "color": "#f97316",
            "range": "26–50%",
            "description": "High overlap band — paraphrase uncited matches and inspect shared sources.",
        }
    else:
        return {
            "label": "Very High",
            "color": "#ef4444",
            "range": "51–100%",
            "description": "Very high overlap band — extensive revision or attribution check recommended.",
        }


def get_provider(user_ai_consent: bool = True) -> PlagiarismProvider:
    """Return external provider if configured AND user consented; otherwise honest local provider."""
    from app.core.config import settings

    if settings.PLAGIARISM_API_KEY and settings.PLAGIARISM_API_URL and user_ai_consent:
        return ExternalPlagiarismProvider(
            api_key=settings.PLAGIARISM_API_KEY,
            api_url=settings.PLAGIARISM_API_URL,
        )
    return LocalPlagiarismProvider()
