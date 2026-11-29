import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  FileCode2,
  FileSearch,
  FileText,
  GitCompare,
  Lock,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { InteractiveHero3D } from '../components/three/Lazy3D';
import { useAuth } from '../context/AuthContext';
import { useReducedMotion } from '../hooks/useReducedMotion';

gsap.registerPlugin(ScrollTrigger);
const CURRENT_YEAR = new Date().getFullYear();

export default function LandingPage() {
  const { isAuthenticated } = useAuth();
  const reduced = useReducedMotion();
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced || !pageRef.current) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('.scroll-section').forEach((section) => {
        gsap.from(section, {
          y: 28,
          opacity: 0,
          duration: 0.6,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: section,
            start: 'top 86%',
            once: true,
          },
        });
      });
      gsap.from('.workflow-step', {
        y: 22,
        opacity: 0,
        duration: 0.5,
        stagger: 0.1,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: '#how-it-works',
          start: 'top 84%',
          once: true,
        },
      });
    }, pageRef);
    return () => ctx.revert();
  }, [reduced]);

  const features = [
    {
      icon: FileSearch,
      title: 'Source-Level Similarity Analysis',
      desc: 'Detect exact, partial, semantic, and repeated overlaps while distinguishing properly cited quotations and standard academic phrases.',
    },
    {
      icon: Sparkles,
      title: 'AI Plagiarism Passage Improvement',
      desc: 'Refine flagged passages across Academic, Simple, and Professional modes while keeping equations, numbers, and citations intact.',
    },
    {
      icon: BookOpenCheck,
      title: 'IEEE & APA Citation Assistant',
      desc: 'Identify uncited claims, check in-text vs bibliography consistency, verify DOIs via Crossref, and format citations without fabricated sources.',
    },
    {
      icon: GitCompare,
      title: 'Before & After Version Control',
      desc: 'Edit side-by-side with word-level diffs, accept or reject suggestions, undo/redo, restore prior versions, and never overwrite originals.',
    },
    {
      icon: FileCode2,
      title: '8-Dimension Writing Quality Score',
      desc: 'Evaluate grammar, readability, clarity, vocabulary, paragraph flow, repetition, and academic tone completely separate from similarity %.',
    },
    {
      icon: Lock,
      title: 'Private Academic Storage',
      desc: 'Encrypted documents isolated per account with user-controlled deletion, data retention, personal data export, and explicit AI consent.',
    },
  ];

  const steps = [
    { num: '01', title: 'Upload Document', desc: 'Drop PDF, DOCX, or TXT up to 50 MB with structure & OCR extraction.' },
    { num: '02', title: 'Verify Originality', desc: 'Inspect paragraph & sentence similarity bands, sources, and citations.' },
    { num: '03', title: 'Refine & Cite', desc: 'Rewrite flagged passages, polish clarity, and resolve missing references.' },
    { num: '04', title: 'Compare & Export', desc: 'Review word diffs across versions and download formatted PDF, DOCX, or TXT.' },
  ];

  return (
    <div ref={pageRef} className="min-h-screen bg-[#070b1e] text-slate-100 overflow-x-hidden">
      {/* Navbar */}
      <header className="sticky top-0 z-40 border-b border-purple-500/20 bg-[#070b1e]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-600 to-blue-500 flex items-center justify-center shadow-lg shadow-purple-500/30">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <span className="font-extrabold text-lg tracking-tight">
              ScribeGuard <span className="text-blue-400">AI</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300">
            <a href="#features" className="hover:text-white transition">Features</a>
            <a href="#how-it-works" className="hover:text-white transition">How It Works</a>
            <a href="#formats" className="hover:text-white transition">Supported Formats</a>
            <a href="#privacy" className="hover:text-white transition">Privacy</a>
          </nav>

          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link to="/dashboard" className="btn-primary !py-2 !px-4 !text-sm">
                Open Workspace
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn-secondary !py-2 !px-4 !text-sm">
                  Log In
                </Link>
                <Link to="/register" className="btn-primary !py-2 !px-4 !text-sm">
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-20 lg:pt-20 lg:pb-24">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-12 items-center">
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
            className="space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-purple-500/15 border border-purple-400/30 text-xs font-semibold text-purple-200">
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              Academic Originality & AI Writing Assistant
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.1]">
              <span className="gradient-text">Write Original.</span>
              <br />
              Verify Confidently.
            </h1>

            <p className="text-base sm:text-lg text-slate-300 max-w-xl leading-relaxed">
              Analyze IEEE papers, theses, and research manuscripts for text overlap, improve flagged
              passages without altering equations or data, and verify citations in one private academic platform.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <Link to={isAuthenticated ? '/checker' : '/register'} className="btn-primary !px-6 !py-3 !text-base">
                {isAuthenticated ? 'Go to Plagiarism Checker' : 'Start Free Verification'}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/login" className="btn-secondary !px-6 !py-3 !text-base">
                {isAuthenticated ? 'Open Dashboard' : 'Sign In to Account'}
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-800/80 max-w-lg text-xs">
              <div>
                <div className="font-bold text-white text-base">PDF · DOCX · TXT</div>
                <div className="text-slate-400">Up to 50 MB + OCR</div>
              </div>
              <div>
                <div className="font-bold text-white text-base">IEEE · APA · MLA</div>
                <div className="text-slate-400">Citation Assistant</div>
              </div>
              <div>
                <div className="font-bold text-white text-base">Zero Fabrication</div>
                <div className="text-slate-400">Honest Source Metrics</div>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.65, delay: 0.1 }}
          >
            <InteractiveHero3D />
          </motion.div>
        </div>
      </section>

      {/* Main Features */}
      <section id="features" className="scroll-section max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-2xl mx-auto mb-12 space-y-3">
          <h2 className="text-3xl font-bold text-white">Built for Academic Precision & Integrity</h2>
          <p className="text-slate-400 text-sm sm:text-base">
            Every workflow prioritizes verified facts, preserved mathematical notation, and transparent reporting.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="glass-card card-3d space-y-3">
                <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-purple-600/30 to-blue-500/30 border border-purple-400/30 flex items-center justify-center">
                  <Icon className="w-5 h-5 text-blue-300" />
                </div>
                <h3 className="text-lg font-semibold text-white">{f.title}</h3>
                <p className="text-sm text-slate-300 leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-2xl mx-auto mb-12 space-y-3">
          <h2 className="text-3xl font-bold text-white">How ScribeGuard AI Works</h2>
          <p className="text-slate-400 text-sm sm:text-base">
            A streamlined four-stage workflow from upload to publication-ready manuscript.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {steps.map((s) => (
            <div key={s.num} className="workflow-step glass-card space-y-3 relative">
              <div className="text-3xl font-black gradient-text font-mono">{s.num}</div>
              <h3 className="text-lg font-semibold text-white">{s.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Supported Document Formats */}
      <section id="formats" className="scroll-section max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="glass-card grid lg:grid-cols-3 gap-6 items-center">
          <div className="lg:col-span-1 space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-300 uppercase tracking-wider">
              <UploadCloud className="w-4 h-4" />
              Smart Document Intelligence
            </div>
            <h2 className="text-2xl font-bold text-white">Supported Formats & Structure Retention</h2>
            <p className="text-sm text-slate-300">
              Validates both file extensions and binary magic headers up to 50 MB while preserving headings,
              tables, references, and footnotes.
            </p>
          </div>
          <div className="lg:col-span-2 grid sm:grid-cols-3 gap-4">
            {[
              { ext: 'PDF', detail: 'PyMuPDF block extraction + optional Tesseract OCR warning for scanned pages.' },
              { ext: 'DOCX', detail: 'Extracts headings, paragraphs, tables, and footnotes while keeping structure.' },
              { ext: 'TXT', detail: 'UTF-8 / Latin-1 normalization with binary content protection.' },
            ].map((item) => (
              <div key={item.ext} className="p-4 rounded-xl bg-[#090e27]/85 border border-purple-500/20 space-y-2">
                <div className="flex items-center gap-2 font-bold text-blue-300">
                  <FileText className="w-4 h-4" />
                  .{item.ext}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Privacy Notice */}
      <section id="privacy" className="scroll-section max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20">
        <div className="p-6 sm:p-8 rounded-2xl bg-gradient-to-r from-purple-950/60 via-[#0e153a] to-blue-950/60 border border-purple-400/25 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              Academic Privacy & Integrity Commitment
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Your documents belong exclusively to your private workspace. ScribeGuard AI never trains AI models
              on uploaded academic papers without explicit consent, clearly distinguishes local demo overlap checks
              from external plagiarism APIs, and never promotes AI-detector evasion.
            </p>
          </div>
          <Link to="/register" className="btn-primary shrink-0">
            Create Private Account
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 py-8 text-center text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© {CURRENT_YEAR} ScribeGuard AI — Write Original. Verify Confidently.</span>
          <div className="flex items-center gap-5">
            <Link to="/login" className="hover:text-white">Login</Link>
            <Link to="/register" className="hover:text-white">Register</Link>
            <Link to="/verify-email" className="hover:text-white">Verify Email</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
