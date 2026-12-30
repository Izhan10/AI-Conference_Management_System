/**
 * Browser API boundary for per-conference review form configuration.
 * The server is the source of truth; the Chair edits and Reviewers read the
 * saved form through these endpoints.
 */

import { apiRequest } from './api';
import { UUID_PATTERN } from './conferenceApi';
import type { ReviewCriterion, ReviewFormConfig } from '../types';

export type ServerReviewMode = 'SINGLE_BLIND' | 'DOUBLE_BLIND' | 'OPEN';
export type ServerReviewCriterionType = 'SCALE' | 'TEXT' | 'CHOICE';

export interface ServerReviewCriterionDto {
  id: string;
  key: string;
  label: string;
  description: string;
  type: ServerReviewCriterionType;
  minScore: number | null;
  maxScore: number | null;
  options: string[];
  required: boolean;
  sortOrder: number;
}

export interface ServerReviewFormDto {
  id: string;
  conferenceId: string;
  mode: ServerReviewMode;
  minOverallScore: number;
  maxOverallScore: number;
  createdAt: string;
  updatedAt: string;
  criteria: ServerReviewCriterionDto[];
}

export interface SaveReviewFormCriterionInput {
  id?: string;
  label: string;
  description?: string;
  type: ServerReviewCriterionType;
  minScore?: number | null;
  maxScore?: number | null;
  options?: string[];
  required?: boolean;
}

export interface SaveReviewFormInput {
  mode: ServerReviewMode;
  minOverallScore?: number;
  maxOverallScore?: number;
  criteria: SaveReviewFormCriterionInput[];
}

const localModeFromServer = (mode: ServerReviewMode): ReviewFormConfig['model'] => {
  switch (mode) {
    case 'SINGLE_BLIND':
      return 'single-blind';
    case 'OPEN':
      return 'open';
    case 'DOUBLE_BLIND':
    default:
      return 'double-blind';
  }
};

const serverModeFromLocal = (mode: ReviewFormConfig['model']): ServerReviewMode => {
  switch (mode) {
    case 'single-blind':
      return 'SINGLE_BLIND';
    case 'open':
      return 'OPEN';
    case 'double-blind':
    default:
      return 'DOUBLE_BLIND';
  }
};

const localTypeFromServer = (type: ServerReviewCriterionType): ReviewCriterion['type'] => {
  switch (type) {
    case 'TEXT':
      return 'text';
    case 'CHOICE':
      return 'choice';
    case 'SCALE':
    default:
      return 'scale';
  }
};

const serverTypeFromLocal = (type: ReviewCriterion['type']): ServerReviewCriterionType => {
  switch (type) {
    case 'text':
      return 'TEXT';
    case 'choice':
      return 'CHOICE';
    case 'scale':
    default:
      return 'SCALE';
  }
};

export const createEmptyReviewFormConfig = (conferenceId: string): ReviewFormConfig => ({
  conferenceId,
  model: 'double-blind',
  criteria: [],
  minOverallScore: 1,
  maxOverallScore: 5,
});

export const mapServerReviewForm = (dto: ServerReviewFormDto): ReviewFormConfig => ({
  conferenceId: dto.conferenceId,
  model: localModeFromServer(dto.mode),
  minOverallScore: dto.minOverallScore,
  maxOverallScore: dto.maxOverallScore,
  criteria: dto.criteria.map((criterion) => ({
    id: criterion.id,
    key: criterion.key,
    label: criterion.label,
    description: criterion.description,
    type: localTypeFromServer(criterion.type),
    ...(criterion.minScore !== null ? { minScore: criterion.minScore } : {}),
    ...(criterion.maxScore !== null ? { maxScore: criterion.maxScore } : {}),
    ...(criterion.options.length > 0 ? { options: criterion.options } : {}),
    required: criterion.required,
    sortOrder: criterion.sortOrder,
  })),
});

export const toServerReviewFormInput = (config: ReviewFormConfig): SaveReviewFormInput => ({
  mode: serverModeFromLocal(config.model),
  minOverallScore: config.minOverallScore,
  maxOverallScore: config.maxOverallScore,
  criteria: config.criteria.map((criterion, index) => ({
    ...(UUID_PATTERN.test(criterion.id) ? { id: criterion.id } : {}),
    label: criterion.label.trim(),
    description: (criterion.description ?? '').trim(),
    type: serverTypeFromLocal(criterion.type),
    minScore: criterion.type === 'scale' ? (criterion.minScore ?? null) : null,
    maxScore: criterion.type === 'scale' ? (criterion.maxScore ?? null) : null,
    options:
      criterion.type === 'choice'
        ? (criterion.options ?? []).map((option) => option.trim()).filter(Boolean)
        : [],
    required: criterion.required,
    sortOrder: index,
  })),
});

export const getServerReviewForm = (
  conferenceId: string
): Promise<{ reviewForm: ServerReviewFormDto | null }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/review-form`, {
    method: 'GET',
  });

export const saveServerReviewForm = (
  conferenceId: string,
  input: SaveReviewFormInput
): Promise<{ reviewForm: ServerReviewFormDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/review-form`, {
    method: 'PUT',
    json: input,
  });
