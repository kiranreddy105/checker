import { useCallback, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import toast from 'react-hot-toast';
import { CheckCircle2, FileText, Loader2, UploadCloud, XCircle } from 'lucide-react';
import { documentsApi } from '../../services/api';
import type { DocumentItem } from '../../types';
import { formatFileSize } from '../../utils/formatters';

const MAX_BYTES = 50 * 1024 * 1024; // 50 MB

interface DropzoneUploaderProps {
  onDocumentReady: (doc: DocumentItem) => void;
  compact?: boolean;
}

export function DropzoneUploader({ onDocumentReady, compact = false }: DropzoneUploaderProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState('');
  const [activeFile, setActiveFile] = useState<{ name: string; size: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollUntilReady = async (docId: number): Promise<DocumentItem> => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const st = await documentsApi.getStatus(docId);
      setStageLabel(
        st.stage === 'validating'
          ? 'Validating file format & headers...'
          : st.stage === 'extracting'
          ? 'Extracting headings, tables & text...'
          : st.stage === 'preprocessing'
          ? 'Indexing paragraphs & structure...'
          : 'Processing...',
      );
      setUploadProgress(Math.max(30, st.progress));
      if (st.status === 'completed') {
        return await documentsApi.get(docId);
      }
      if (st.status === 'failed') {
        throw new Error(st.error || 'Document text extraction failed');
      }
      await new Promise((r) => setTimeout(r, 450));
    }
    throw new Error('Document extraction timed out');
  };

  const onDrop = useCallback(
    async (acceptedFiles: File[], rejectedFiles: Array<{ file: File; errors: readonly { message: string }[] }>) => {
      setErrorMsg(null);
      if (rejectedFiles.length > 0) {
        const msg = rejectedFiles[0].errors[0]?.message || 'Unsupported file. Allowed: PDF, DOCX, TXT up to 50 MB.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }
      const file = acceptedFiles[0];
      if (!file) return;

      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!ext || !['pdf', 'docx', 'txt'].includes(ext)) {
        const msg = 'Unsupported format. Please upload a PDF, DOCX, or TXT file.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      if (file.size > MAX_BYTES) {
        const msg = 'File exceeds 50 MB maximum size limit.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      setUploading(true);
      setActiveFile({ name: file.name, size: file.size });
      setUploadProgress(10);
      setStageLabel('Uploading document securely...');

      try {
        const created = await documentsApi.upload(file, (pct) => {
          setUploadProgress(Math.min(35, Math.round(pct * 0.35)));
        });
        setStageLabel('Extracting document structure...');
        const ready =
          created.processing_status === 'completed'
            ? await documentsApi.get(created.id)
            : await pollUntilReady(created.id);

        setUploadProgress(100);
        setStageLabel('Ready');
        toast.success(`"${ready.document_name}" processed (${ready.word_count.toLocaleString()} words)`);
        onDocumentReady(ready);
      } catch (err: unknown) {
        const detail =
          (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data?.detail ||
          (err as { message?: string })?.message ||
          'Upload failed';
        setErrorMsg(detail);
        toast.error(detail);
      } finally {
        setUploading(false);
      }
    },
    [onDocumentReady],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: false,
    maxSize: MAX_BYTES,
    disabled: uploading,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'text/plain': ['.txt'],
    },
  });

  return (
    <div className="space-y-3">
      <div
        {...getRootProps()}
        className={`relative border-2 border-dashed rounded-2xl transition-all cursor-pointer text-center ${
          compact ? 'p-5' : 'p-8'
        } ${
          isDragActive
            ? 'border-blue-400 bg-blue-500/15 scale-[1.01]'
            : 'border-purple-500/35 bg-[#0b102d]/70 hover:border-blue-400/60 hover:bg-[#10173f]/80'
        } ${uploading ? 'opacity-80 cursor-wait' : ''}`}
      >
        <input {...getInputProps()} aria-label="Upload document" />
        <div className="flex flex-col items-center gap-2.5">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-purple-600/30 to-blue-500/30 border border-purple-400/30 flex items-center justify-center">
            {uploading ? (
              <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
            ) : (
              <UploadCloud className="w-6 h-6 text-purple-300" />
            )}
          </div>
          <div>
            <p className="font-semibold text-slate-100 text-sm sm:text-base">
              {isDragActive
                ? 'Drop your document here'
                : 'Drag & drop your academic paper, or click to browse'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Supports PDF, DOCX, and TXT · Maximum 50 MB · Private encrypted storage
            </p>
          </div>
        </div>
      </div>

      {activeFile && (uploading || uploadProgress === 100) && (
        <div className="px-4 py-3 rounded-xl bg-[#0e1438] border border-purple-500/25 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="font-medium text-slate-200 truncate">{activeFile.name}</span>
              <span className="text-slate-400 shrink-0">({formatFileSize(activeFile.size)})</span>
            </div>
            <span className="text-blue-300 font-medium flex items-center gap-1">
              {uploadProgress === 100 && !uploading && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
              {uploadProgress}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-purple-500 to-blue-400 transition-all duration-300"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-400">{stageLabel}</p>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          <XCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
