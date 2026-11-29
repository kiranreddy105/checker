export interface PlanLimits {
  documents_per_month: number;
  max_words: number;
}

export interface User {
  id: number;
  full_name: string;
  email: string;
  profile_image: string | null;
  is_verified: boolean;
  is_active: boolean;
  role: 'user' | 'admin' | string;
  plan: 'free' | 'pro' | 'research' | string;
  usage_count: number;
  plan_limits?: PlanLimits | null;
  usage_reset_date?: string | null;
  language: 'en' | 'hi' | 'te' | string;
  email_preferences?: Record<string, boolean> | null;
  privacy_settings?: Record<string, boolean> | null;
  ai_processing_consent: boolean;
  retention_days: number;
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  csrf_token?: string;
  token_type: string;
  user: User;
}

export interface DocumentItem {
  id: number;
  user_id: number;
  document_name: string;
  file_type: 'pdf' | 'docx' | 'txt' | string;
  file_size: number;
  word_count: number;
  page_count: number;
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | string;
  processing_stage: string;
  processing_progress: number;
  processing_error?: string | null;
  extraction_quality: 'good' | 'warning' | 'poor' | string;
  extraction_warnings: string[];
  used_ocr: boolean;
  structure_metadata: {
    headings?: string[];
    heading_count?: number;
    equation_markers?: number;
    has_references_section?: boolean;
    table_count?: number;
    scanned_pages?: number;
  };
  uploaded_at: string;
  extracted_text?: string | null;
}

export interface MatchedSource {
  name: string;
  type: string;
  url?: string | null;
  matched_passages: number;
  similarity_contribution: number;
}

export interface MatchedPassage {
  text: string;
  matching_text?: string | null;
  similarity: number;
  source?: string | null;
  source_url?: string | null;
  location?: string | null;
  match_type:
    | 'exact_match'
    | 'partial_match'
    | 'semantic_similarity'
    | 'internal_repeat'
    | 'cited_quotation'
    | 'common_phrase'
    | string;
  is_citation: boolean;
  recommended_action?: string;
}

export interface GrammarIssue {
  original: string;
  suggestion: string;
  rule: string;
  position: number;
  length: number;
}

export interface WritingQuality {
  readability_score: number;
  grammar_score: number;
  clarity_score: number;
  vocabulary_score: number;
  paragraph_flow_score: number;
  repetition_score: number;
  academic_tone_score: number;
  structural_consistency_score: number;
  vocabulary_diversity: number;
  avg_sentence_length: number;
  passive_voice_percentage: number;
  overall_score: number;
  grammar_issue_count: number;
  repeated_phrase_count: number;
  repeated_phrases: Array<{ phrase: string; count: number }>;
  grammar_issues: GrammarIssue[];
  suggestions: string[];
  metric_explanations: Record<string, string>;
  word_count: number;
  sentence_count: number;
  paragraph_count: number;
}

export interface PlagiarismReport {
  id: number;
  document_id: number;
  document_name?: string;
  similarity_score: number;
  matched_sources: MatchedSource[];
  matched_passages: MatchedPassage[];
  report_data: {
    category?: {
      label: string;
      color: string;
      range?: string;
      description: string;
    };
    matched_text_percentage?: number;
    paragraph_scores?: Array<{
      paragraph_index: number;
      preview: string;
      similarity: number;
      source?: string | null;
    }>;
    repeated_phrases?: Array<{ phrase: string; count: number }>;
    stats?: Record<string, number>;
    disclaimer?: string;
    error?: string;
  };
  writing_quality_data?: WritingQuality | null;
  analysis_mode: string;
  is_demo: boolean;
  exclude_quotes: boolean;
  exclude_references: boolean;
  exclude_common_phrases: boolean;
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | string;
  processing_stage: string;
  processing_progress: number;
  created_at: string;
}

export interface PassageImprovement {
  original_passage: string;
  matching_passage?: string | null;
  source_name?: string | null;
  mode: string;
  suggested_rewrite: string;
  similarity_explanation: string;
  sentence_structure_notes: string;
  vocabulary_improvements: string[];
  citation_recommendation: string;
  is_demo: boolean;
}

export interface DocumentVersionSummary {
  id: number;
  document_id: number;
  version_number: number;
  rewriting_mode: string;
  changes_summary?: string | null;
  is_autosaved: boolean;
  word_count: number;
  created_at: string;
}

export interface DocumentVersionDetail extends DocumentVersionSummary {
  original_text: string;
  revised_text: string;
}

export interface DiffResponse {
  from_label: string;
  to_label: string;
  from_text: string;
  to_text: string;
  original_length: number;
  revised_length: number;
  diff: string[];
  word_diff: Array<{ type: 'equal' | 'insert' | 'delete'; text: string }>;
}

export interface CitationSuggestion {
  id: number;
  document_id: number;
  passage: string;
  reason?: string | null;
  suggested_citation?: string | null;
  citation_style: string;
  status: 'pending' | 'accepted' | 'rejected' | string;
  is_verified: boolean;
  created_at: string;
}

export interface CitationConsistency {
  in_text_citations: number[];
  reference_list: number[];
  cited_but_not_in_references: number[];
  in_references_but_not_cited: number[];
  apa_in_text_citations: string[];
  apa_missing_in_references: string[];
  extracted_dois: string[];
  has_references_section: boolean;
  has_issues: boolean;
  note: string;
}

export interface DashboardData {
  total_documents: number;
  total_words_analyzed: number;
  total_analyses: number;
  total_revisions: number;
  documents_improved: number;
  average_similarity: number;
  usage_count: number;
  plan: string;
  plan_limits: PlanLimits;
  remaining_documents: number;
  usage_reset_date?: string | null;
  recent_documents: Array<{
    id: number;
    document_name: string;
    file_type: string;
    word_count: number;
    processing_status: string;
    uploaded_at: string;
  }>;
  recent_reports: Array<{
    id: number;
    document_id: number;
    document_name: string;
    similarity_score: number;
    is_demo: boolean;
    processing_status: string;
    created_at: string;
  }>;
  recent_revisions: Array<{
    id: number;
    document_id: number;
    document_name: string;
    version_number: number;
    rewriting_mode: string;
    created_at: string;
  }>;
}

export interface ActivityItem {
  id: number;
  type: string;
  description: string;
  timestamp: string;
}

export interface PublicConfig {
  app_name: string;
  tagline: string;
  demo_mode: boolean;
  has_llm: boolean;
  has_google_oauth: boolean;
  google_client_id?: string | null;
  ocr_available: boolean;
  max_upload_size_mb: number;
  supported_formats: string[];
  supported_languages: string[];
  writing_modes: string[];
  humanize_styles: string[];
  citation_styles: string[];
  similarity_bands: Array<{ label: string; min: number; max: number; color: string }>;
  plans: Record<string, PlanLimits>;
  privacy_notice: string;
}
