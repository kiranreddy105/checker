import { useState, type Dispatch, type SetStateAction } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ProtectedRoute } from '../components/layout/ProtectedRoute';
import * as AuthMod from '../context/AuthContext';
import SettingsPage from '../pages/SettingsPage';
import WritingAssistantPage from '../pages/WritingAssistantPage';
import {
  authApi,
  citationsApi,
  documentsApi,
  getStoredToken,
  plagiarismApi,
  setStoredToken,
  usersApi,
  writingApi,
} from '../services/api';
import type { DocumentItem, User, WritingQuality } from '../types';
import { hasPassageInDraft, insertCitationInDraft, replacePassageInDraft } from '../utils/formatters';

const MOCK_USER: User = {
  id: 7,
  full_name: 'Dr. Scholar',
  email: 'scholar@university.edu',
  profile_image: null,
  is_verified: true,
  is_active: true,
  role: 'user',
  plan: 'free',
  usage_count: 1,
  plan_limits: { documents_per_month: 5, max_words: 5000 },
  language: 'en',
  ai_processing_consent: true,
  retention_days: 365,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const MOCK_QUALITY: WritingQuality = {
  readability_score: 82,
  grammar_score: 94,
  clarity_score: 85,
  vocabulary_score: 80,
  paragraph_flow_score: 79,
  repetition_score: 90,
  academic_tone_score: 88,
  structural_consistency_score: 84,
  vocabulary_diversity: 0.72,
  avg_sentence_length: 14,
  passive_voice_percentage: 8,
  overall_score: 86,
  grammar_issue_count: 0,
  repeated_phrase_count: 0,
  repeated_phrases: [],
  grammar_issues: [],
  suggestions: ['Well structured draft.'],
  metric_explanations: { grammar: 'Checked spacing and articles.' },
  word_count: 12,
  sentence_count: 1,
  paragraph_count: 1,
};

describe('Passage replacement utilities', () => {
  it('supports exact and whitespace-tolerant matching while preserving math tokens', () => {
    const draft = 'Alpha line one.\n  Beta line   two with $E=mc^2$.\n\nClosing paragraph.';
    const targetWithSingleSpaces = 'Alpha line one. Beta line two with $E=mc^2$.';

    expect(hasPassageInDraft(draft, targetWithSingleSpaces)).toBe(true);
    const updated = replacePassageInDraft(draft, targetWithSingleSpaces, 'Rewritten $100 equation $E=mc^2$.');
    expect(updated).toBe('Rewritten $100 equation $E=mc^2$.\n\nClosing paragraph.');

    expect(hasPassageInDraft(draft, 'Completely modified non-matching sentence here.')).toBe(false);
    expect(replacePassageInDraft(draft, 'Missing phrase target here', 'Appended')).toBe(`${draft}\n\nAppended`);
  });

  it('inserts citations tolerating whitespace differences and preserving math dollar tokens', () => {
    const draft = 'Results show $E=mc^2$\n  achieves $100 precision.\n\nNext paragraph.';
    const res = insertCitationInDraft(
      draft,
      'Results show $E=mc^2$ achieves $100 precision.',
      '[1]',
    );
    expect(res.inserted).toBe(true);
    expect(res.updated).toBe('Results show $E=mc^2$\n  achieves $100 precision [1].\n\nNext paragraph.');

    const missing = insertCitationInDraft(draft, 'Non-existent passage text here.', '[2]');
    expect(missing.inserted).toBe(false);
    expect(missing.updated).toBe(draft);
  });
});

describe('SettingsPage account deletion session cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setStoredToken(null);
  });

  it('clears local token and user without calling authApi.logout or triggering 401 refresh', async () => {
    setStoredToken('live-access-token', true);
    const deleteSpy = vi.spyOn(usersApi, 'deleteAccount').mockResolvedValue({ message: 'Account deleted successfully' });
    const apiLogoutSpy = vi.spyOn(authApi, 'logout').mockResolvedValue({});
    const contextLogoutSpy = vi.fn();

    function StatefulHarness() {
      const [currentUser, setCurrentUser] = useState<User | null>(MOCK_USER);
      vi.spyOn(AuthMod, 'useAuth').mockReturnValue({
        user: currentUser,
        publicConfig: null,
        isLoading: false,
        isAuthenticated: Boolean(currentUser),
        login: vi.fn(),
        register: vi.fn(),
        googleLogin: vi.fn(),
        logout: contextLogoutSpy,
        refreshUser: vi.fn(),
        setUser: setCurrentUser,
      });

      return (
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/" element={<div>Landing Home</div>} />
            <Route path="/login" element={<div>Login Page</div>} />
            <Route element={<ProtectedRoute />}>
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      );
    }

    render(<StatefulHarness />);

    fireEvent.click(screen.getByRole('button', { name: /Privacy & Data/i }));
    fireEvent.change(screen.getByPlaceholderText('Type DELETE'), { target: { value: 'DELETE' } });
    fireEvent.click(screen.getByRole('button', { name: /Delete Account Permanently/i }));

    await waitFor(() => {
      expect(screen.getByText('Landing Home')).toBeInTheDocument();
    });
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(apiLogoutSpy).not.toHaveBeenCalled();
    expect(contextLogoutSpy).not.toHaveBeenCalled();
    expect(getStoredToken()).toBeNull();
  });

  it('prevents duplicate account deletion clicks while in flight and resets edited language after save', async () => {
    let resolveDelete!: (val: { message: string }) => void;
    const deleteSpy = vi.spyOn(usersApi, 'deleteAccount').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        }),
    );
    const updateSpy = vi.spyOn(usersApi, 'updateProfile').mockResolvedValue({
      ...MOCK_USER,
      language: 'hi',
    });

    let externalSetUser!: Dispatch<SetStateAction<User | null>>;
    function PrefsHarness() {
      const [currentUser, setCurrentUser] = useState<User | null>(MOCK_USER);
      externalSetUser = setCurrentUser;
      vi.spyOn(AuthMod, 'useAuth').mockReturnValue({
        user: currentUser,
        publicConfig: null,
        isLoading: false,
        isAuthenticated: Boolean(currentUser),
        login: vi.fn(),
        register: vi.fn(),
        googleLogin: vi.fn(),
        logout: vi.fn(),
        refreshUser: vi.fn(),
        setUser: setCurrentUser,
      });

      return (
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/" element={<div>Landing Home</div>} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      );
    }

    render(<PrefsHarness />);

    fireEvent.click(screen.getByRole('button', { name: /Language & Email/i }));
    const langSelect = screen.getByRole('combobox') as HTMLSelectElement;
    fireEvent.change(langSelect, { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Preferences/i }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));

    // External user language update (e.g. sidebar switch) should immediately reflect now that editedLanguage was cleared
    act(() => {
      externalSetUser((prev) => (prev ? { ...prev, language: 'te' } : prev));
    });
    expect(langSelect.value).toBe('te');

    fireEvent.click(screen.getByRole('button', { name: /Privacy & Data/i }));
    fireEvent.change(screen.getByPlaceholderText('Type DELETE'), { target: { value: 'DELETE' } });
    const delBtn = screen.getByRole('button', { name: /Delete Account Permanently/i });
    fireEvent.click(delBtn);
    fireEvent.click(delBtn);
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Deleting Account/i })).toBeDisabled();

    await act(async () => {
      resolveDelete({ message: 'Account deleted successfully' });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByText('Landing Home')).toBeInTheDocument();
    });
  });
});

describe('WritingAssistantPage regressions', () => {
  const docFixture: DocumentItem = {
    id: 11,
    user_id: 7,
    document_name: 'thesis.txt',
    file_type: 'txt',
    file_size: 256,
    word_count: 14,
    page_count: 1,
    processing_status: 'completed',
    processing_stage: 'completed',
    processing_progress: 100,
    extraction_quality: 'good',
    extraction_warnings: [],
    used_ocr: false,
    structure_metadata: {},
    uploaded_at: '2026-01-01T00:00:00Z',
    extracted_text: 'a apple is bad grammar.\nSecond line of matched claim.\n\nOther independent text.',
  };

  beforeEach(() => {
    vi.spyOn(documentsApi, 'list').mockResolvedValue({
      documents: [docFixture],
      total: 1,
      page: 1,
      per_page: 40,
    });
    vi.spyOn(documentsApi, 'get').mockResolvedValue(docFixture);
    vi.spyOn(citationsApi, 'listForDocument').mockResolvedValue([]);
    vi.spyOn(citationsApi, 'checkConsistency').mockResolvedValue({
      in_text_citations: [],
      reference_list: [],
      cited_but_not_in_references: [],
      in_references_but_not_cited: [],
      apa_in_text_citations: [],
      apa_missing_in_references: [],
      extracted_dois: [],
      has_references_section: false,
      has_issues: false,
      note: 'No issues',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('evaluates quality using corrected_text immediately after applyGrammarFix', async () => {
    vi.spyOn(writingApi, 'listVersions').mockResolvedValue([]);
    vi.spyOn(plagiarismApi, 'listReports').mockResolvedValue([]);
    vi.spyOn(writingApi, 'grammarCheck').mockResolvedValue({
      corrected_text: 'An apple is fixed grammar.\nSecond line of matched claim.\n\nOther independent text.',
      issues: [{ original: 'a apple', suggestion: 'an apple', rule: 'article', position: 0, length: 7 }],
    });
    const qualitySpy = vi.spyOn(writingApi, 'qualityAnalysis').mockResolvedValue(MOCK_QUALITY);

    render(
      <MemoryRouter>
        <WritingAssistantPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByRole('textbox')[1]).toHaveValue(docFixture.extracted_text!);
    });

    fireEvent.click(screen.getByRole('button', { name: /8-Dimension Writing Quality/i }));
    await waitFor(() => {
      expect(qualitySpy).toHaveBeenCalledWith(docFixture.extracted_text);
    });

    qualitySpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Fix Detected Grammar Issues/i }));

    await waitFor(() => {
      expect(qualitySpy).toHaveBeenCalledWith(
        'An apple is fixed grammar.\nSecond line of matched claim.\n\nOther independent text.',
      );
    });
  });

  it('replaces matched passage tolerating whitespace differences and rejects truly modified passages', async () => {
    vi.spyOn(writingApi, 'listVersions').mockResolvedValue([]);
    vi.spyOn(plagiarismApi, 'listReports').mockResolvedValue([
      {
        id: 50,
        document_id: 11,
        similarity_score: 35,
        matched_sources: [],
        matched_passages: [
          {
            text: 'a apple is bad grammar. Second line of matched claim.',
            similarity: 88,
            match_type: 'exact_match',
            is_citation: false,
            location: 'Sentence 1',
            source: 'Source Paper',
            recommended_action: 'Paraphrase.',
          },
        ],
        report_data: {},
        analysis_mode: 'local',
        is_demo: true,
        exclude_quotes: false,
        exclude_references: false,
        exclude_common_phrases: true,
        processing_status: 'completed',
        processing_stage: 'completed',
        processing_progress: 100,
        created_at: '2026-01-01T00:00:00Z',
      },
    ]);
    const improveSpy = vi.spyOn(writingApi, 'improvePassage').mockResolvedValue({
      original_passage: 'a apple is bad grammar. Second line of matched claim.',
      mode: 'ieee',
      suggested_rewrite: 'Clean original paraphrase.',
      similarity_explanation: 'Rewritten.',
      sentence_structure_notes: 'Improved.',
      vocabulary_improvements: [],
      citation_recommendation: 'None',
      is_demo: true,
    });
    const saveSpy = vi.spyOn(writingApi, 'saveVersion').mockResolvedValue({
      id: 99,
      document_id: 11,
      version_number: 1,
      rewriting_mode: 'ieee',
      is_autosaved: false,
      word_count: 6,
      created_at: '2026-01-01T00:00:00Z',
    });

    render(
      <MemoryRouter>
        <WritingAssistantPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Inspect & Rewrite/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Inspect & Rewrite/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rewrite & Replace/i }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        11,
        expect.objectContaining({
          revised_text: 'Clean original paraphrase.\n\nOther independent text.',
        }),
      );
    });
    expect(improveSpy).toHaveBeenCalledTimes(1);

    // Clicking again after passage is replaced should not call improvePassage or saveVersion
    improveSpy.mockClear();
    saveSpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Inspect & Rewrite/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rewrite & Replace/i }));
    expect(improveSpy).not.toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('cancels pending autosave, pushes undo history, and marks saved when selecting a version', async () => {
    const v1Summary = {
      id: 101,
      document_id: 11,
      version_number: 1,
      rewriting_mode: 'academic',
      is_autosaved: false,
      word_count: 4,
      created_at: '2026-01-01T00:00:00Z',
    };
    const v2Summary = {
      id: 102,
      document_id: 11,
      version_number: 2,
      rewriting_mode: 'ieee',
      is_autosaved: false,
      word_count: 5,
      created_at: '2026-01-02T00:00:00Z',
    };

    vi.spyOn(writingApi, 'listVersions').mockResolvedValue([v2Summary, v1Summary]);
    vi.spyOn(writingApi, 'getVersion').mockImplementation(async (_docId, verId) => ({
      ...(verId === 101 ? v1Summary : v2Summary),
      original_text: docFixture.extracted_text!,
      revised_text: verId === 101 ? 'Version one saved text' : 'Version two saved text',
    }));
    vi.spyOn(plagiarismApi, 'listReports').mockResolvedValue([]);
    const saveSpy = vi.spyOn(writingApi, 'saveVersion').mockResolvedValue({
      id: 103,
      document_id: 11,
      version_number: 3,
      rewriting_mode: 'manual',
      is_autosaved: true,
      word_count: 3,
      created_at: '2026-01-03T00:00:00Z',
    });

    render(
      <MemoryRouter>
        <WritingAssistantPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByRole('textbox')[1]).toHaveValue('Version two saved text');
    });

    vi.useFakeTimers();

    const editable = screen.getAllByRole('textbox')[1];
    fireEvent.change(editable, { target: { value: 'Unsaved local draft edit' } });
    expect(screen.getByText(/● Unsaved/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /v1 · academic/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getAllByRole('textbox')[1]).toHaveValue('Version one saved text');
    expect(screen.getByText(/✓ Saved/)).toBeInTheDocument();

    // Pending autosave timer from before version click must NOT fire
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(saveSpy).not.toHaveBeenCalled();

    // Undo button should restore the unsaved local draft edit pushed onto undoStack and mark Unsaved
    const undoBtn = screen.getByTitle('Undo');
    expect(undoBtn).not.toBeDisabled();
    fireEvent.click(undoBtn);
    expect(screen.getAllByRole('textbox')[1]).toHaveValue('Unsaved local draft edit');
    expect(screen.getByText(/● Unsaved/)).toBeInTheDocument();
  });

  it('cancels stale autosave timer on paragraph AI rewrite and on immediate Undo', async () => {
    vi.spyOn(writingApi, 'listVersions').mockResolvedValue([]);
    vi.spyOn(plagiarismApi, 'listReports').mockResolvedValue([]);
    vi.spyOn(writingApi, 'improvePassage').mockResolvedValue({
      original_passage: 'Typed paragraph one.',
      mode: 'ieee',
      suggested_rewrite: 'AI refined paragraph one.',
      similarity_explanation: 'Refined.',
      sentence_structure_notes: 'Improved.',
      vocabulary_improvements: [],
      citation_recommendation: 'None',
      is_demo: true,
    });
    const saveSpy = vi.spyOn(writingApi, 'saveVersion').mockResolvedValue({
      id: 201,
      document_id: 11,
      version_number: 1,
      rewriting_mode: 'ieee',
      is_autosaved: false,
      word_count: 4,
      created_at: '2026-01-01T00:00:00Z',
    });

    render(
      <MemoryRouter>
        <WritingAssistantPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByRole('textbox')[1]).toHaveValue(docFixture.extracted_text!);
    });

    vi.useFakeTimers();

    const editable = screen.getAllByRole('textbox')[1] as HTMLTextAreaElement;
    fireEvent.change(editable, { target: { value: 'Typed paragraph one.\n\nSecond paragraph.' } });
    editable.setSelectionRange(0, 5);

    fireEvent.change(screen.getByLabelText('Rewrite scope'), { target: { value: 'paragraph' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /AI Rewrite Paragraph/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy).toHaveBeenCalledWith(
      11,
      expect.objectContaining({
        revised_text: 'AI refined paragraph one.\n\nSecond paragraph.',
        is_autosaved: false,
      }),
    );

    // Advance past 1800ms autosave delay: stale typed text must NOT overwrite the rewrite
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Type typo and immediately Undo before timer fires: typo must NOT be autosaved
    saveSpy.mockClear();
    fireEvent.change(editable, { target: { value: 'Typo edit that should be undone' } });
    fireEvent.click(screen.getByTitle('Undo'));
    expect(editable).toHaveValue('AI refined paragraph one.\n\nSecond paragraph.');

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await Promise.resolve();
    });
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy).toHaveBeenCalledWith(
      11,
      expect.objectContaining({
        revised_text: 'AI refined paragraph one.\n\nSecond paragraph.',
        is_autosaved: true,
      }),
    );
  });
});
