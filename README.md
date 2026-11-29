# ScribeGuard AI — Plagiarism Checker & AI Writing Assistant

> **"Write Original. Verify Confidently."**

ScribeGuard AI is a full-stack academic originality, citation, and writing improvement platform built with React, TypeScript, Tailwind CSS, Three.js / React Three Fiber, FastAPI, SQLAlchemy, and Alembic.

---

## Key Capabilities

1. **Private User Accounts & Security**
   - Argon2id password hashing (with legacy bcrypt verification), JWT access + refresh tokens, `HttpOnly`/`SameSite` cookies, double-submit CSRF protection, rate limiting on authentication routes, email verification, and expiring password-reset tokens.
   - Strict per-user document and report ownership isolation, avatar upload, personal JSON data export, retention controls, and account deletion.

2. **Smart Document Processing (PDF, DOCX, TXT up to 50 MB)**
   - Validates both file extension and binary magic bytes (plus DOCX ZIP structure and TXT binary checks).
   - PyMuPDF block extraction preserving headings & structure, python-docx extraction including tables and footnotes, and optional Tesseract OCR fallback with honest extraction-quality warnings.

3. **Plagiarism & Similarity Detection**
   - Modular `PlagiarismProvider` interface supporting external API credentials (`PLAGIARISM_API_KEY`, `PLAGIARISM_API_URL`) and a clearly labeled **Demo / Local & Private-Corpus** engine when external keys are absent.
   - Detects exact matches, partial overlap, TF-IDF paragraph semantic similarity against the user's own uploaded documents, internal repetition, cited quotations, and common academic phrases.
   - Configurable exclusions (quotes, references, common phrases) and downloadable PDF/TXT/JSON reports.

4. **AI Plagiarism Improvement, Text Humanizer & Interactive Editor**
   - Targeted passage improvement in Academic, Simple, and Professional modes while protecting LaTeX equations (`$...$`), numbers, citations, and direct quotes.
   - Natural-language clarity refiner (6 core styles + IEEE, Journal, Thesis, Technical modes) focused on readability — never claiming AI-detector bypass.
   - Side-by-side Before & After editor with word-level diff highlights, Undo/Redo, Autosave, full version history & restore, and **PDF / DOCX / TXT export** with optional analysis summaries.

5. **8-Dimension Writing Quality & IEEE Citation Assistant**
   - Evaluates Grammar, Readability, Clarity, Vocabulary, Flow, Repetition, Academic Tone, and Structure with transparent scoring explanations kept strictly separate from plagiarism similarity %.
   - Citation Assistant detects uncited claims, audits IEEE `[N]` & APA `(Author, Year)` consistency against reference lists, verifies DOIs via Crossref, and formats citations without inventing missing metadata.

6. **Interactive 3D UI/UX & Multilingual Support**
   - React Three Fiber / Three.js 3D hero manuscript, scanning visualization, and dashboard similarity orb with automatic WebGL & `prefers-reduced-motion` 2D fallbacks.
   - Interface support for **English (`en`)**, **Hindi (`hi`)**, and **Telugu (`te`)**.

---

## Project Structure

```
scribeguard-ai/
├── backend/
│   ├── alembic/              # Database migrations
│   ├── app/
│   │   ├── api/              # Auth, Users, Documents, Plagiarism, Writing, Citations, Export, Dashboard, Admin
│   │   ├── core/             # Config, DB, Argon2/JWT/Cookies/CSRF Security, Logging, Rate Limiting, Email
│   │   ├── models/           # SQLAlchemy ORM models
│   │   ├── schemas/          # Pydantic v2 validation schemas
│   │   ├── services/         # Document extractor + OCR, Plagiarism engine, AI Writing & Citations
│   │   └── utils/            # PDF/DOCX/TXT export & word-diff utilities
│   ├── tests/                # Pytest integration & security tests
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/       # 3D scenes + fallbacks, Dropzone uploader, Route guards, Badges
│   │   ├── context/          # AuthContext & public config loader
│   │   ├── hooks/            # WebGL & reduced-motion detection
│   │   ├── i18n/             # English, Hindi, Telugu translations
│   │   ├── layouts/          # Responsive Sidebar & Dashboard layout
│   │   ├── pages/            # Landing, Auth, Dashboard, Checker, Humanizer, Assistant, Documents, Reports, Settings, Admin
│   │   ├── services/         # Typed Axios API client with CSRF & refresh handling
│   │   └── types/            # TypeScript domain models
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
├── docker-compose.yml
└── .env.example
```

---

## Local Development Setup

### 1. Configure Environment
Copy `.env.example` to `.env` (optional for default local SQLite + demo mode):
```bash
cp .env.example .env
```

### 2. Backend Setup (FastAPI + Alembic)
```bash
cd backend
pip install -r requirements.txt
python -m alembic upgrade head
uvicorn app.main:app --reload --port 8000
```
API Swagger docs are available at `http://localhost:8000/docs`.

### 3. Frontend Setup (React + Vite)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Docker Production Deployment

```bash
docker compose up --build -d
```
- Frontend served on `http://localhost:3000` (Nginx proxies `/api/*` to FastAPI backend)
- PostgreSQL 16 + Redis 7 provisioned automatically, running `alembic upgrade head` on backend startup.

---

## Running Automated Tests

### Backend Tests
```bash
cd backend
python -m pytest -v
```

### Frontend Lint, Component Tests & TypeScript Production Build
```bash
cd frontend
npm run lint
npm test
npm run build
```

---

## Privacy & Academic Integrity Notice

- Uploaded documents are stored privately per user outside public static directories.
- No private documents are used for AI model training without explicit opt-in consent.
- When `PLAGIARISM_API_KEY` or `LLM_API_KEY` are not configured, ScribeGuard AI operates transparently in clearly labeled Local/Demo Mode and never fabricates sources or similarity scores.
