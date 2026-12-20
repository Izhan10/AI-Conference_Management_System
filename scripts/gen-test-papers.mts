/**
 * Generates a small, topic-distinct set of text-based test manuscripts for
 * Part D verification (eval harness + browser upload checks).
 *
 * Usage: npx tsx scripts/gen-test-papers.mts
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPdfBytes, type PdfLine } from '../src/services/mockFiles.ts';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(projectRoot, 'test-papers');

interface PaperSpec {
  file: string;
  expectedTrack: string;
  title: string;
  authors: { name: string; email: string; affiliation: string }[];
  abstract: string;
  keywords: string[];
  sections: { heading: string; paragraphs: string[] }[];
}

const papers: PaperSpec[] = [
  {
    file: '01_llm_calibration.pdf',
    expectedTrack: 'Artificial Intelligence & Machine Learning',
    title: 'Calibrated Uncertainty Estimation for Retrieval-Augmented Language Models',
    authors: [
      { name: 'Sarah Lin', email: 's.lin@stanford.edu', affiliation: 'Stanford University' },
      { name: 'Bilal Farooq', email: 'b.farooq@cust.edu.pk', affiliation: 'Capital University of Science and Technology' },
      { name: 'Amina Yusuf', email: 'a.yusuf@oxford.ac.uk', affiliation: 'University of Oxford' },
    ],
    abstract:
      'Retrieval-augmented generation reduces hallucinations in large language models by grounding answers in external documents, yet confidence calibration remains a critical challenge in safety-critical deployments. We introduce CalibRAG, a dual-stage post-hoc calibration framework that evaluates retrieval document density and token-level logit entropy. Evaluated on HotpotQA and BioASQ benchmarks, CalibRAG reduces expected calibration error by 34.2 percent while preserving exact-match accuracy. Our analysis further shows that retrieval overlap and model uncertainty are complementary signals for reliable natural language processing pipelines.',
    keywords: [
      'Retrieval-Augmented Generation',
      'Uncertainty Estimation',
      'Model Calibration',
      'Natural Language Processing',
    ],
    sections: [
      {
        heading: '1 Introduction',
        paragraphs: [
          'Large language models are increasingly deployed in question answering systems where users need calibrated confidence signals. Retrieval-augmented generation combines a retriever with a generative language model, but the resulting pipeline can be overconfident when retrieved passages are noisy or contradictory. This paper studies uncertainty estimation and model calibration for retrieval-augmented natural language processing.',
          'We argue that calibration for generative AI systems must be retrieval-aware. A model that grounds its answers in external evidence should express lower confidence when the retrieved documents disagree or when the answer spans are unstable across passages.',
        ],
      },
      {
        heading: '2 Method',
        paragraphs: [
          'CalibRAG trains a lightweight calibration head on held-out queries. The head consumes token-level entropy, retrieval document density, rank agreement, and answer span stability. A temperature scaling stage maps the fused score to a calibrated probability. The method requires no retraining of the underlying language model and can be applied to any transformer-based reader.',
          'The calibration head is optimized with a proper scoring rule that combines negative log-likelihood with a Brier decomposition term. We also introduce a retrieval-overlap feature that measures how many retrieved passages support the generated answer.',
        ],
      },
      {
        heading: '3 Experiments',
        paragraphs: [
          'We evaluate on HotpotQA, BioASQ, and a held-out internal corpus of scientific questions. Metrics include expected calibration error, Brier score, exact match, and answer coverage. All experiments use a fixed retrieval index and report averages over five random seeds.',
          'Across every benchmark, CalibRAG improves calibration without reducing accuracy. Ablations show that retrieval density contributes the largest improvement on multi-hop questions, whereas span stability is most useful for biomedical queries. The method adds negligible inference latency.',
        ],
      },
      {
        heading: '4 Conclusion',
        paragraphs: [
          'We presented a retrieval-aware calibration framework for language models. Experiments across question answering benchmarks show improved uncertainty estimates without sacrificing accuracy. The approach provides a practical path toward safer natural language processing systems that communicate confidence honestly.',
        ],
      },
    ],
  },
  {
    file: '02_medical_image_segmentation.pdf',
    expectedTrack: 'Computer Vision & Multimedia',
    title: 'Uncertainty-Aware Segmentation of Brain Tumors in Multimodal MRI',
    authors: [
      { name: 'Ayesha Khan', email: 'ayesha.khan@aku.edu', affiliation: 'Aga Khan University' },
      { name: 'Daniel Weber', email: 'd.weber@tum.de', affiliation: 'Technical University of Munich' },
    ],
    abstract:
      'Automated image segmentation of brain tumors from magnetic resonance imaging is essential for treatment planning, yet deep networks often produce overconfident masks in ambiguous regions. We propose a multimodal encoder-decoder that fuses T1, T2 and FLAIR sequences and estimates voxel-wise predictive uncertainty. On the BraTS benchmark our method improves the Dice score by 2.8 points and substantially reduces false positives near tumor boundaries. Ablation experiments show that multimodal fusion and uncertainty-guided refinement are both critical for reliable medical imaging pipelines.',
    keywords: [
      'Medical Imaging',
      'Image Segmentation',
      'Multimodal Learning',
      'Object Detection',
    ],
    sections: [
      {
        heading: '1 Introduction',
        paragraphs: [
          'Magnetic resonance imaging is the standard modality for diagnosing and monitoring brain tumors. Radiologists must delineate tumor sub-regions across several contrast sequences, a task that is time-consuming and subject to inter-observer variability. Automated image segmentation can accelerate this workflow and support reproducible measurements.',
          'Recent convolutional neural networks and vision transformers achieve strong segmentation accuracy on benchmark datasets. However, these models are typically trained with pixel-wise cross-entropy and produce poorly calibrated confidence maps, which limits their clinical adoption.',
        ],
      },
      {
        heading: '2 Method',
        paragraphs: [
          'Our architecture processes each MRI sequence with a shared vision transformer backbone and fuses features through a cross-modal attention module. A lightweight uncertainty head predicts voxel-wise variance, which is used to refine the segmentation boundary during a second pass. Multimodal learning allows the network to exploit complementary contrast information from T1, T2 and FLAIR images.',
          'We train the model with a combination of Dice loss, focal cross-entropy and a heteroscedastic uncertainty objective. Image segmentation masks are refined using uncertainty-guided morphological smoothing, and an auxiliary object detection head localizes the tumor core before dense prediction.',
        ],
      },
      {
        heading: '3 Experiments',
        paragraphs: [
          'We evaluate on the BraTS brain tumor segmentation challenge using five-fold cross-validation. We compare against U-Net, nnU-Net and a Swin transformer baseline using the Dice similarity coefficient and the 95th percentile Hausdorff distance. Our method achieves state-of-the-art results on whole-tumor, tumor-core and enhancing-tumor regions.',
          'Visualizations of medical imaging predictions show that the uncertainty maps highlight ambiguous boundaries and necrotic tissue. Downstream analysis demonstrates that uncertainty-guided triage reduces the number of slices requiring manual review by 21 percent.',
        ],
      },
      {
        heading: '4 Conclusion',
        paragraphs: [
          'We introduced an uncertainty-aware multimodal network for brain tumor image segmentation. By combining cross-modal attention with voxel-wise uncertainty estimation, the model improves both overlap accuracy and boundary quality. Future work will extend the approach to three-dimensional video-like perfusion imaging and other medical imaging tasks.',
        ],
      },
    ],
  },
  {
    file: '03_federated_edge_learning.pdf',
    expectedTrack: 'Distributed & Cloud Systems',
    title: 'Communication-Efficient Federated Learning for Edge Intelligence on Resource-Constrained Devices',
    authors: [
      { name: 'Mei Chen', email: 'mei.chen@nus.edu.sg', affiliation: 'National University of Singapore' },
      { name: 'Omar Haddad', email: 'o.haddad@kaust.edu.sa', affiliation: 'King Abdullah University of Science and Technology' },
    ],
    abstract:
      'Federated learning enables collaborative model training across mobile and edge devices without centralizing sensitive data, but frequent model updates create a severe communication bottleneck in cloud and edge computing environments. We present FedEdge, a communication-efficient protocol that combines gradient sparsification, secure aggregation and asynchronous client participation. On non-IID vision and language benchmarks, FedEdge reduces uplink traffic by 87 percent while matching the accuracy of synchronous federated averaging. Our results demonstrate that secure, privacy-preserving distributed training is practical on resource-constrained devices with intermittent connectivity.',
    keywords: [
      'Federated Learning',
      'Edge Computing',
      'Distributed Training',
      'Secure Aggregation',
    ],
    sections: [
      {
        heading: '1 Introduction',
        paragraphs: [
          'Modern cloud computing platforms increasingly push machine learning inference and training toward the network edge. Edge devices such as smartphones, wearables and embedded gateways generate rich local data, yet privacy regulations and bandwidth limits make it impractical to upload raw samples to a centralized data center. Federated learning addresses this problem by training a shared model on decentralized data.',
          'Deploying federated learning at scale introduces systems challenges: clients have heterogeneous hardware, unreliable wireless links and non-independent data distributions. In addition, uplink bandwidth is scarce, so naive synchronous aggregation stalls when a single slow client is unavailable.',
        ],
      },
      {
        heading: '2 System Design',
        paragraphs: [
          'FedEdge is built around a three-tier edge computing architecture. Edge gateways aggregate updates from nearby devices, regional cloud nodes perform secure aggregation, and a central coordinator maintains the global model. Each client sparsifies its update by keeping only the top-k gradients and encodes the indices with a compact bitmask.',
          'The protocol supports fault tolerance through stale-update accounting and asynchronous participation. Microservices at the regional tier detect disconnected clients and redistribute their work, while a serverless component scales aggregation workers during traffic bursts. Privacy-preserving noise and cryptographic masking ensure that individual updates remain hidden during secure aggregation.',
        ],
      },
      {
        heading: '3 Evaluation',
        paragraphs: [
          'We simulate a federated testbed with 500 edge clients and heterogeneous network profiles, including 3G, Wi-Fi and low-power wide-area links. Federated learning workloads include image classification and next-word prediction. We measure wall-clock convergence time, uplink traffic, energy consumption and final accuracy under non-IID data partitions.',
          'FedEdge reaches target accuracy with 87 percent less uplink traffic than federated averaging and completes training 2.4 times faster under straggler-heavy conditions. Ablation studies confirm that gradient sparsification, asynchronous aggregation and fault-tolerant scheduling each contribute to the improvement. The protocol also remains stable when 30 percent of clients drop out during a round.',
        ],
      },
      {
        heading: '4 Conclusion',
        paragraphs: [
          'We presented a communication-efficient and privacy-preserving federated learning system for edge intelligence. By combining sparsification, secure aggregation and fault-tolerant scheduling, FedEdge makes distributed training feasible on resource-constrained devices and unreliable networks. Future work will explore cross-silo federated learning across cloud regions and hardware-aware client selection.',
        ],
      },
    ],
  },
  {
    file: '04_vulnerability_detection.pdf',
    expectedTrack: 'Software Engineering & Security',
    title: 'Static Program Analysis for Detecting Memory-Safety Vulnerabilities in Rust and C',
    authors: [
      { name: 'Lucas Meyer', email: 'l.meyer@ethz.ch', affiliation: 'ETH Zurich' },
      { name: 'Priya Nair', email: 'priya.nair@iitb.ac.in', affiliation: 'Indian Institute of Technology Bombay' },
    ],
    abstract:
      'Memory-safety vulnerabilities such as buffer overflows and use-after-free errors remain a leading source of security incidents in systems software. We present SafeScan, a compositional static program analysis that combines symbolic execution, abstract interpretation and lightweight fuzzing to detect vulnerabilities across C and Rust codebases. In a large-scale evaluation on open-source projects, SafeScan discovers 47 previously unknown vulnerabilities with a low false-positive rate. Our software testing framework also produces reproducible proof-of-concept inputs, enabling developers to patch security flaws before deployment.',
    keywords: [
      'Vulnerability Detection',
      'Program Analysis',
      'Software Testing',
      'Static Analysis',
    ],
    sections: [
      {
        heading: '1 Introduction',
        paragraphs: [
          'Software systems written in C and C++ routinely suffer from memory corruption bugs that attackers exploit to execute arbitrary code or leak sensitive data. Despite decades of research, software testing and vulnerability detection tools still miss many security flaws because they analyze functions in isolation and struggle with complex pointer arithmetic.',
          'Rust promises memory safety through its ownership type system, yet unsafe blocks and foreign function interfaces can reintroduce classic vulnerabilities. A practical program analysis must therefore reason about both languages and about the boundary between safe and unsafe code.',
        ],
      },
      {
        heading: '2 Approach',
        paragraphs: [
          'SafeScan builds a compositional summary of each function using abstract interpretation over intervals, points-to sets and taint labels. Summaries are consumed by a symbolic execution engine that explores error paths and generates path constraints for potential buffer overflows, double frees and use-after-free bugs. A coverage-guided fuzzer validates candidate reports and filters false positives.',
          'The analysis is interprocedural and context-sensitive, which is essential for tracking untrusted input from network parsers into memory allocation sites. We also model common cryptographic APIs and flag misuse patterns such as static initialization vectors and weak random number generators. The tool integrates with continuous integration pipelines and reports findings in the SARIF format.',
        ],
      },
      {
        heading: '3 Evaluation',
        paragraphs: [
          'We evaluate SafeScan on the Juliet test suite and on twelve open-source C and Rust projects totaling 4.2 million lines of code. Compared with three static analysis baselines, SafeScan achieves higher recall on memory-safety vulnerabilities while reducing false positives by 38 percent. During a coordinated disclosure process, 47 previously unknown vulnerabilities were confirmed and patched by maintainers.',
          'A case study on a widely used TLS library shows that SafeScan pinpoints a certificate parsing flaw in under nine minutes. We also measure the impact of symbolic execution depth and fuzzing budget on vulnerability detection accuracy, and we discuss the security implications of our findings.',
        ],
      },
      {
        heading: '4 Conclusion',
        paragraphs: [
          'We introduced SafeScan, a compositional static analysis and software testing framework for memory-safety vulnerability detection. By combining abstract interpretation, symbolic execution and fuzzing, the tool finds real security bugs with manageable false-positive rates. Future work will extend the analysis to concurrency bugs such as data races and deadlocks.',
        ],
      },
    ],
  },
  {
    file: '05_hci_accessibility.pdf',
    expectedTrack: 'Human-Computer Interaction',
    title: 'Co-Designing Accessible Voice Interfaces with Older Adults: A Longitudinal Usability Study',
    authors: [
      { name: 'Hannah Brooks', email: 'h.brooks@ucl.ac.uk', affiliation: 'University College London' },
      { name: 'Kenji Sato', email: 'k.sato@u-tokyo.ac.jp', affiliation: 'University of Tokyo' },
    ],
    abstract:
      'Voice assistants have the potential to support independent living for older adults, yet many conversational interfaces are difficult to learn and poorly suited to age-related changes in hearing, memory and speech. We report a twelve-month participatory design and usability study with 36 older adults, combining co-design workshops, diary studies and repeated interaction design probes. Our findings reveal that accessible voice interfaces require predictable turn-taking, confirmatory feedback and personalized repair strategies. We contribute a set of design guidelines and an evaluation toolkit for human-computer interaction researchers and practitioners.',
    keywords: [
      'Accessibility',
      'Usability',
      'Interaction Design',
      'User Studies',
    ],
    sections: [
      {
        heading: '1 Introduction',
        paragraphs: [
          'Voice user interfaces are increasingly embedded in smart speakers, mobile phones and telehealth platforms. For older adults, hands-free interaction can reduce barriers associated with small touch targets and complex menus. However, usability studies frequently report frustration when voice assistants misinterpret speech or fail to recover gracefully from errors.',
          'Human-computer interaction research has explored accessibility for older users in graphical interfaces, but conversational interaction design raises new questions about turn-taking, memory load and trust. This paper reports a longitudinal study that involved older adults as co-designers rather than passive evaluation participants.',
        ],
      },
      {
        heading: '2 Study Design',
        paragraphs: [
          'We recruited 36 participants aged 65 to 84 from urban and rural community centers. The study combined four co-design workshops, a twelve-week diary study and a controlled usability evaluation with three voice assistant prototypes. Participants completed tasks such as medication reminders, appointment scheduling and emergency contact calls.',
          'Our interaction design probes varied the verbosity of confirmations, the availability of spoken help and the strategy used to repair misunderstandings. Semi-structured interviews and thematic analysis were used to understand how participants experienced accessibility, agency and privacy. We also measured task completion time, error recovery rate and perceived usability with validated questionnaires.',
        ],
      },
      {
        heading: '3 Findings',
        paragraphs: [
          'Three themes emerged from the user studies. First, participants valued predictable confirmations that repeated critical information without slowing down simple commands. Second, recovery from recognition errors was the most important determinant of continued use: participants wanted the system to ask focused clarification questions rather than repeat the entire prompt. Third, participants expressed concern about who could hear their voice data and requested clear privacy controls.',
          'A comparison of the three prototypes showed that a mixed-initiative repair strategy improved task completion by 29 percent over a baseline that simply repeated the original question. Participants with mild hearing loss benefited most from adjustable speech rate and visual captions on a paired display. These results inform practical accessibility guidelines for voice interaction design.',
        ],
      },
      {
        heading: '4 Discussion',
        paragraphs: [
          'Our findings suggest that accessible voice interfaces should be designed for repair, not just recognition accuracy. Co-design sessions revealed that older adults bring rich strategies from human conversation and expect assistants to acknowledge confusion. We discuss how usability testing methods can be adapted to capture longitudinal learning effects and how human-AI interaction can support dignity and independence.',
          'We conclude with recommendations for designers, a summary of our evaluation toolkit, and directions for future work on multimodal feedback and caregiver involvement.',
        ],
      },
    ],
  },
  {
    file: '06_video_multimodal.pdf',
    expectedTrack: 'Computer Vision & Multimedia',
    title: 'Temporal Object Detection and Action Recognition in Egocentric Video with Multimodal Transformers',
    authors: [
      { name: 'Sofia Rossi', email: 's.rossi@polimi.it', affiliation: 'Politecnico di Milano' },
      { name: 'Arjun Patel', email: 'arjun.patel@iisc.ac.in', affiliation: 'Indian Institute of Science' },
    ],
    abstract:
      'Egocentric video captured by wearable cameras provides a first-person view of human activity, but object detection and action recognition are challenging due to motion blur, occlusion and rapid viewpoint changes. We introduce EgoFormer, a multimodal transformer that jointly models video frames, optical flow and narration text for temporally consistent understanding. EgoFormer achieves state-of-the-art results on Ego4D and Epic-Kitchens for temporal object detection and action anticipation. Our ablation study shows that cross-modal attention between visual tokens and narration significantly improves recognition of rare actions, highlighting the value of multimodal learning for multimedia applications.',
    keywords: [
      'Video Understanding',
      'Object Detection',
      'Multimodal Learning',
      'Action Recognition',
    ],
    sections: [
      {
        heading: '1 Introduction',
        paragraphs: [
          'Wearable cameras and smart glasses are generating a growing volume of egocentric video. Unlike third-person recordings, first-person video exhibits frequent camera motion, hands interacting with objects and severe occlusion. These characteristics make image and video understanding difficult for models trained on static web images.',
          'Recent multimodal learning approaches align visual features with language and audio, enabling transfer across tasks. Yet most video transformers process short clips independently and ignore long-range temporal context. Action recognition and object detection in particular benefit from reasoning about what happened before and after a frame.',
        ],
      },
      {
        heading: '2 Method',
        paragraphs: [
          'EgoFormer is a unified video-language architecture. A vision transformer backbone extracts spatial tokens from sampled frames, while a lightweight optical-flow stream supplies motion cues. A text encoder embeds automatically generated narration and speech transcripts. Cross-modal attention layers then fuse visual, motion and textual tokens into a shared representation for temporal object detection and action recognition.',
          'To handle long videos efficiently, we introduce a memory bank that summarizes past clips and attends to them with a sparse attention pattern. Object detection queries are decoded with a DETR-style set predictor, while action labels are predicted with a temporal localization head. The model is trained end-to-end with a combination of detection, classification and contrastive alignment losses.',
        ],
      },
      {
        heading: '3 Experiments',
        paragraphs: [
          'We evaluate EgoFormer on the Ego4D and Epic-Kitchens benchmarks for temporal object detection, action recognition and action anticipation. Compared with strong image-based and video-only baselines, our multimodal model improves mean average precision by 3.6 points and top-1 action recognition accuracy by 4.1 points.',
          'Ablation studies confirm that optical flow helps with fast camera motion, while narration text is especially valuable for rare fine-grained actions. We also analyze multimedia retrieval using EgoFormer features, showing improved video-to-text search on Ego4D. Qualitative results demonstrate temporally consistent object tracks under heavy occlusion.',
        ],
      },
      {
        heading: '4 Conclusion',
        paragraphs: [
          'We presented EgoFormer, a multimodal transformer for temporal object detection and action recognition in egocentric video. By jointly modeling frames, motion and narration, the model achieves accurate and temporally consistent video understanding. Future work will explore on-device streaming inference and interactive video summarization.',
        ],
      },
    ],
  },
];

const wrap = (text: string, maxChars: number): string[] => {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) current = word;
    else if (current.length + 1 + word.length <= maxChars) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
};

const buildPaperPdf = (paper: PaperSpec): Uint8Array => {
  const lines: PdfLine[] = [
    { text: 'AICMS 2026  |  Research Submission', fontSize: 9, bold: true },
    ...wrap(paper.title, 58).map((text, index) => ({
      text,
      fontSize: 20,
      bold: true,
      spacingBefore: index === 0 ? 10 : 0,
    })),
    {
      text: paper.authors.map((author) => author.name).join(', '),
      fontSize: 11,
      spacingBefore: 14,
    },
    {
      text: Array.from(new Set(paper.authors.map((author) => author.affiliation))).join('; '),
      fontSize: 10,
    },
    {
      text: paper.authors.map((author) => author.email).join('; '),
      fontSize: 10,
    },
    { text: 'Abstract', fontSize: 12, bold: true, spacingBefore: 16 },
    ...wrap(paper.abstract, 88).map((text) => ({ text, fontSize: 10 })),
    {
      text: `Keywords: ${paper.keywords.join(', ')}`,
      fontSize: 10,
      spacingBefore: 10,
    },
  ];

  for (const section of paper.sections) {
    lines.push({ text: section.heading, fontSize: 12, bold: true, spacingBefore: 14 });
    for (const paragraph of section.paragraphs) {
      lines.push(
        ...wrap(paragraph, 88).map((text) => ({ text, fontSize: 10 }))
      );
    }
  }

  // Six pages -> the extractor resolves this as a Full Paper.
  return buildPdfBytes(paper.title, lines, 6);
};

const main = async () => {
  await mkdir(outDir, { recursive: true });

  for (const paper of papers) {
    const bytes = buildPaperPdf(paper);
    await writeFile(join(outDir, paper.file), bytes);
    console.log(`wrote ${paper.file} (${(bytes.length / 1024).toFixed(1)} KB)`);
  }

  // Text-less PDF: extraction must fail and send the author to manual entry.
  const scanned = buildPdfBytes('Scanned manuscript', [{ text: '', fontSize: 10 }], 1);
  await writeFile(join(outDir, '07_scanned_no_text.pdf'), scanned);
  console.log(`wrote 07_scanned_no_text.pdf (${(scanned.length / 1024).toFixed(1)} KB)`);

  const expected = Object.fromEntries(
    papers.map((paper) => [
      paper.file,
      {
        title: paper.title,
        expectedTrack: paper.expectedTrack,
        keywords: paper.keywords,
        paperType: 'Full Paper',
        coAuthors: paper.authors.map((author) => ({
          name: author.name,
          email: author.email,
          affiliation: author.affiliation,
        })),
      },
    ])
  );
  await writeFile(
    join(outDir, 'expected.json'),
    JSON.stringify({ '07_scanned_no_text.pdf': { expectExtractionFailure: true }, ...expected }, null, 2)
  );
  console.log('wrote expected.json');
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
