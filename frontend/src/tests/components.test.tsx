import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  ExtractionQualityBanner,
  ModeHonestyBanner,
  SimilarityBadge,
} from '../components/ui/Badges';
import { DropzoneUploader } from '../components/ui/DropzoneUploader';
import { AdminRoute, ProtectedRoute } from '../components/layout/ProtectedRoute';
import RegisterPage from '../pages/RegisterPage';
import LoginPage from '../pages/LoginPage';
import * as AuthMod from '../context/AuthContext';

describe('Badges and Honesty Indicators', () => {
  it('renders correct similarity bands across thresholds', () => {
    const { rerender } = render(<SimilarityBadge score={6.4} />);
    expect(screen.getByText(/6.4% · Low Similarity/)).toBeInTheDocument();

    rerender(<SimilarityBadge score={18.0} />);
    expect(screen.getByText(/18.0% · Moderate Similarity/)).toBeInTheDocument();

    rerender(<SimilarityBadge score={37.5} />);
    expect(screen.getByText(/37.5% · High Similarity/)).toBeInTheDocument();

    rerender(<SimilarityBadge score={72.0} />);
    expect(screen.getByText(/72.0% · Very High Similarity/)).toBeInTheDocument();
  });

  it('distinguishes local demo mode from real external provider mode', () => {
    const { rerender } = render(<ModeHonestyBanner isDemo={true} mode="plagiarism" />);
    expect(screen.getByText(/Limited Local & Private-Corpus Check/i)).toBeInTheDocument();

    rerender(<ModeHonestyBanner isDemo={false} mode="plagiarism" />);
    expect(screen.getByText(/External Plagiarism Provider Connected/i)).toBeInTheDocument();
  });

  it('displays extraction warnings and OCR indicators when quality is degraded', () => {
    render(
      <ExtractionQualityBanner
        quality="warning"
        warnings={['1 page appears scanned.']}
        usedOcr={true}
      />,
    );
    expect(screen.getByText(/Extraction Quality: WARNING \(OCR Applied\)/)).toBeInTheDocument();
    expect(screen.getByText('1 page appears scanned.')).toBeInTheDocument();
  });
});

describe('Route Protection Guards', () => {
  it('redirects unauthenticated users to /login', () => {
    vi.spyOn(AuthMod, 'useAuth').mockReturnValue({
      user: null,
      publicConfig: null,
      isLoading: false,
      isAuthenticated: false,
      login: vi.fn(),
      register: vi.fn(),
      googleLogin: vi.fn(),
      logout: vi.fn(),
      refreshUser: vi.fn(),
      setUser: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
          </Route>
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Login Page')).toBeInTheDocument();
    expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();
  });

  it('blocks non-admin users from /admin', () => {
    vi.spyOn(AuthMod, 'useAuth').mockReturnValue({
      user: {
        id: 1,
        full_name: 'Student',
        email: 's@edu.org',
        profile_image: null,
        is_verified: true,
        is_active: true,
        role: 'user',
        plan: 'free',
        usage_count: 0,
        language: 'en',
        ai_processing_consent: true,
        retention_days: 365,
        created_at: '',
        updated_at: '',
      },
      publicConfig: null,
      isLoading: false,
      isAuthenticated: true,
      login: vi.fn(),
      register: vi.fn(),
      googleLogin: vi.fn(),
      logout: vi.fn(),
      refreshUser: vi.fn(),
      setUser: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route element={<AdminRoute />}>
            <Route path="/admin" element={<div>Admin Console</div>} />
          </Route>
          <Route path="/dashboard" element={<div>User Dashboard</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('User Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Admin Console')).not.toBeInTheDocument();
  });
});

describe('Auth & Upload UI Forms', () => {
  it('enforces strong password checklist & terms checkbox on RegisterPage', () => {
    vi.spyOn(AuthMod, 'useAuth').mockReturnValue({
      user: null,
      publicConfig: null,
      isLoading: false,
      isAuthenticated: false,
      login: vi.fn(),
      register: vi.fn(),
      googleLogin: vi.fn(),
      logout: vi.fn(),
      refreshUser: vi.fn(),
      setUser: vi.fn(),
    });

    render(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>,
    );

    const submitBtn = screen.getByRole('button', { name: /Create Account/i });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Dr. Test' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'dr@edu.org' } });
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'StrongPass1' } });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), { target: { value: 'StrongPass1' } });
    expect(submitBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(submitBtn).not.toBeDisabled();
  });

  it('toggles password visibility on LoginPage', () => {
    vi.spyOn(AuthMod, 'useAuth').mockReturnValue({
      user: null,
      publicConfig: null,
      isLoading: false,
      isAuthenticated: false,
      login: vi.fn(),
      register: vi.fn(),
      googleLogin: vi.fn(),
      logout: vi.fn(),
      refreshUser: vi.fn(),
      setUser: vi.fn(),
    });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    const pwInput = screen.getByLabelText(/^Password$/i) as HTMLInputElement;
    expect(pwInput.type).toBe('password');
    fireEvent.click(screen.getByLabelText(/Show password/i));
    expect(pwInput.type).toBe('text');
  });

  it('renders DropzoneUploader with 50 MB PDF/DOCX/TXT instructions', () => {
    render(<DropzoneUploader onDocumentReady={vi.fn()} />);
    expect(screen.getByText(/Supports PDF, DOCX, and TXT · Maximum 50 MB/i)).toBeInTheDocument();
  });
});
