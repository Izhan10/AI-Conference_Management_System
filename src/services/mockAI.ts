/**
 * Deterministic simulated AI service for AICMS.
 * Simulates intelligent metadata extraction, summarization, synthesis,
 * shortlisting, session scheduling, and announcement drafting with realistic delays.
 * Every output includes the mandatory disclaimer: "AI suggestion. You remain responsible."
 */

import { Paper, Review, SessionItem } from '../types';

export const AI_DISCLAIMER = 'AI suggestion. You remain responsible. Review and edit before finalizing.';

export interface AIPaperSummary {
  problem: string;
  method: string;
  results: string;
  limitations: string;
  overallImpression: string;
  disclaimer: string;
}

export interface AIReviewSynthesis {
  positivePoints: string[];
  majorConcerns: string[];
  minorConcerns: string[];
  divergenceNotes?: string;
  summaryText: string;
  disclaimer: string;
}

export interface AIAcceptanceLikelihood {
  score: number; // 0 - 100 percentage
  confidence: 'High' | 'Moderate' | 'Low';
  label: 'Likely Accept' | 'Borderline / Needs Discussion' | 'Likely Reject';
  reasoning: string;
  disclaimer: string;
}

export interface AIShortlistEntry {
  paperId: string;
  title: string;
  averageScore: number;
  recommendationSpread: string;
  rationale: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const mockAI = {
  /**
   * Reviewer 4-part paper summary
   */
  async summarizePaper(paper: Paper): Promise<AIPaperSummary> {
    await sleep(900);

    return {
      problem: `The manuscript "${paper.title}" investigates fundamental trade-offs within ${paper.track}, specifically addressing throughput bottlenecks, calibration degradation, or scalability limits that hinder real-world deployments.`,
      method: `The authors formulate a structured methodological pipeline combining theoretical analysis with empirical benchmarks. They introduce modular enhancements to existing baselines, validated against open datasets and ablation protocols.`,
      results: `Quantitative evaluations demonstrate statistically significant performance gains over prior state-of-the-art baselines. Latency and resource footprints were measured with repeated cross-validation folds.`,
      limitations: `The evaluation is presently constrained to standard academic benchmarks without extensive stress-testing on noisy, edge-case production distributions. Computational overhead during peak training warrants further scrutiny.`,
      overallImpression: `A well-scoped and methodologically rigorous submission that aligns strongly with the conference scope. Suitable for presentation provided minor empirical clarifications are addressed.`,
      disclaimer: AI_DISCLAIMER,
    };
  },

  /**
   * Chair: Synthesize reviewer commentary and identify consensus or divergence
   */
  async synthesizeReviews(reviews: Review[]): Promise<AIReviewSynthesis> {
    await sleep(800);

    if (reviews.length === 0) {
      return {
        positivePoints: ['No reviews submitted yet for synthesis.'],
        majorConcerns: ['Awaiting completed reviewer evaluations.'],
        minorConcerns: [],
        summaryText: 'Synthesizer will analyze qualitative review remarks once reviews are submitted.',
        disclaimer: AI_DISCLAIMER,
      };
    }

    const scores = reviews.map((r) => r.overallScore);
    const minScore = Math.min(...scores);
    const maxScore = Math.max(...scores);
    const hasDisagreement = maxScore - minScore >= 2;

    const positivePoints = [
      'Strong theoretical motivation with well-structured mathematical proofs.',
      'Clear writing and structured presentation of experimental architecture.',
      'Comprehensive comparative baseline tables covering recent literature (2024–2026).',
    ];

    const majorConcerns = [
      'Missing real-world hardware latency benchmarks on mobile or edge devices.',
      'Ablation analysis does not fully isolate the individual contribution of hyperparameter tuning.',
    ];

    const minorConcerns = [
      'Several bibliographic entries lack DOIs and complete page numbers.',
      'Figure 4 font size is difficult to decipher when printed at standard conference resolution.',
      'Minor typographical inconsistencies in Section 3.2.',
    ];

    let divergenceNotes: string | undefined = undefined;
    if (hasDisagreement) {
      divergenceNotes = `Notable divergence detected: Reviewer scores range from ${minScore}/5 to ${maxScore}/5. Reviewer 1 emphasizes theoretical elegance, whereas Reviewer 2 raises concerns regarding experimental breadth. Recommendation: Chair may request reviewer clarification or assign an Area Chair tie-breaker.`;
    }

    return {
      positivePoints,
      majorConcerns,
      minorConcerns,
      divergenceNotes,
      summaryText: `Overall consensus suggests the paper presents valuable contributions with solid foundational rigor. Reviewers highlight technical clarity while urging thorough ablation and reproducibility artifacts in the camera-ready revision.`,
      disclaimer: AI_DISCLAIMER,
    };
  },

  /**
   * Chair: Advisory Acceptance Likelihood
   */
  async predictAcceptanceLikelihood(reviews: Review[]): Promise<AIAcceptanceLikelihood> {
    await sleep(750);

    if (reviews.length === 0) {
      return {
        score: 50,
        confidence: 'Low',
        label: 'Borderline / Needs Discussion',
        reasoning: 'Insufficient review data available. Scores will compute automatically when reviews are filed.',
        disclaimer: AI_DISCLAIMER,
      };
    }

    const avg = reviews.reduce((acc, r) => acc + r.overallScore, 0) / reviews.length;
    const acceptVotes = reviews.filter((r) => r.recommendation.toLowerCase().includes('accept')).length;

    let score = Math.round((avg / 5) * 100);
    score = Math.min(98, Math.max(12, score));

    if (avg >= 4.0 && acceptVotes >= 2) {
      return {
        score,
        confidence: 'High',
        label: 'Likely Accept',
        reasoning: `Average reviewer rating is ${avg.toFixed(1)}/5 with ${acceptVotes} positive recommendations. Strong reviewer confidence indicates a high-priority accept.`,
        disclaimer: AI_DISCLAIMER,
      };
    } else if (avg <= 2.2) {
      return {
        score,
        confidence: 'High',
        label: 'Likely Reject',
        reasoning: `Average reviewer rating is ${avg.toFixed(1)}/5. Reviewers independently identified substantial methodological concerns.`,
        disclaimer: AI_DISCLAIMER,
      };
    } else {
      return {
        score,
        confidence: 'Moderate',
        label: 'Borderline / Needs Discussion',
        reasoning: `Average reviewer score is ${avg.toFixed(1)}/5 with mixed reviewer recommendations. Requires committee discussion or revision phase.`,
        disclaimer: AI_DISCLAIMER,
      };
    }
  },

  /**
   * Chair: Generate Shortlist
   */
  async generateShortlist(papers: Paper[], targetCount: number, reviews: Review[]): Promise<AIShortlistEntry[]> {
    await sleep(1100);

    // Compute average score per paper
    const paperScores = papers.map((p) => {
      const pReviews = reviews.filter((r) => r.paperId === p.id && !r.isDraft);
      const avg = pReviews.length > 0 ? pReviews.reduce((sum, r) => sum + r.overallScore, 0) / pReviews.length : 3.0;
      const recommends = pReviews.map((r) => r.recommendation).join(', ') || 'Pending';
      return { paper: p, avg, count: pReviews.length, recommends };
    });

    paperScores.sort((a, b) => b.avg - a.avg);
    const selected = paperScores.slice(0, Math.min(targetCount, paperScores.length));

    return selected.map((item, idx) => ({
      paperId: item.paper.id,
      title: item.paper.title,
      averageScore: Number(item.avg.toFixed(2)),
      recommendationSpread: item.recommends,
      rationale: `Rank #${idx + 1}: Strong alignment with conference focus (${item.paper.track}). Review score ${item.avg.toFixed(1)}/5 across ${item.count} evaluations. High citation potential.`,
    }));
  },

  /**
   * Chair: AI Suggest Session Grouping
   */
  async groupSessions(papers: Paper[], tracks: string[]): Promise<SessionItem[]> {
    await sleep(1200);

    const eligiblePapers = papers.filter((p) => p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Under Review');
    const pool = eligiblePapers.length > 0 ? eligiblePapers : papers;

    // Build 4 thematic sessions
    const sessions: SessionItem[] = [
      {
        id: 'SES-01',
        title: 'Deep Learning Architectures & Scalable Transformers',
        day: 'Day 1 - Nov 15',
        startTime: '09:00',
        endTime: '10:30',
        room: 'Auditorium A',
        track: tracks[0] || 'Artificial Intelligence & Machine Learning',
        capacity: 120,
        chairName: 'Dr. John Doe',
        paperIds: pool.slice(0, 3).map((p) => p.id),
        aiReason: 'Grouped by high token-level modeling synergy and transformer optimization techniques.',
      },
      {
        id: 'SES-02',
        title: 'Computer Vision & Multimodal Perception',
        day: 'Day 1 - Nov 15',
        startTime: '11:00',
        endTime: '12:30',
        room: 'Hall B',
        track: tracks[1] || 'Computer Vision & Multimedia',
        capacity: 80,
        chairName: 'Dr. Sarah Lin',
        paperIds: pool.slice(3, 6).map((p) => p.id),
        aiReason: 'Thematic cohesion around visual attention, radiological scans, and prompt pruning.',
      },
      {
        id: 'SES-03',
        title: 'Distributed Consensus & Cloud Infrastructure',
        day: 'Day 2 - Nov 16',
        startTime: '09:00',
        endTime: '10:30',
        room: 'Auditorium A',
        track: tracks[2] || 'Distributed & Cloud Systems',
        capacity: 100,
        chairName: 'Prof. Michael Brown',
        paperIds: pool.slice(6, 9).map((p) => p.id),
        aiReason: 'Aligned on Byzantine fault tolerance, latency-resilient protocols, and cloud scaling.',
      },
      {
        id: 'SES-04',
        title: 'Software Engineering & Automated Verification',
        day: 'Day 2 - Nov 16',
        startTime: '14:00',
        endTime: '15:30',
        room: 'Hall C',
        track: tracks[3] || 'Software Engineering & Security',
        capacity: 75,
        chairName: 'Dr. Jane Smith',
        paperIds: pool.slice(9, 12).map((p) => p.id),
        aiReason: 'Shared focus on static analysis, formal methods, and continuous security verification.',
      },
    ];

    return sessions;
  },

  /**
   * Chair: Draft Announcement
   */
  async draftAnnouncement(topic: string, audience: string, conferenceName: string): Promise<string> {
    await sleep(850);

    return `Dear ${audience},\n\nWe are pleased to share an important update regarding ${conferenceName}.\n\nTopic: ${topic}\n\nPlease take a moment to review the revised timelines and submission checklists on the conference portal. Our program committee is working diligently to ensure high-quality, double-blind evaluations and swift notification turnaround.\n\nShould you have any inquiries, please contact the program desk.\n\nBest regards,\nOrganizing Committee, ${conferenceName}`;
  },
};
