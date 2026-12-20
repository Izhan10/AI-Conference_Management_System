import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { validateManuscriptFile } from '../../services/mockFiles';
import { FileDropzone } from '../../components/ui/FileDropzone';
import { AlertCircle } from 'lucide-react';

export const AuthorRevisePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { papers, reviews, conferences, activeConference, revisePaper } = useApp();

  // Strict lookup — no fallback to unrelated papers
  const paper = papers.find((p) => p.id === id && p.conferenceId === activeConference.id);
  const paperConf = paper
    ? conferences.find((c) => c.id === paper.conferenceId) || activeConference
    : activeConference;
  const maxFileBytes = paperConf.cfp?.rules?.maxFileSizeBytes || 15 * 1024 * 1024;
  const maxFileMB = Number((maxFileBytes / (1024 * 1024)).toFixed(1));

  const paperReviews = paper ? reviews.filter((r) => r.paperId === paper.id && !r.isDraft) : [];

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  if (!paper || paper.status !== 'Revision Required') {
    return (
      <div className="space-y-4">
        <button type="button" className="back" onClick={() => navigate('/author/dashboard')}>
          &larr; My papers
        </button>
        <h1>Submit revised version</h1>
        <div className="card space-y-3">
          <div className="err flex items-center gap-2 m-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>This paper is not open for revision.</span>
          </div>
          {paper ? (
            <p className="mut">
              Paper <b>{paper.id}</b> ({paper.title}) currently has status <b>{paper.status}</b>. Only papers with status <b>Revision Required</b> can submit a revised version.
            </p>
          ) : (
            <p className="mut">
              No paper matching ID <b>{id || 'unknown'}</b> was found in your submissions.
            </p>
          )}
          <div>
            <button
              type="button"
              className="btn o s"
              onClick={() => navigate(paper ? `/author/papers/${paper.id}` : '/author/dashboard')}
            >
              {paper ? 'View paper details' : 'Return to My papers'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleUpload = async () => {
    if (!selectedFile) {
      setError('Invalid file. Only PDF manuscripts are accepted. Upload a PDF.');
      return;
    }
    const validation = validateManuscriptFile(selectedFile, maxFileBytes);
    if (!validation.valid) {
      setError(validation.error || 'Invalid revised PDF.');
      return;
    }

    setError(null);
    setIsUploading(true);
    try {
      await revisePaper(
        paper.id,
        { name: selectedFile.name, size: selectedFile.size, sourceFile: selectedFile },
        notes
      );
      navigate(`/author/papers/${paper.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not generate the anonymized review copy: ${err.message}`
          : 'Could not submit the revised manuscript.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" className="back" onClick={() => navigate('/author/dashboard')}>
        &larr; My papers
      </button>
      <h1>Submit revised version</h1>

      <div className="card" style={{ marginTop: '14px' }}>
        <div className="row items-center justify-between">
          <div style={{ flex: 4 }}>
            <h2>{paper.title}</h2>
            <div className="mut">
              {paper.id} &middot; {paper.track}
            </div>
          </div>
          <span className="pill wn" style={{ flex: 'none' }}>
            {paper.status}
          </span>
        </div>

        <hr style={{ border: 0, borderTop: '1px solid #E3E7EC', margin: '14px 0' }} />

        <div className="space-y-3">
          {paper.decision?.chairNotes && (
            <div>
              <b>Chair notes</b>
              <div className="mut">{paper.decision.chairNotes}</div>
            </div>
          )}

          {paperReviews.length === 0 ? (
            <p className="mut">Address all reviewer comments in your updated manuscript.</p>
          ) : (
            paperReviews.map((rev, idx) => (
              <div key={rev.id}>
                <b>Reviewer {idx + 1}</b>
                <div className="mut">{rev.commentsForAuthors}</div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card space-y-3">
        <h2>Upload revised PDF</h2>
        <p className="mut">
          Upload your revised manuscript (PDF only, max {maxFileMB} MB). Previous versions remain preserved in history and status returns to Under Review.
        </p>

        {error && (
          <div className="err flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <FileDropzone
          label={`Revised manuscript (PDF) * · Max ${maxFileMB} MB`}
          helperText={`PDF only (application/pdf), maximum ${maxFileMB} MB.`}
          maxSizeBytes={maxFileBytes}
          selectedFile={selectedFile}
          sampleFileName={`${paper.id}_revised_v${paper.files.reduce((m, f) => Math.max(m, f.version || 1), 1) + 1}.pdf`}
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

        <label>Response to reviewers (summary of changes, optional)</label>
        <textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional: describe ablations or clarifications addressed in this revision..."
        />

        <div className="pt-1 flex items-center gap-3">
          <button type="button" className="btn" onClick={handleUpload} disabled={isUploading}>
            {isUploading ? 'Generating anonymized review copy...' : 'Upload revised version'}
          </button>
          <button
            type="button"
            className="btn o"
            onClick={() => navigate(`/author/papers/${paper.id}`)}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
