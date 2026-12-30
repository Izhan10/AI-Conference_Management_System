import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AI_DISCLAIMER } from '../../services/mockAI';
import {
  createNonPdfManuscriptFile,
  createOversizedManuscriptFile,
  createSampleManuscriptFile,
  createScannedManuscriptFile,
  createSupplementaryFile,
  SAMPLE_MANUSCRIPT_ABSTRACT,
  SAMPLE_MANUSCRIPT_KEYWORDS,
  SAMPLE_MANUSCRIPT_TITLE,
  validateManuscriptFile,
} from '../../services/mockFiles';
import {
  ExtractedTrackSuggestion,
  ExtractionFailed,
  extractPaperMetadata,
  suggestTracksByKeywords,
} from '../../services/pdfExtractor';
import {
  preloadTrackEmbedder,
  suggestTracks,
} from '../../services/trackEmbedder';
import { FileDropzone } from '../../components/ui/FileDropzone';
import { AIBadge } from '../../components/ui/AIBadge';
import { isServerRecordId } from '../../services/conferenceApi';
import { isDeadlinePassed } from '../../utils/deadlines';
import { lookupRegisteredCoAuthor } from '../../services/userLookupApi';
import { AlertCircle, CheckCircle2, FileText, Loader2, Paperclip, Sparkles, X } from 'lucide-react';

interface CoAuthorFormItem {
  name: string;
  email: string;
  affiliation: string;
  country: string;
  isRegistered: boolean;
  checked?: boolean;
  checking?: boolean;
  checkError?: string;
}

type ScanStatus = 'idle' | 'scanning' | 'done' | 'failed';
type TrackSuggestionStatus = 'idle' | 'loading' | 'ml' | 'fallback';

interface AiFilledMap {
  title?: boolean;
  abstract?: boolean;
  keywords?: boolean;
  trackSuggestions?: boolean;
  paperType?: boolean;
  coAuthors?: boolean;
}

const normalizePersonName = (value: string): string =>
  value
    .toLowerCase()
    .replace(/^(?:dr|prof|professor|mr|mrs|ms|miss)\.?\s+/i, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const AuthorSubmitPage: React.FC = () => {
  const {
    currentUser,
    activeConference,
    conferences,
    simulatedCurrentDate,
    submitPaper,
    addToast,
  } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const suppInputRef = useRef<HTMLInputElement>(null);

  // A non-member may target a specific open conference via ?conferenceId=
  // without changing the active workspace until the submission succeeds.
  const targetId = searchParams.get('conferenceId');
  const targetConference =
    (targetId &&
      conferences.find(
        (c) =>
          c.id === targetId && c.status !== 'Pending Approval' && c.status !== 'Rejected'
      )) ||
    activeConference;

  const maxAuthors = targetConference.cfp?.rules?.maxAuthors || 8;
  const maxFileBytes = targetConference.cfp?.rules?.maxFileSizeBytes || 15 * 1024 * 1024;
  const maxFileMB = Number((maxFileBytes / (1024 * 1024)).toFixed(1));
  const submissionDeadline = targetConference.cfp?.deadlines?.submission || '';
  const submissionDeadlinePassed = isDeadlinePassed(submissionDeadline, {
    useRealDate: isServerRecordId(targetConference.id),
    simulatedDate: simulatedCurrentDate,
  });

  const cfpTracks = targetConference.cfp?.tracks ?? [];
  const cfpTracksKey = cfpTracks.join('\u0001');
  const trackTopics = targetConference.cfp?.trackTopics;
  const trackTopicsKey = JSON.stringify(trackTopics ?? {});

  const tracks = cfpTracks.length
    ? cfpTracks
    : [
        'Artificial Intelligence & Machine Learning',
        'Computer Vision & Multimedia',
        'Distributed & Cloud Systems',
        'Software Engineering & Security',
      ];

  const paperTypes = targetConference.cfp?.rules?.paperTypes?.length
    ? targetConference.cfp.rules.paperTypes
    : ['Full Paper', 'Short Paper', 'Poster'];

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [manuscriptFile, setManuscriptFile] = useState<File | null>(null);
  const [isGeneratingReview, setIsGeneratingReview] = useState(false);
  const [suppFiles, setSuppFiles] = useState<File[]>([]);
  const [scanStatus, setScanStatus] = useState<ScanStatus>('idle');
  const [scanError, setScanError] = useState('');
  const [aiFilled, setAiFilled] = useState<AiFilledMap>({});
  const [suggestedTracks, setSuggestedTracks] = useState<ExtractedTrackSuggestion[]>([]);
  const [trackSuggestionStatus, setTrackSuggestionStatus] =
    useState<TrackSuggestionStatus>('idle');

  const [title, setTitle] = useState('');
  const [abstract, setAbstract] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [track, setTrack] = useState('');
  const [paperType, setPaperType] = useState('');
  const [coAuthors, setCoAuthors] = useState<CoAuthorFormItem[]>([]);
  const [coiInput, setCoiInput] = useState('');
  const [coiList, setCoiList] = useState<string[]>([]);

  const dirtyFieldsRef = useRef<Record<string, boolean>>({});
  const scanRequestRef = useRef(0);
  const suggestionRequestRef = useRef(0);
  const coAuthorCheckSeqRef = useRef(0);
  const coAuthorCheckRef = useRef<Record<number, number>>({});
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [isSuppDragOver, setIsSuppDragOver] = useState(false);

  const markDirty = (field: string) => {
    dirtyFieldsRef.current = { ...dirtyFieldsRef.current, [field]: true };
  };

  const resetFormState = () => {
    scanRequestRef.current += 1;
    suggestionRequestRef.current += 1;
    coAuthorCheckRef.current = {};
    dirtyFieldsRef.current = {};
    setStep(1);
    setManuscriptFile(null);
    setSuppFiles([]);
    setScanStatus('idle');
    setScanError('');
    setAiFilled({});
    setSuggestedTracks([]);
    setTrackSuggestionStatus('idle');
    setTitle('');
    setAbstract('');
    setKeywordsText('');
    setTrack('');
    setPaperType('');
    setCoAuthors([]);
    setCoiInput('');
    setCoiList([]);
    setValidationErrors([]);
  };

  const clearAiFieldsUnlessDirty = () => {
    const dirty = dirtyFieldsRef.current;
    if (!dirty.title) setTitle('');
    if (!dirty.abstract) setAbstract('');
    if (!dirty.keywords) setKeywordsText('');
    if (!dirty.paperType) setPaperType('');
    if (!dirty.coAuthors) setCoAuthors([]);
    suggestionRequestRef.current += 1;
    setSuggestedTracks([]);
    setTrackSuggestionStatus('idle');
  };

  const handleManuscriptAccepted = async (file: File) => {
    const requestId = scanRequestRef.current + 1;
    scanRequestRef.current = requestId;

    setValidationErrors([]);
    setManuscriptFile(file);
    setScanStatus('scanning');
    setScanError('');
    setAiFilled({});
    clearAiFieldsUnlessDirty();

    try {
      const extracted = await extractPaperMetadata(
        file,
        tracks,
        paperTypes,
        currentUser ? { name: currentUser.name, email: currentUser.email } : undefined
      );
      if (requestId !== scanRequestRef.current) return;

      const dirty = dirtyFieldsRef.current;
      const nextBadges: AiFilledMap = {};

      if (extracted.title && !dirty.title) {
        setTitle(extracted.title);
        nextBadges.title = true;
      }
      if (extracted.abstract && !dirty.abstract) {
        setAbstract(extracted.abstract);
        nextBadges.abstract = true;
      }
      if (extracted.keywords.length > 0 && !dirty.keywords) {
        setKeywordsText(extracted.keywords.join(', '));
        nextBadges.keywords = true;
      }
      if (extracted.paperType && !dirty.paperType && paperTypes.includes(extracted.paperType)) {
        setPaperType(extracted.paperType);
        nextBadges.paperType = true;
      }

      let lookupFailed = false;
      if (!dirty.coAuthors && extracted.coAuthors.length > 0) {
        const currentEmail = (currentUser?.email || '').toLowerCase();
        const currentName = normalizePersonName(currentUser?.name || '');
        const baseCoAuthors = extracted.coAuthors
          .filter((ca) => {
            const email = (ca.email || '').toLowerCase();
            if (email && email === currentEmail) return false;
            if (currentName && normalizePersonName(ca.name) === currentName) return false;
            return true;
          })
          .slice(0, Math.max(0, maxAuthors - 1))
          .map((ca) => ({
            name: ca.name,
            email: ca.email || '',
            affiliation: ca.affiliation || '',
            country: ca.country || '',
            isRegistered: false,
            checked: false,
          }));
        const filteredCoAuthors = await Promise.all(
          baseCoAuthors.map(async (ca): Promise<CoAuthorFormItem> => {
            const email = ca.email.trim().toLowerCase();
            if (!email) return ca;
            try {
              const matched = await lookupRegisteredCoAuthor(email);
              if (!matched.registered) return ca;
              return {
                ...ca,
                name: matched.name,
                affiliation: matched.affiliation,
                country: matched.country || ca.country,
                isRegistered: true,
                checked: true,
              };
            } catch {
              lookupFailed = true;
              return {
                ...ca,
                checkError: 'Could not check co-author registration. Click Check to try again.',
              };
            }
          })
        );
        if (requestId !== scanRequestRef.current) return;
        setCoAuthors(filteredCoAuthors);
        if (filteredCoAuthors.length > 0) {
          nextBadges.coAuthors = true;
        }
      }

      setAiFilled(nextBadges);
      setScanStatus('done');
      addToast(
        'AI Scan Complete',
        lookupFailed
          ? 'Metadata found in the PDF was prefilled, but one or more co-author registrations could not be checked. Review those co-authors on Step 2.'
          : 'Metadata found in the PDF was prefilled. Please select your track and review every badge-marked field on Step 2.',
        lookupFailed ? 'warning' : 'success'
      );
    } catch (error) {
      if (requestId !== scanRequestRef.current) return;
      const message =
        error instanceof ExtractionFailed
          ? error.message
          : 'AI could not read this paper. You can enter the details yourself on the next step.';
      setScanStatus('failed');
      setScanError(message);
      setAiFilled({});
      suggestionRequestRef.current += 1;
      setSuggestedTracks([]);
      setTrackSuggestionStatus('idle');
      addToast('AI Could Not Read Paper', message, 'warning');
    }
  };

  const handleSimulatedFile = (simFile: File) => {
    const check = validateManuscriptFile(simFile, maxFileBytes);
    if (!check.valid) {
      scanRequestRef.current += 1;
      setManuscriptFile(null);
      setScanStatus('idle');
      setScanError('');
      setAiFilled({});
      suggestionRequestRef.current += 1;
      setSuggestedTracks([]);
      setTrackSuggestionStatus('idle');
      setValidationErrors([check.error || 'Invalid file.']);
      return;
    }
    void handleManuscriptAccepted(simFile);
  };

  // Support DemoPanel jump scenarios via ?demo=
  useEffect(() => {
    const demo = searchParams.get('demo');
    if (!demo) return;

    if (demo === 'step1') {
      resetFormState();
      return;
    }

    if (demo === 'unreadable') {
      resetFormState();
      const scannedFile = createScannedManuscriptFile();
      void handleManuscriptAccepted(scannedFile);
      return;
    }

    if (demo === 'errors') {
      resetFormState();
      setStep(2);
      dirtyFieldsRef.current = { coAuthors: true };
      setCoAuthors([
        {
          name: '',
          email: 'unregistered.researcher@example.edu',
          affiliation: '',
          country: '',
          isRegistered: false,
          checked: true,
        },
      ]);
      setValidationErrors([
        'Invalid file. Only PDF manuscripts are accepted. Upload a PDF.',
        'Required field missing. Enter the paper title.',
        'Required field missing. Enter the abstract.',
        'Required field missing. Select a track.',
        'Required field missing. Select a paper type.',
        'Co-author details missing for Co-author 2. Enter email, full name, affiliation, and country.',
        `Author limit check: maximum ${maxAuthors} authors allowed per paper.`,
        `Deadline check: submissions close on ${submissionDeadline}.`,
      ]);
      return;
    }

    if (demo === 'confirm') {
      resetFormState();
      setStep(3);
      setManuscriptFile(createSampleManuscriptFile());
      setSuppFiles([createSupplementaryFile()]);
      setScanStatus('done');
      setTitle(SAMPLE_MANUSCRIPT_TITLE);
      setAbstract(SAMPLE_MANUSCRIPT_ABSTRACT);
      setKeywordsText(SAMPLE_MANUSCRIPT_KEYWORDS.join(', '));
      setTrack(tracks[0]);
      setPaperType(paperTypes[0]);
      setCoAuthors([
        {
          name: 'Dr. Marcus Vance',
          email: 'reviewer@university.edu',
          affiliation: 'Massachusetts Institute of Technology',
          country: 'United States',
          isRegistered: true,
          checked: true,
        },
      ]);
      setCoiList(['Stanford University', 'Massachusetts Institute of Technology']);
      setAiFilled({
        title: true,
        abstract: true,
        keywords: true,
        paperType: true,
        coAuthors: true,
      });
      setValidationErrors([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Preload the on-device embedding model as soon as the submit page opens.
  useEffect(() => {
    void preloadTrackEmbedder();
  }, []);

  // If the CFP defines exactly one track there is nothing to choose.
  const singleTrack = tracks.length === 1 ? tracks[0] : '';
  useEffect(() => {
    if (singleTrack && !track) setTrack(singleTrack);
  }, [singleTrack, track]);

  // Rank CFP tracks from the paper details. The author still makes the final
  // choice; this only fills the suggestion panel.
  useEffect(() => {
    if (step !== 2) return;

    const cleanTitle = title.trim();
    const cleanAbstract = abstract.trim();
    const cleanKeywords = keywordsText
      .split(',')
      .map((keyword) => keyword.trim())
      .filter(Boolean);

    if (!cleanTitle && !cleanAbstract && cleanKeywords.length === 0) {
      suggestionRequestRef.current += 1;
      setSuggestedTracks([]);
      setTrackSuggestionStatus('idle');
      return;
    }

    if (cfpTracks.length === 0) {
      suggestionRequestRef.current += 1;
      setSuggestedTracks([]);
      setTrackSuggestionStatus('idle');
      return;
    }

    // Show keyword-based results immediately while the model warms up.
    setSuggestedTracks(
      suggestTracksByKeywords(cleanTitle, cleanAbstract, cleanKeywords, cfpTracks, {
        sourceLabel: 'your paper details',
      })
    );
    setTrackSuggestionStatus('loading');

    const requestId = ++suggestionRequestRef.current;
    const timer = window.setTimeout(async () => {
      const result = await suggestTracks(
        { title: cleanTitle, abstract: cleanAbstract, keywords: cleanKeywords },
        cfpTracks,
        { trackTopics }
      );
      if (requestId !== suggestionRequestRef.current) return;
      setSuggestedTracks(result.suggestions);
      setTrackSuggestionStatus(result.usedFallback ? 'fallback' : 'ml');
    }, 400);

    return () => {
      window.clearTimeout(timer);
      suggestionRequestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, title, abstract, keywordsText, cfpTracksKey, trackTopicsKey]);

  const handleAddSupplementaryFiles = (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    const picked = Array.from(filesList);
    setSuppFiles((prev) => [...prev, ...picked]);
  };

  const handleCheckCoAuthor = async (index: number) => {
    const target = coAuthors[index];
    if (!target) return;
    const email = target.email.trim().toLowerCase();
    if (!email) {
      addToast('Email Required', 'Enter the co-author email before checking.', 'warning');
      return;
    }

    if (currentUser && email === currentUser.email.toLowerCase()) {
      addToast('Already Listed', 'You are already listed as Author 1 (corresponding author).', 'warning');
      return;
    }

    const requestId = ++coAuthorCheckSeqRef.current;
    coAuthorCheckRef.current[index] = requestId;
    setCoAuthors((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, checking: true, checkError: undefined } : item
      )
    );

    try {
      const matched = await lookupRegisteredCoAuthor(email);
      if (coAuthorCheckRef.current[index] !== requestId) return;

      setCoAuthors((prev) =>
        prev.map((item, idx) => {
          if (idx !== index) return item;
          if (matched.registered) {
            return {
              ...item,
              name: matched.name,
              affiliation: matched.affiliation,
              country: matched.country || '',
              isRegistered: true,
              checked: true,
              checking: false,
              checkError: undefined,
            };
          }
          return {
            ...item,
            isRegistered: false,
            checked: true,
            checking: false,
            checkError: undefined,
          };
        })
      );

      if (matched.registered) {
        addToast('Registered User Found', `Loaded AICMS account details for ${matched.name}.`, 'success');
      } else {
        addToast(
          'Not Registered in AICMS',
          'Enter the co-author name. An invitation e-mail is sent when you submit.',
          'info'
        );
      }
    } catch (error) {
      if (coAuthorCheckRef.current[index] !== requestId) return;
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not check co-author registration. Please try again.';
      setCoAuthors((prev) =>
        prev.map((item, idx) =>
          idx === index
            ? {
                ...item,
                isRegistered: false,
                checked: false,
                checking: false,
                checkError: `Could not check co-author registration: ${message}`,
              }
            : item
        )
      );
      addToast('Co-Author Check Failed', message, 'error');
    }
  };

  const handleAddCoAuthor = () => {
    markDirty('coAuthors');
    if (1 + coAuthors.length >= maxAuthors) {
      setValidationErrors([
        `Author limit exceeded. ${targetConference.acronym} allows up to ${maxAuthors} authors per paper.`,
      ]);
      return;
    }
    setValidationErrors([]);
    setCoAuthors((prev) => [
      ...prev,
      { name: '', email: '', affiliation: '', country: '', isRegistered: false },
    ]);
  };

  const handleRemoveCoAuthor = (index: number) => {
    markDirty('coAuthors');
    coAuthorCheckRef.current = {};
    setCoAuthors((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAddCoiChip = () => {
    const clean = coiInput.trim();
    if (!clean) return;
    if (!coiList.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setCoiList((prev) => [...prev, clean]);
    }
    setCoiInput('');
  };

  const handleRemoveCoiChip = (item: string) => {
    setCoiList((prev) => prev.filter((c) => c !== item));
  };

  const collectDetailsErrors = (): string[] => {
    const errs: string[] = [];
    if (!title.trim()) {
      errs.push('Required field missing. Enter the paper title.');
    }
    if (!abstract.trim()) {
      errs.push('Required field missing. Enter the abstract.');
    }
    if (!track || !tracks.includes(track)) {
      errs.push('Required field missing. Select a track.');
    }
    if (!paperType || !paperTypes.includes(paperType)) {
      errs.push('Required field missing. Select a paper type.');
    }
    if (1 + coAuthors.length > maxAuthors) {
      errs.push(`Author limit exceeded. ${targetConference.acronym} allows at most ${maxAuthors} authors.`);
    }
    const seenEmails = new Set<string>([(currentUser?.email || '').toLowerCase()]);
    coAuthors.forEach((ca, i) => {
      const caEmail = ca.email.trim().toLowerCase();
      if (!caEmail || !ca.name.trim()) {
        errs.push(`Co-author details missing for Co-author ${i + 2}. Enter the e-mail address and full name.`);
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(caEmail)) {
        errs.push(`Co-author ${i + 2} has an invalid e-mail address.`);
      }
      if (seenEmails.has(caEmail)) {
        errs.push(`Co-author ${i + 2} (${ca.email.trim()}) is already listed on this paper.`);
      }
      seenEmails.add(caEmail);
    });
    return errs;
  };

  const collectAllConfirmErrors = (): string[] => {
    const errs: string[] = [];
    if (submissionDeadlinePassed) {
      errs.push(`Deadline passed. Submissions closed on ${submissionDeadline}.`);
    }
    if (!manuscriptFile) {
      errs.push('Invalid file. Only PDF manuscripts are accepted. Upload a PDF.');
    } else {
      const fileCheck = validateManuscriptFile(manuscriptFile, maxFileBytes);
      if (!fileCheck.valid) {
        errs.push(fileCheck.error || 'Invalid manuscript file.');
      }
    }
    return [...errs, ...collectDetailsErrors()];
  };

  const handleStep1Continue = () => {
    if (scanStatus === 'scanning') return;
    if (!manuscriptFile) {
      setValidationErrors(['Invalid file. Only PDF manuscripts are accepted. Upload a PDF.']);
      return;
    }
    const fileCheck = validateManuscriptFile(manuscriptFile, maxFileBytes);
    if (!fileCheck.valid) {
      setValidationErrors([fileCheck.error || 'Invalid manuscript file.']);
      return;
    }
    setValidationErrors([]);
    setStep(2);
  };

  const handleStep2Continue = () => {
    const errs = collectDetailsErrors();
    setValidationErrors(errs);
    if (errs.length === 0) {
      setStep(3);
    }
  };

  const handleFinalConfirm = async () => {
    const errs = collectAllConfirmErrors();
    setValidationErrors(errs);
    if (errs.length > 0 || !manuscriptFile) {
      return;
    }

    setIsGeneratingReview(true);
    try {
      const allAuthors = [
        {
          name: currentUser?.name || 'Corresponding Author',
          email: currentUser?.email || 'author@university.edu',
          affiliation: currentUser?.affiliation || 'University',
          country: currentUser?.country || 'United States',
          isCorresponding: true,
        },
        ...coAuthors.map((ca) => ({
          name: ca.name.trim(),
          email: ca.email.trim(),
          affiliation: ca.affiliation.trim(),
          country: ca.country.trim(),
          isCorresponding: false,
        })),
      ];

      const newId = await submitPaper({
        conferenceId: targetConference.id,
        title: title.trim(),
        abstract: abstract.trim(),
        track,
        type: paperType,
        keywords: keywordsText
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
        authors: allAuthors,
        manuscriptFile: { name: manuscriptFile.name, size: manuscriptFile.size },
        sourceFile: manuscriptFile,
        supplementaryFiles: suppFiles.map((sf) => ({ name: sf.name, size: sf.size })),
        coiList,
      });
      if (!newId) return;

      navigate(`/author/submit/success?id=${encodeURIComponent(newId)}`);
    } catch (error) {
      setValidationErrors([
        error instanceof Error
          ? `Could not generate the anonymized review copy: ${error.message}`
          : 'Could not generate the anonymized review copy. Please try again.',
      ]);
    } finally {
      setIsGeneratingReview(false);
    }
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        className="back"
        onClick={() =>
          navigate(Boolean(targetId) ? '/author/conferences' : '/author/dashboard')
        }
      >
        &larr; {targetId ? 'Conferences' : 'My papers'}
      </button>
      <h1>Submit paper</h1>
      <div className="mut">
        {targetConference.acronym} {targetConference.year} &middot; {targetConference.name}
      </div>

      {/* 3-Step Upload-First Indicator */}
      <div className="steps">
        <div className={step === 1 ? 'on' : ''}>1. Upload paper</div>
        <div className={step === 2 ? 'on' : ''}>2. Details and authors</div>
        <div className={step === 3 ? 'on' : ''}>3. Confirm</div>
      </div>

      {submissionDeadlinePassed ? (
        <div className="err">
          <b>Deadline passed.</b> Submissions closed on {submissionDeadline}. New submissions cannot be confirmed while simulated date is {simulatedCurrentDate}.
        </div>
      ) : (
        <div className="alert g">Submissions are open until {submissionDeadline}.</div>
      )}

      {validationErrors.length > 0 && (
        <div className="card space-y-2 border-[#ba1a1a]/30">
          <h2 className="flex items-center gap-2 text-[#93000a]">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>The submission could not be completed</span>
          </h2>
          {validationErrors.map((err, i) => (
            <div key={i} className="err">
              {err}
            </div>
          ))}
        </div>
      )}

      {/* Step 1: Upload Paper */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="card space-y-4">
            <div>
              <h2>Upload manuscript</h2>
              <p className="mut">
                Upload your PDF first. AI will scan the first pages and suggest metadata for you to review on the next step.
              </p>
            </div>

            <FileDropzone
              label={`Manuscript (PDF) * · Max ${maxFileMB} MB`}
              helperText={`PDF only (application/pdf), maximum ${maxFileMB} MB. Double-blind anonymized format required.`}
              maxSizeBytes={maxFileBytes}
              selectedFile={manuscriptFile}
              hideSampleButton
              onFileSelect={(file) => void handleManuscriptAccepted(file)}
              onValidationError={(errMsg) => {
                if (errMsg) {
                  scanRequestRef.current += 1;
                  setManuscriptFile(null);
                  setScanStatus('idle');
                  setScanError('');
                  setAiFilled({});
                  suggestionRequestRef.current += 1;
                  setSuggestedTracks([]);
                  setTrackSuggestionStatus('idle');
                  setValidationErrors([errMsg]);
                }
              }}
              onClear={() => {
                scanRequestRef.current += 1;
                setManuscriptFile(null);
                setScanStatus('idle');
                setScanError('');
                setAiFilled({});
                suggestionRequestRef.current += 1;
                setSuggestedTracks([]);
                setTrackSuggestionStatus('idle');
                setValidationErrors([]);
              }}
            />

            {/* 4 Simulated-file Test Buttons for Demo */}
            <div className="bg-[#f2f4f6] border border-[#E3E7EC] rounded-xl p-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#434653] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#0045b7]" />
                <span>Simulated test files (demo scenarios)</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn o s"
                  disabled={scanStatus === 'scanning'}
                  onClick={() => handleSimulatedFile(createSampleManuscriptFile())}
                >
                  Sample manuscript PDF
                </button>
                <button
                  type="button"
                  className="btn o s"
                  disabled={scanStatus === 'scanning'}
                  onClick={() => handleSimulatedFile(createScannedManuscriptFile())}
                >
                  Scanned PDF (extraction fails)
                </button>
                <button
                  type="button"
                  className="btn o s"
                  disabled={scanStatus === 'scanning'}
                  onClick={() => handleSimulatedFile(createOversizedManuscriptFile(maxFileBytes))}
                >
                  Oversized file ({Math.round(maxFileMB + 2)} MB)
                </button>
                <button
                  type="button"
                  className="btn o s"
                  disabled={scanStatus === 'scanning'}
                  onClick={() => handleSimulatedFile(createNonPdfManuscriptFile())}
                >
                  Non-PDF file (.docx)
                </button>
              </div>
            </div>

            {/* AI Scan Status Feedback */}
            {scanStatus === 'scanning' && (
              <div className="alert flex items-center gap-2.5 m-0">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>AI is scanning your paper…</span>
              </div>
            )}

            {scanStatus === 'done' && (
              <div className="alert g flex items-start gap-2.5 m-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <b>AI scan done.</b> The details on the next step are prefilled &mdash; you remain responsible and can edit everything.
                </div>
              </div>
            )}

            {scanStatus === 'failed' && (
              <div className="alert flex items-start gap-2.5 m-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  {scanError || 'AI could not read this paper. You can enter the details yourself on the next step.'}
                </div>
              </div>
            )}
          </div>

          {/* Optional Supplementary Files */}
          <div className="card space-y-3">
            <div>
              <h2>Supplementary files (optional)</h2>
              <p className="mut">Attach datasets, appendices, or reproducibility code bundles if applicable.</p>
            </div>
            <input
              ref={suppInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                handleAddSupplementaryFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsSuppDragOver(true);
              }}
              onDragLeave={() => setIsSuppDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsSuppDragOver(false);
                handleAddSupplementaryFiles(e.dataTransfer.files);
              }}
              onClick={() => suppInputRef.current?.click()}
              className={`drop flex items-center justify-center gap-2 p-5 ${
                isSuppDragOver ? 'border-[#2f5fd0] bg-[#f0f4fc]' : ''
              }`}
            >
              <Paperclip className="w-4 h-4 text-[#0045b7]" />
              <span>Drop supplementary files here, or click to attach (optional)</span>
            </div>

            {suppFiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {suppFiles.map((sf, idx) => (
                  <span
                    key={`${sf.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#f2f4f6] text-[#17233D] border border-[#E3E7EC]"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#0045b7]" />
                    <span>
                      {sf.name} ({(sf.size / 1024).toFixed(0)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => setSuppFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#737685] hover:text-[#ba1a1a] cursor-pointer"
                      aria-label={`Remove ${sf.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn"
              disabled={scanStatus === 'scanning'}
              onClick={handleStep1Continue}
            >
              {scanStatus === 'scanning' ? 'Scanning paper…' : 'Continue'}
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Details & Authors */}
      {step === 2 && (
        <div className="space-y-4">
          {scanStatus === 'done' && (
            <div className="alert flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <b>{AI_DISCLAIMER}</b> Review every badge-marked field and select your conference track below.
              </div>
            </div>
          )}

          <div className="card">
            <h2>Paper details</h2>
            <p className="mut">
              {scanStatus === 'failed'
                ? 'AI extraction could not read this paper. Enter all required submission details manually.'
                : 'Enter or review all manuscript metadata yourself before continuing.'}
            </p>

            <label className="flex items-center gap-2">
              <span>Paper title *</span>
              {aiFilled.title && <AIBadge label="AI filled, please check" />}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                markDirty('title');
              }}
              placeholder="Enter the title of your paper"
            />

            <label className="flex items-center gap-2">
              <span>Abstract *</span>
              {aiFilled.abstract && <AIBadge label="AI filled, please check" />}
            </label>
            <textarea
              rows={4}
              value={abstract}
              onChange={(e) => {
                setAbstract(e.target.value);
                markDirty('abstract');
              }}
              placeholder="Type or paste your abstract"
            />

            <label className="flex items-center gap-2">
              <span>Keywords</span>
              {aiFilled.keywords && <AIBadge label="AI filled, please check" />}
            </label>
            <input
              type="text"
              value={keywordsText}
              onChange={(e) => {
                setKeywordsText(e.target.value);
                markDirty('keywords');
              }}
              placeholder="Separate keywords with commas"
            />

            {/* Suggested Tracks from AI (author must still choose) */}
            {(suggestedTracks.length > 0 || trackSuggestionStatus === 'loading') && (
              <div className="mt-4 p-3 rounded-xl bg-[#f0f4fc] border border-[#d1dcff] space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-semibold text-[#17233D] flex items-center gap-1.5">
                    <span>Suggested conference tracks</span>
                    <AIBadge label="AI filled, please check" />
                  </span>
                  <span className="text-[11px] text-[#434653]">
                    {trackSuggestionStatus === 'loading'
                      ? 'On-device model ranking tracks…'
                      : 'AI suggestion — choose a track below'}
                  </span>
                </div>

                {trackSuggestionStatus === 'loading' && (
                  <div className="flex items-center gap-1.5 text-[11px] text-[#434653]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Preparing semantic suggestions on this device…</span>
                  </div>
                )}

                {trackSuggestionStatus === 'fallback' && (
                  <div className="text-[11px] text-[#434653]">
                    On-device model unavailable &mdash; using keyword matching instead.
                  </div>
                )}

                {suggestedTracks.length > 0 && (
                  <div className="space-y-1.5">
                    {suggestedTracks.map((st) => {
                      const isPicked = track === st.track;
                      return (
                        <div
                          key={st.track}
                          className={`flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border text-xs ${
                            isPicked
                              ? 'bg-white border-[#2f5fd0] shadow-2xs'
                              : 'bg-white/75 border-[#E3E7EC]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[#17233D]">{st.track}</div>
                            <div className="text-[#434653]">{st.reason}</div>
                          </div>
                          <button
                            type="button"
                            className={isPicked ? 'btn s' : 'btn o s'}
                            onClick={() => setTrack(st.track)}
                          >
                            {isPicked ? 'Selected' : 'Select track'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="row">
              <div>
                <label className="flex items-center gap-2">
                  <span>Track *</span>
                </label>
                <select value={track} onChange={(e) => setTrack(e.target.value)}>
                  <option value="">Select a track</option>
                  {tracks.map((tr) => (
                    <option key={tr} value={tr}>
                      {tr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="flex items-center gap-2">
                  <span>Paper type *</span>
                  {aiFilled.paperType && <AIBadge label="AI filled, please check" />}
                </label>
                <select
                  value={paperType}
                  onChange={(e) => {
                    setPaperType(e.target.value);
                    markDirty('paperType');
                  }}
                >
                  <option value="">Select paper type</option>
                  {paperTypes.map((pt) => (
                    <option key={pt} value={pt}>
                      {pt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Authors Card */}
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 flex-wrap">
                <span>Authors</span>
                <span className="mut">
                  {1 + coAuthors.length} of {maxAuthors} authors
                </span>
                {aiFilled.coAuthors && <AIBadge label="AI filled, please check" />}
              </h2>
              <button type="button" className="btn o s" onClick={handleAddCoAuthor}>
                + Add co-author
              </button>
            </div>
            <p className="mut">
              Author 1 is always your account. Enter each co-author&rsquo;s email and click Check to look up registered AICMS users, or enter their details manually.
            </p>

            {/* Author 1 (Always read-only logged-in user) */}
            <div className="mt-3 p-3.5 rounded-xl bg-[#f8f9fb] border border-[#E3E7EC]">
              <b>Author 1 &middot; You (corresponding author)</b>
              <label>Full name</label>
              <input type="text" value={currentUser?.name || ''} readOnly />
              <div className="row">
                <div>
                  <label>Email</label>
                  <input type="email" value={currentUser?.email || ''} readOnly />
                </div>
                <div>
                  <label>Affiliation</label>
                  <input type="text" value={currentUser?.affiliation || ''} readOnly />
                </div>
                <div>
                  <label>Country</label>
                  <input type="text" value={currentUser?.country || ''} readOnly />
                </div>
              </div>
            </div>

            {coAuthors.map((ca, idx) => (
              <div key={idx} className="mt-4 pt-4 border-t border-[#E3E7EC]">
                <div className="flex justify-between items-center">
                  <b>Co-author {idx + 2}</b>
                  <button
                    type="button"
                    className="link"
                    onClick={() => handleRemoveCoAuthor(idx)}
                  >
                    Remove
                  </button>
                </div>

                <label>Email *</label>
                <div className="row">
                  <input
                    type="email"
                    value={ca.email}
                    onChange={(e) => {
                      markDirty('coAuthors');
                      coAuthorCheckRef.current[idx] = ++coAuthorCheckSeqRef.current;
                      setCoAuthors((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                email: e.target.value,
                                isRegistered: false,
                                checked: false,
                                checking: false,
                                checkError: undefined,
                              }
                            : item
                        )
                      );
                    }}
                    placeholder="coauthor@university.edu"
                  />
                  <button
                    type="button"
                    className="btn o s"
                    style={{ flex: 'none' }}
                    onClick={() => void handleCheckCoAuthor(idx)}
                    disabled={ca.checking}
                  >
                    Check
                  </button>
                </div>

                {ca.checkError && (
                  <div className="err mt-2 mb-0">{ca.checkError}</div>
                )}

                {ca.checked && ca.isRegistered && (
                  <div className="alert g mt-2 mb-0">
                    Registered user found. Details filled from their AICMS account.
                  </div>
                )}

                {ca.checked && !ca.isRegistered && (
                  <div className="mut mt-1.5">
                    Not registered yet &mdash; enter the full name below. We will e-mail an invitation to register
                    when you submit, and the rest of their details are linked after they register.
                  </div>
                )}

                <label>Full name *</label>
                <input
                  type="text"
                  value={ca.name}
                  onChange={(e) => {
                    markDirty('coAuthors');
                    setCoAuthors((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                    );
                  }}
                />
                <div className="row">
                  <div>
                    <label>Affiliation {ca.isRegistered ? '' : '(optional until they register)'}</label>
                    <input
                      type="text"
                      value={ca.affiliation}
                      onChange={(e) => {
                        markDirty('coAuthors');
                        setCoAuthors((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, affiliation: e.target.value } : item
                          )
                        );
                      }}
                    />
                  </div>
                  <div>
                    <label>Country {ca.isRegistered ? '' : '(optional until they register)'}</label>
                    <input
                      type="text"
                      value={ca.country}
                      onChange={(e) => {
                        markDirty('coAuthors');
                        setCoAuthors((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, country: e.target.value } : item
                          )
                        );
                      }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Conflicts of Interest (Add / Remove Chips) */}
          <div className="card space-y-3">
            <div>
              <h2>Conflicts of interest</h2>
              <p className="mut">
                Add institutions, collaborators, or reviewer emails that have a conflict of interest with this submission.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={coiInput}
                onChange={(e) => setCoiInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCoiChip();
                  }
                }}
                placeholder="e.g., Stanford University or reviewer@university.edu"
              />
              <button
                type="button"
                className="btn o s"
                style={{ flex: 'none' }}
                onClick={handleAddCoiChip}
              >
                Add
              </button>
            </div>
            {coiList.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {coiList.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[#d1dcff] text-[#0045b7]"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCoiChip(item)}
                      className="text-[#0045b7] hover:text-[#93000a] cursor-pointer"
                      aria-label={`Remove COI ${item}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <div className="mut">No conflicts of interest added yet.</div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn o"
              onClick={() => {
                setValidationErrors([]);
                setStep(1);
              }}
            >
              Back
            </button>
            <button type="button" className="btn" onClick={handleStep2Continue}>
              Continue
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Confirm */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="card">
            <h2>Check and confirm</h2>
            <p className="mut">
              Review your complete submission below. The system re-validates all conference rules when you confirm.
            </p>
            <div className="kv mt-3">
              <b>Title</b>
              <span>{title}</span>
              <b>Abstract</b>
              <span className="whitespace-pre-wrap">{abstract}</span>
              <b>Track</b>
              <span>{track}</span>
              <b>Paper type</b>
              <span>{paperType}</span>
              <b>Keywords</b>
              <span>{keywordsText || 'None specified'}</span>
              <b>Authors ({1 + coAuthors.length})</b>
              <span className="space-y-1">
                <div>
                  1. {currentUser?.name} ({currentUser?.email}, {currentUser?.affiliation}) &mdash; registered (corresponding)
                </div>
                {coAuthors.map((c, idx) => (
                  <div key={idx}>
                    {idx + 2}. {c.name} ({c.email}
                    {c.affiliation ? `, ${c.affiliation}` : ''}
                    {c.country ? `, ${c.country}` : ''}) &mdash;{' '}
                    {c.isRegistered ? 'registered, will be linked to the paper' : 'not registered, invitation e-mail will be sent'}
                  </div>
                ))}
              </span>
              <b>Conflicts of interest</b>
              <span>{coiList.length > 0 ? coiList.join(', ') : 'None entered'}</span>
              <b>Manuscript PDF</b>
              <span>
                {manuscriptFile
                  ? `${manuscriptFile.name} (${(manuscriptFile.size / (1024 * 1024)).toFixed(2)} MB)`
                  : 'None uploaded'}
              </span>
              <b>Supplementary files</b>
              <span>
                {suppFiles.length > 0
                  ? suppFiles.map((f) => f.name).join(', ')
                  : 'None'}
              </span>
            </div>
            <p className="mut mt-3">
              The system checks PDF format, file size, required fields, author limits, co-author details, and submission deadline when you confirm.
            </p>
            <p className="mut mt-1.5">
              Double-blind review: after you submit, the system automatically creates an anonymized review copy
              (author names, e-mails and affiliations removed). Reviewers only see that copy, never your original file.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn o"
              onClick={() => {
                setValidationErrors([]);
                setStep(2);
              }}
            >
              Back
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleFinalConfirm}
              disabled={isGeneratingReview}
            >
              {isGeneratingReview ? 'Generating anonymized review copy...' : 'Confirm submission'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
