import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { validateManuscriptFile } from '../../services/mockFiles';
import { FileDropzone } from '../../components/ui/FileDropzone';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

/**
 * Lets an author change a submitted paper (details and/or the PDF) until the
 * conference submission deadline. After the deadline this page only explains
 * that updates are closed.
 */
export const AuthorUpdatePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { papers, conferences, activeConference, getSubmissionUpdateWindow, updateSubmission } = useApp();

  const paper = papers.find((p) => p.id === id && p.conferenceId === activeConference.id);
  const paperConf = paper
    ? conferences.find((c) => c.id === paper.conferenceId) || activeConference
    : activeConference;

  const maxFileBytes = paperConf.cfp?.rules?.maxFileSizeBytes || 15 * 1024 * 1024;
  const maxFileMB = Number((maxFileBytes / (1024 * 1024)).toFixed(1));
  const tracks = paperConf.cfp?.tracks ?? [];
  const paperTypes = paperConf.cfp?.rules?.paperTypes?.length
    ? paperConf.cfp.rules.paperTypes
    : ['Full Paper', 'Short Paper', 'Poster'];

  const [title, setTitle] = useState(paper?.title || '');
  const [abstract, setAbstract] = useState(paper?.abstract || '');
  const [keywordsText, setKeywordsText] = useState(paper?.keywords.join(', ') || '');
  const [track, setTrack] = useState(paper?.track || '');
  const [paperType, setPaperType] = useState(paper?.type || '');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const updateWindow = paper ? getSubmissionUpdateWindow(paper.id) : { open: false, deadline: '' };

  if (!paper) {
    return (
      <div className="space-y-4">
        <button type="button" className="back" onClick={() => navigate('/author/dashboard')}>
          &larr; My papers
        </button>
        <h1>Update submission</h1>
        <div className="card space-y-3">
          <div className="err flex items-center gap-2 m-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>No paper matching ID {id || 'unknown'} was found in this conference.</span>
          </div>
        </div>
      </div>
    );
  }

  if (!updateWindow.open) {
    return (
      <div className="space-y-4">
        <button type="button" className="back" onClick={() => navigate(`/author/papers/${paper.id}`)}>
          &larr; Paper details
        </button>
        <h1>Update submission</h1>
        <div className="card space-y-3">
          <div className="err flex items-center gap-2 m-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Updates are closed for this paper.</span>
          </div>
          <p className="mut">{updateWindow.reason}</p>
          <div>
            <button type="button" className="btn o s" onClick={() => navigate(`/author/papers/${paper.id}`)}>
              View paper details
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSave = async () => {
    if (!title.trim()) return setError('Title is required.');
    if (!abstract.trim()) return setError('Abstract is required.');
    if (selectedFile) {
      const check = validateManuscriptFile(selectedFile, maxFileBytes);
      if (!check.valid) return setError(check.error || 'Invalid manuscript file.');
    }
    setError(null);
    setIsSaving(true);

    try {
      const result = await updateSubmission(paper.id, {
        title: title.trim(),
        abstract: abstract.trim(),
        keywords: keywordsText
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
        track,
        type: paperType,
        manuscriptFile: selectedFile ? { name: selectedFile.name, size: selectedFile.size } : undefined,
        sourceFile: selectedFile ?? undefined,
      });

      if (!result.success) {
        setError(result.error || 'Could not save changes.');
        return;
      }
      navigate(`/author/papers/${paper.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not generate the anonymized review copy: ${err.message}`
          : 'Could not save changes.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" className="back" onClick={() => navigate(`/author/papers/${paper.id}`)}>
        &larr; Paper details
      </button>
      <h1>Update submission</h1>
      <div className="mut">
        {paper.id} &middot; {paperConf.acronym} {paperConf.year}
      </div>

      <div className="alert g flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>
          You can update this paper until <b>{updateWindow.deadline || 'the submission deadline'}</b>. After that date this
          page is locked.
        </span>
      </div>

      <div className="card space-y-3">
        {error && (
          <div className="err flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <label>Title *</label>
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />

        <label>Abstract *</label>
        <textarea rows={6} value={abstract} onChange={(e) => setAbstract(e.target.value)} />

        <label>Keywords (comma separated)</label>
        <input type="text" value={keywordsText} onChange={(e) => setKeywordsText(e.target.value)} />

        <div className="row">
          <div>
            <label>Track</label>
            <select value={track} onChange={(e) => setTrack(e.target.value)}>
              {[...new Set([paper.track, ...tracks])].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>Paper type</label>
            <select value={paperType} onChange={(e) => setPaperType(e.target.value)}>
              {[...new Set([paper.type, ...paperTypes])].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        <h2 style={{ marginTop: 8 }}>Replace manuscript (optional)</h2>
        <p className="mut">
          Current file: {paper.files[paper.files.length - 1]?.name}. Upload a new PDF only if you want to replace it.
          Earlier versions stay in the history, and a new anonymized review copy is created automatically.
        </p>
        <FileDropzone
          label={`New manuscript (PDF) · Max ${maxFileMB} MB`}
          helperText={`PDF only (application/pdf), maximum ${maxFileMB} MB.`}
          maxSizeBytes={maxFileBytes}
          selectedFile={selectedFile}
          sampleFileName={`${paper.id}_updated.pdf`}
          onFileSelect={(file) => {
            setError(null);
            setSelectedFile(file);
          }}
          onValidationError={(msg) => {
            if (msg) {
              setSelectedFile(null);
              setError(msg);
            }
          }}
          onClear={() => {
            setSelectedFile(null);
            setError(null);
          }}
        />

        <div className="pt-1 flex items-center gap-3">
          <button type="button" className="btn" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Generating anonymized review copy...' : 'Save changes'}
          </button>
          <button type="button" className="btn o" onClick={() => navigate(`/author/papers/${paper.id}`)}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
