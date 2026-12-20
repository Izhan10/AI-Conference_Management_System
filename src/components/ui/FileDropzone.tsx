import React, { useRef, useState } from 'react';
import { UploadCloud, FileText, CheckCircle2, AlertCircle, X, Sparkles } from 'lucide-react';
import { createSampleManuscriptFile, validateManuscriptFile } from '../../services/mockFiles';
import { Button } from './Button';

interface FileDropzoneProps {
  onFileSelect: (file: File) => void;
  selectedFile: File | null;
  onClear?: () => void;
  onValidationError?: (error: string | null) => void;
  maxSizeBytes?: number;
  label?: string;
  helperText?: string;
  sampleFileName?: string;
  hideSampleButton?: boolean;
}

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  onFileSelect,
  selectedFile,
  onClear,
  onValidationError,
  maxSizeBytes = 15 * 1024 * 1024,
  label = 'Upload Manuscript PDF',
  helperText = 'PDF only, maximum 15 MB. Double-blind anonymized format required.',
  sampleFileName = 'CalibRAG_LLM_Speech_2026.pdf',
  hideSampleButton = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const processCandidateFile = (candidate: File) => {
    setError(null);
    onValidationError?.(null);

    const validation = validateManuscriptFile(candidate, maxSizeBytes);
    if (!validation.valid) {
      const errMsg = validation.error || 'Invalid file.';
      setError(errMsg);
      onValidationError?.(errMsg);
      return;
    }

    onFileSelect(candidate);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    processCandidateFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    processCandidateFile(file);
  };

  const loadSample = () => {
    processCandidateFile(createSampleManuscriptFile(sampleFileName));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-slate-700 m-0">{label}</label>
        {!hideSampleButton && (
          <button
            type="button"
            onClick={loadSample}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0045b7] hover:text-[#2f5fd0] transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Use sample PDF</span>
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={handleFileChange}
      />

      {selectedFile ? (
        <div className="flex items-center justify-between p-4 bg-[#f0f4fc] rounded-xl border border-[#2f5fd0]/30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-[#d1dcff] text-[#0045b7] shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-[#17233D] truncate">
                  {selectedFile.name}
                </span>
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
              </div>
              <p className="text-xs text-[#434653] tabular-nums">
                {formatFileSize(selectedFile.size)} &middot; Validated PDF format
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              Change
            </Button>
            {onClear && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  onValidationError?.(null);
                  onClear();
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition-colors"
                aria-label="Remove file"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`drop flex flex-col items-center justify-center p-7 rounded-xl border-2 border-dashed cursor-pointer transition-all ${
            isDragOver
              ? 'border-[#2f5fd0] bg-[#f0f4fc]'
              : 'border-[#c3c6d6] bg-[#f8f9fb] hover:border-[#2f5fd0] hover:bg-[#f0f4fc]'
          }`}
        >
          <div className="p-3 bg-white rounded-full text-[#0045b7] border border-[#E3E7EC] mb-2.5">
            <UploadCloud className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#17233D]">
            Drop your manuscript here, or click to choose a file
          </p>
          <p className="text-xs text-[#737685] mt-1">{helperText}</p>
        </div>
      )}

      {error && (
        <div className="err flex items-center gap-2 text-xs font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
