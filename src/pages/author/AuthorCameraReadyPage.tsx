import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { validateManuscriptFile } from '../../services/mockFiles';
import { FileDropzone } from '../../components/ui/FileDropzone';
import { AlertCircle } from 'lucide-react';

export const AuthorCameraReadyPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { papers, conferences, activeConference, simulatedCurrentDate, uploadCameraReady } = useApp();

  // Strict lookup — no fallback to unrelated papers
  const paper = papers.find((p) => p.id === id && p.conferenceId === activeConference.id);
  const paperConf = paper
    ? conferences.find((c) => c.id === paper.conferenceId) || activeConference
    : activeConference;
  const cameraDeadline = paperConf.cfp?.deadlines?.cameraReady || '2026-12-28';
  const maxFileBytes = paperConf.cfp?.rules?.maxFileSizeBytes || 15 * 1024 * 1024;
  const maxFileMB = Number((maxFileBytes / (1024 * 1024)).toFixed(1));
  const isPastDeadline = simulatedCurrentDate > cameraDeadline;

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!paper || paper.status !== 'Accepted') {
    return (
      <div className="space-y-4">
        <button type="button" className="back" onClick={() => navigate('/author/dashboard')}>
          &larr; My papers
        </button>
        <h1>Upload camera-ready version</h1>
        <div className="card space-y-3">
          <div className="err flex items-center gap-2 m-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Camera-ready upload is closed or not permitted for this paper.</span>
          </div>
          {paper ? (
            <p className="mut">
              Paper <b>{paper.id}</b> ({paper.title}) currently has status <b>{paper.status}</b>. Only papers with status <b>Accepted</b> can upload a camera-ready file.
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

  const handleUpload = () => {
    if (isPastDeadline) {
      setError(`The camera-ready window closed on ${cameraDeadline}.`);
      return;
    }
    if (!selectedFile) {
      setError('Invalid file. Only PDF manuscripts are accepted. Upload a PDF.');
      return;
    }
    const validation = validateManuscriptFile(selectedFile, maxFileBytes);
    if (!validation.valid) {
      setError(validation.error || 'Invalid camera-ready PDF.');
      return;
    }

    setError(null);
    uploadCameraReady(paper.id, { name: selectedFile.name, size: selectedFile.size });
    navigate(`/author/papers/${paper.id}`);
  };

  return (
    <div className="space-y-4">
      <button type="button" className="back" onClick={() => navigate('/author/dashboard')}>
        &larr; My papers
      </button>
      <h1>Upload camera-ready version</h1>

      <div className="card" style={{ marginTop: '14px' }}>
        <div className="row items-center justify-between">
          <div style={{ flex: 4 }}>
            <h2>{paper.title}</h2>
            <div className="mut">
              {paper.id} &middot; {paper.track}
            </div>
          </div>
          <span className="pill ok" style={{ flex: 'none' }}>
            {paper.status}
          </span>
        </div>
      </div>

      <div className="card space-y-3">
        {isPastDeadline ? (
          <>
            <div className="err flex items-center gap-2 m-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                The camera-ready window closed on {cameraDeadline}. Uploads are no longer permitted while simulated date is {simulatedCurrentDate}.
              </span>
            </div>
            <div>
              <button
                type="button"
                className="btn o s"
                onClick={() => navigate(`/author/papers/${paper.id}`)}
              >
                View paper details
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="alert g">The camera-ready window is open until {cameraDeadline}.</div>

            <h2>Upload final PDF</h2>
            <p className="mut">
              Upload your camera-ready PDF (max {maxFileMB} MB). Previous versions remain preserved in history and status updates to Camera Ready.
            </p>

            {error && (
              <div className="err flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <FileDropzone
              label={`Camera-ready manuscript (PDF) * · Max ${maxFileMB} MB`}
              helperText={`PDF only (application/pdf), maximum ${maxFileMB} MB.`}
              maxSizeBytes={maxFileBytes}
              selectedFile={selectedFile}
              sampleFileName={`${paper.id}_camera_ready_final.pdf`}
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

            <div className="pt-2 flex items-center gap-3">
              <button type="button" className="btn" onClick={handleUpload}>
                Upload camera-ready file
              </button>
              <button
                type="button"
                className="btn o"
                onClick={() => navigate(`/author/papers/${paper.id}`)}
              >
                Cancel
              </button>
            </div>
            <div className="mut">The status changes to Camera Ready after upload.</div>
          </>
        )}
      </div>
    </div>
  );
};
