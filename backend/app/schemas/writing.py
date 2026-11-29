"""AI writing assistant schemas."""
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, field_validator


class RewriteRequest(BaseModel):
    document_id: int
    text: Optional[str] = None
    mode: str = "academic"
    formality_level: int = 3
    sentence_complexity: int = 3
    vocabulary_level: int = 3
    conciseness: int = 3
    preserve_tone: bool = True

    @field_validator("mode")
    @classmethod
    def validate_mode(cls, v: str) -> str:
        valid = ["academic", "simple", "professional", "ieee", "journal", "thesis", "technical", "natural"]
        if v not in valid:
            raise ValueError(f"Mode must be one of: {', '.join(valid)}")
        return v


class ImprovePassageRequest(BaseModel):
    document_id: Optional[int] = None
    passage: str
    matching_passage: Optional[str] = None
    source_name: Optional[str] = None
    mode: str = "academic"
    preserve_citations: bool = True

    @field_validator("mode")
    @classmethod
    def validate_mode(cls, v: str) -> str:
        valid = ["academic", "simple", "professional", "ieee", "journal", "thesis", "technical", "natural"]
        if v not in valid:
            raise ValueError(f"Mode must be one of: {', '.join(valid)}")
        return v


class HumanizeRequest(BaseModel):
    text: str
    style: str = "natural"
    formality_level: int = 3
    sentence_complexity: int = 3
    vocabulary_level: int = 3
    conciseness: int = 3
    preserve_tone: bool = True

    @field_validator("style")
    @classmethod
    def validate_style(cls, v: str) -> str:
        valid = ["natural", "academic", "professional", "simple", "formal", "concise", "ieee", "journal", "thesis", "technical"]
        if v not in valid:
            raise ValueError(f"Style must be one of: {', '.join(valid)}")
        return v


class SaveVersionRequest(BaseModel):
    revised_text: str
    rewriting_mode: str = "manual"
    changes_summary: Optional[str] = None
    is_autosaved: bool = False


class RewriteResponse(BaseModel):
    id: Optional[int] = None
    original_text: str
    revised_text: str
    mode: str
    version_number: int
    changes_summary: Optional[str] = None
    is_demo: bool = False


class GrammarCheckRequest(BaseModel):
    text: str


class GrammarIssue(BaseModel):
    original: str
    suggestion: str
    rule: str
    position: int
    length: int


class GrammarCheckResponse(BaseModel):
    issues: List[GrammarIssue]
    corrected_text: str
    issue_count: int
    is_demo: bool = False


class WritingQualityResponse(BaseModel):
    readability_score: float
    grammar_score: float
    clarity_score: float
    vocabulary_score: float
    paragraph_flow_score: float
    repetition_score: float
    academic_tone_score: float
    structural_consistency_score: float
    vocabulary_diversity: float
    avg_sentence_length: float
    passive_voice_percentage: float
    overall_score: float
    grammar_issue_count: int
    repeated_phrase_count: int
    repeated_phrases: List[Dict[str, Any]]
    grammar_issues: List[GrammarIssue]
    suggestions: List[str]
    metric_explanations: Dict[str, str]
    word_count: int
    sentence_count: int
    paragraph_count: int
