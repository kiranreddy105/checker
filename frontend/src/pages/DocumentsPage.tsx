import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Download,
  Edit3,
  FileSearch,
  FileText,
  FolderOpen,
  PenTool,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DropzoneUploader } from '../components/ui/DropzoneUploader';
import { documentsApi, exportApi, triggerBlobDownload } from '../services/api';
import { formatFileSize } from '../utils/formatters';
import type { DocumentItem } from '../types';

export default function DocumentsPage() {
  const { t } = useTranslation();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [fileType, setFileType] = useState('');
  const [loading, setLoading] = useState(true);
  const [showUpload, setShowUpload] = useState(false);

  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');

  useEffect(() => {
    let active = true;
    documentsApi
      .list({
        per_page: 50,
        search: search.trim() || undefined,
        file_type: fileType || undefined,
      })
      .then((res) => {
        if (!active) return;
        setDocuments(res.documents);
        setTotal(res.total);
      })
      .catch(() => {
        if (active) toast.error('Failed to load documents');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, fileType]);

  const handleRenameSave = async (id: number) => {
    if (!renameValue.trim()) return;
    try {
      const updated = await documentsApi.rename(id, renameValue.trim());
      setDocuments((prev) => prev.map((d) => (d.id === id ? updated : d)));
      setRenamingId(null);
      toast.success('Document renamed');
    } catch {
      toast.error('Failed to rename document');
    }
  };

  const handleDelete = async (doc: DocumentItem) => {
    if (!window.confirm(`Permanently delete "${doc.document_name}" and its associated reports?`)) {
      return;
    }
    try {
      await documentsApi.delete(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      setTotal((t) => Math.max(0, t - 1));
      toast.success('Document deleted securely');
    } catch {
      toast.error('Could not delete document');
    }
  };

  const handleDownload = async (doc: DocumentItem, fmt: 'pdf' | 'docx' | 'txt') => {
    try {
      const res = await exportApi.downloadDocument(doc.id, fmt);
      const base = doc.document_name.replace(/\.[^.]+$/, '');
      triggerBlobDownload(res.data, `${base}.${fmt}`);
    } catch {
      toast.error('Download failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <FolderOpen className="w-6 h-6 text-purple-400" />
            {t('documents.title')} ({total})
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Private encrypted document repository — upload, rename, analyze, edit, export, or permanently delete.
          </p>
        </div>
        <button type="button" onClick={() => setShowUpload((v) => !v)} className="btn-primary !text-xs">
          {showUpload ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showUpload ? 'Close Uploader' : 'Upload Document'}
        </button>
      </div>

      {showUpload && (
        <div className="glass-card">
          <DropzoneUploader
            onDocumentReady={(doc) => {
              setDocuments((prev) => [doc, ...prev]);
              setTotal((t) => t + 1);
              setShowUpload(false);
            }}
          />
        </div>
      )}

      {/* Search & Filters */}
      <div className="glass-card !p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search documents by title..."
            className="input-field !pl-10 !py-2 text-xs"
          />
        </div>
        <select
          value={fileType}
          onChange={(e) => setFileType(e.target.value)}
          className="input-field sm:!w-44 !py-2 text-xs"
        >
          <option value="">All Formats</option>
          <option value="pdf">PDF</option>
          <option value="docx">DOCX</option>
          <option value="txt">TXT</option>
        </select>
      </div>

      {/* Document List */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="spinner" />
        </div>
      ) : documents.length === 0 ? (
        <div className="glass-card text-center py-12 space-y-3">
          <FileText className="w-10 h-10 text-slate-500 mx-auto" />
          <p className="text-sm text-slate-300 font-medium">No documents match your filter</p>
          <p className="text-xs text-slate-500">Upload a PDF, DOCX, or TXT manuscript to begin.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="glass-card !p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1 flex-1">
                {renamingId === doc.id ? (
                  <div className="flex items-center gap-2 max-w-md">
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      className="input-field !py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleRenameSave(doc.id)}
                      className="btn-primary !py-1 !px-3 !text-xs"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      className="btn-secondary !py-1 !px-2.5 !text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                    <span className="font-semibold text-sm text-white truncate">{doc.document_name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(doc.id);
                        setRenameValue(doc.document_name);
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                      title="Rename document"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                  <span className="uppercase font-mono text-purple-300">{doc.file_type}</span>
                  <span>{formatFileSize(doc.file_size)}</span>
                  <span>{doc.word_count.toLocaleString()} words</span>
                  <span>{doc.page_count} page(s)</span>
                  <span>Uploaded {new Date(doc.uploaded_at).toLocaleString()}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      doc.processing_status === 'completed'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : doc.processing_status === 'failed'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-blue-500/15 text-blue-300'
                    }`}
                  >
                    {doc.processing_status}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link to={`/checker/${doc.id}`} className="btn-secondary !py-1.5 !px-3 !text-xs">
                  <FileSearch className="w-3.5 h-3.5 text-blue-400" />
                  Analyze
                </Link>
                <Link to={`/assistant/${doc.id}`} className="btn-secondary !py-1.5 !px-3 !text-xs">
                  <PenTool className="w-3.5 h-3.5 text-purple-400" />
                  Edit & Cite
                </Link>
                <button
                  type="button"
                  onClick={() => handleDownload(doc, 'pdf')}
                  className="btn-secondary !py-1.5 !px-2.5 !text-xs"
                  title="Download PDF"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(doc, 'docx')}
                  className="btn-secondary !py-1.5 !px-2.5 !text-xs"
                  title="Download DOCX"
                >
                  DOCX
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(doc)}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  title="Delete document"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
