import axios from 'axios';
import type {
  ActivityItem,
  CitationConsistency,
  CitationSuggestion,
  DashboardData,
  DiffResponse,
  DocumentItem,
  DocumentVersionDetail,
  DocumentVersionSummary,
  PassageImprovement,
  PlagiarismReport,
  PublicConfig,
  TokenResponse,
  User,
  WritingQuality,
} from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '';

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[2]) : null;
}

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

const TOKEN_STORAGE_KEY = 'sg_access_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null, remember = true) {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  if (token) {
    (remember ? localStorage : sessionStorage).setItem(TOKEN_STORAGE_KEY, token);
  }
}

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const csrf = getCookie('sg_csrf_token');
  if (csrf && config.method && !['get', 'head', 'options'].includes(config.method.toLowerCase())) {
    config.headers['X-CSRF-Token'] = csrf;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (
      err.response?.status === 401 &&
      original &&
      !original._retry &&
      !original.url?.includes('/api/auth/login') &&
      !original.url?.includes('/api/auth/refresh') &&
      !original.url?.includes('/api/auth/register')
    ) {
      original._retry = true;
      if (!refreshPromise) {
        refreshPromise = api
          .post<TokenResponse>('/api/auth/refresh', {})
          .then((refRes) => {
            const remember = Boolean(localStorage.getItem(TOKEN_STORAGE_KEY));
            setStoredToken(refRes.data.access_token, remember);
            return refRes.data.access_token;
          })
          .catch(() => {
            setStoredToken(null);
            return null;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }
      const newToken = await refreshPromise;
      if (newToken) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      }
    }
    return Promise.reject(err);
  },
);

export const configApi = {
  getPublicConfig: () => api.get<PublicConfig>('/api/config/public').then((r) => r.data),
  getHealth: () => api.get('/api/health').then((r) => r.data),
};

export const authApi = {
  register: (data: {
    full_name: string;
    email: string;
    password: string;
    confirm_password: string;
    accept_terms: boolean;
  }) => api.post<TokenResponse>('/api/auth/register', data).then((r) => r.data),
  login: (data: { email: string; password: string; remember_me: boolean }) =>
    api.post<TokenResponse>('/api/auth/login', data).then((r) => r.data),
  logout: () => api.post('/api/auth/logout').then((r) => r.data),
  me: () => api.get<User>('/api/auth/me').then((r) => r.data),
  verifyEmail: (token: string) => api.post('/api/auth/verify-email', { token }).then((r) => r.data),
  resendVerification: () => api.post('/api/auth/resend-verification').then((r) => r.data),
  forgotPassword: (email: string) => api.post('/api/auth/forgot-password', { email }).then((r) => r.data),
  resetPassword: (data: { token: string; new_password: string; confirm_password: string }) =>
    api.post('/api/auth/reset-password', data).then((r) => r.data),
  googleOAuth: (id_token: string, remember_me = false) =>
    api.post<TokenResponse>('/api/auth/oauth/google', { id_token, remember_me }).then((r) => r.data),
};

export const usersApi = {
  getProfile: () => api.get<User>('/api/users/profile').then((r) => r.data),
  updateProfile: (data: {
    full_name?: string;
    language?: string;
    email_preferences?: Record<string, boolean>;
    privacy_settings?: Record<string, boolean>;
    ai_processing_consent?: boolean;
    retention_days?: number;
  }) => api.put<User>('/api/users/profile', data).then((r) => r.data),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<User>('/api/users/profile/avatar', form).then((r) => r.data);
  },
  changePassword: (data: {
    current_password: string;
    new_password: string;
    confirm_new_password: string;
  }) => api.put('/api/users/change-password', data).then((r) => r.data),
  deleteAccount: () => api.delete('/api/users/account').then((r) => r.data),
  getDashboard: () => api.get<DashboardData>('/api/users/dashboard').then((r) => r.data),
  getActivity: () => api.get<ActivityItem[]>('/api/users/activity').then((r) => r.data),
  exportPersonalData: () => api.get('/api/users/export-data', { responseType: 'blob' }),
};

export const documentsApi = {
  upload: (file: File, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append('file', file);
    return api
      .post<DocumentItem>('/api/documents/upload', form, {
        onUploadProgress: (evt) => {
          if (onProgress && evt.total) {
            onProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      })
      .then((r) => r.data);
  },
  list: (params?: { page?: number; per_page?: number; search?: string; file_type?: string; status?: string }) =>
    api
      .get<{ documents: DocumentItem[]; total: number; page: number; per_page: number }>('/api/documents', { params })
      .then((r) => r.data),
  get: (id: number) => api.get<DocumentItem>(`/api/documents/${id}`).then((r) => r.data),
  rename: (id: number, document_name: string) =>
    api.put<DocumentItem>(`/api/documents/${id}`, { document_name }).then((r) => r.data),
  delete: (id: number) => api.delete(`/api/documents/${id}`).then((r) => r.data),
  getStatus: (id: number) =>
    api
      .get<{
        id: number;
        status: string;
        stage: string;
        progress: number;
        error?: string | null;
        word_count: number;
        page_count: number;
        extraction_quality: string;
        extraction_warnings: string[];
        used_ocr: boolean;
      }>(`/api/documents/${id}/status`)
      .then((r) => r.data),
};

export const plagiarismApi = {
  analyze: (data: {
    document_id: number;
    exclude_quotes?: boolean;
    exclude_references?: boolean;
    exclude_common_phrases?: boolean;
  }) => api.post<PlagiarismReport>('/api/plagiarism/analyze', data).then((r) => r.data),
  listReports: (params?: { sort_by?: string; search?: string }) =>
    api.get<PlagiarismReport[]>('/api/plagiarism/reports', { params }).then((r) => r.data),
  getReport: (id: number) => api.get<PlagiarismReport>(`/api/plagiarism/reports/${id}`).then((r) => r.data),
  deleteReport: (id: number) => api.delete(`/api/plagiarism/reports/${id}`).then((r) => r.data),
  getStatus: (id: number) =>
    api
      .get<{
        id: number;
        status: string;
        stage: string;
        progress: number;
        similarity_score: number | null;
        error?: string | null;
      }>(`/api/plagiarism/reports/${id}/status`)
      .then((r) => r.data),
  downloadReport: (id: number, format: 'pdf' | 'json' | 'txt' = 'pdf') =>
    api.get(`/api/plagiarism/reports/${id}/download`, { params: { format }, responseType: 'blob' }),
};

export const writingApi = {
  rewrite: (data: {
    document_id: number;
    text?: string;
    mode: string;
    formality_level?: number;
    sentence_complexity?: number;
    vocabulary_level?: number;
    conciseness?: number;
    preserve_tone?: boolean;
  }) => api.post('/api/writing/rewrite', data).then((r) => r.data),
  improvePassage: (data: {
    document_id?: number;
    passage: string;
    matching_passage?: string | null;
    source_name?: string | null;
    mode: string;
    preserve_citations?: boolean;
  }) => api.post<PassageImprovement>('/api/writing/improve-passage', data).then((r) => r.data),
  humanize: (data: {
    text: string;
    style: string;
    formality_level?: number;
    sentence_complexity?: number;
    vocabulary_level?: number;
    conciseness?: number;
    preserve_tone?: boolean;
  }) => api.post('/api/writing/humanize', data).then((r) => r.data),
  grammarCheck: (text: string) => api.post('/api/writing/grammar-check', { text }).then((r) => r.data),
  qualityAnalysis: (text: string) =>
    api.post<WritingQuality>('/api/writing/quality-analysis', { text }).then((r) => r.data),
  listVersions: (documentId: number) =>
    api.get<DocumentVersionSummary[]>(`/api/writing/versions/${documentId}`).then((r) => r.data),
  getVersion: (documentId: number, versionId: number) =>
    api.get<DocumentVersionDetail>(`/api/writing/versions/${documentId}/${versionId}`).then((r) => r.data),
  saveVersion: (
    documentId: number,
    data: { revised_text: string; rewriting_mode?: string; changes_summary?: string; is_autosaved?: boolean },
  ) => api.post<DocumentVersionSummary>(`/api/writing/versions/${documentId}`, data).then((r) => r.data),
  restoreVersion: (documentId: number, versionId: number) =>
    api.post<DocumentVersionDetail>(`/api/writing/versions/${documentId}/${versionId}/restore`).then((r) => r.data),
};

export const citationsApi = {
  analyze: (document_id: number, citation_style: string) =>
    api.post<CitationSuggestion[]>('/api/citations/analyze', { document_id, citation_style }).then((r) => r.data),
  listForDocument: (documentId: number) =>
    api.get<CitationSuggestion[]>(`/api/citations/document/${documentId}`).then((r) => r.data),
  updateStatus: (suggestionId: number, status: 'accepted' | 'rejected' | 'pending') =>
    api.put(`/api/citations/suggestions/${suggestionId}`, { status }).then((r) => r.data),
  checkConsistency: (documentId: number) =>
    api.get<CitationConsistency>(`/api/citations/consistency/${documentId}`).then((r) => r.data),
  formatCitation: (data: {
    style: string;
    author?: string;
    title?: string;
    journal?: string;
    volume?: string;
    issue?: string;
    pages?: string;
    year?: string;
    doi?: string;
    number?: string;
  }) => api.post('/api/citations/format', data).then((r) => r.data),
  verifyDoi: (doi: string, style = 'ieee') =>
    api.post('/api/citations/verify-doi', { doi, style }).then((r) => r.data),
};

export const exportApi = {
  downloadDocument: (
    documentId: number,
    format: 'pdf' | 'docx' | 'txt',
    versionId?: number,
    includeSummary = false,
  ) =>
    api.get(`/api/export/document/${documentId}`, {
      params: { format, version_id: versionId, include_summary: includeSummary },
      responseType: 'blob',
    }),
  getDiff: (documentId: number, params: { version_id?: number; from_version_id?: number; to_version_id?: number }) =>
    api.get<DiffResponse>(`/api/export/diff/${documentId}`, { params }).then((r) => r.data),
};

export const adminApi = {
  getStats: () => api.get('/api/admin/stats').then((r) => r.data),
  listUsers: (params?: { page?: number; per_page?: number; search?: string }) =>
    api.get('/api/admin/users', { params }).then((r) => r.data),
  suspendUser: (userId: number) => api.put(`/api/admin/users/${userId}/suspend`).then((r) => r.data),
  activateUser: (userId: number) => api.put(`/api/admin/users/${userId}/activate`).then((r) => r.data),
  updatePlan: (userId: number, plan: 'free' | 'pro' | 'research') =>
    api.put(`/api/admin/users/${userId}/plan`, null, { params: { plan } }).then((r) => r.data),
  updateLimits: (userId: number, custom_doc_limit: number, reset_usage = false) =>
    api
      .put(`/api/admin/users/${userId}/limits`, null, { params: { custom_doc_limit, reset_usage } })
      .then((r) => r.data),
  getAuditLogs: () => api.get('/api/admin/audit-logs').then((r) => r.data),
};

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
