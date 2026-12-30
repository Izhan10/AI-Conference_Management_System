import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.js';
import {
  ConferenceRole,
  MembershipStatus,
  ReviewCriterionType,
  ReviewMode,
} from '../generated/prisma/enums.js';
import type { UserWithRoles } from '../auth/authService.js';
import { requireVerifiedEmail } from '../conferences/authorization.js';
import { AppError } from '../http/errors.js';

const READER_ROLES = new Set<ConferenceRole>([ConferenceRole.CHAIR, ConferenceRole.REVIEWER]);

export interface ReviewCriterionInput {
  id?: string;
  label: string;
  description?: string;
  type: ReviewCriterionType;
  minScore?: number | null;
  maxScore?: number | null;
  options?: string[];
  required?: boolean;
}

export interface SaveReviewFormInput {
  mode: ReviewMode;
  minOverallScore?: number;
  maxOverallScore?: number;
  criteria: ReviewCriterionInput[];
}

export interface ReviewFormCriterionDto {
  id: string;
  key: string;
  label: string;
  description: string;
  type: ReviewCriterionType;
  minScore: number | null;
  maxScore: number | null;
  options: string[];
  required: boolean;
  sortOrder: number;
}

export interface ReviewFormDto {
  id: string;
  conferenceId: string;
  mode: ReviewMode;
  minOverallScore: number;
  maxOverallScore: number;
  createdAt: string;
  updatedAt: string;
  criteria: ReviewFormCriterionDto[];
}

type FormWithCriteria = {
  id: string;
  conferenceId: string;
  mode: ReviewMode;
  minOverallScore: number;
  maxOverallScore: number;
  createdAt: Date;
  updatedAt: Date;
  criteria: Array<{
    id: string;
    key: string;
    label: string;
    description: string;
    type: ReviewCriterionType;
    minScore: number | null;
    maxScore: number | null;
    options: string[];
    required: boolean;
    sortOrder: number;
  }>;
};

const toReviewFormDto = (form: FormWithCriteria): ReviewFormDto => ({
  id: form.id,
  conferenceId: form.conferenceId,
  mode: form.mode,
  minOverallScore: form.minOverallScore,
  maxOverallScore: form.maxOverallScore,
  createdAt: form.createdAt.toISOString(),
  updatedAt: form.updatedAt.toISOString(),
  criteria: form.criteria.map((criterion) => ({
    id: criterion.id,
    key: criterion.key,
    label: criterion.label,
    description: criterion.description,
    type: criterion.type,
    minScore: criterion.minScore,
    maxScore: criterion.maxScore,
    options: criterion.options,
    required: criterion.required,
    sortOrder: criterion.sortOrder,
  })),
});

interface NormalizedCriterion {
  id?: string;
  label: string;
  description: string;
  type: ReviewCriterionType;
  minScore: number | null;
  maxScore: number | null;
  options: string[];
  required: boolean;
  sortOrder: number;
}

const invalid = (message: string): never => {
  throw new AppError(400, 'VALIDATION_ERROR', message);
};

const validateScale = (label: string, minScore: number | null, maxScore: number | null) => {
  if (
    minScore === null ||
    maxScore === null ||
    !Number.isInteger(minScore) ||
    !Number.isInteger(maxScore) ||
    minScore < 0 ||
    maxScore > 100 ||
    minScore >= maxScore
  ) {
    invalid(`Criterion "${label}" needs a valid scale with minimum lower than maximum.`);
  }
};

const normalizeCriteria = (input: ReviewCriterionInput[]): NormalizedCriterion[] => {
  if (!Array.isArray(input) || input.length === 0) {
    invalid('At least one criterion is required.');
  }
  const seenIds = new Set<string>();
  return input.map((criterion, index) => {
    const label = (criterion.label ?? '').trim();
    if (!label) {
      invalid(`Criterion ${index + 1} needs a label.`);
    }
    if (criterion.id) {
      if (seenIds.has(criterion.id)) {
        invalid('The same criterion cannot appear more than once.');
      }
      seenIds.add(criterion.id);
    }

    const type = criterion.type;
    let minScore: number | null = null;
    let maxScore: number | null = null;
    let options: string[] = [];

    if (type === ReviewCriterionType.SCALE) {
      minScore = criterion.minScore ?? null;
      maxScore = criterion.maxScore ?? null;
      validateScale(label, minScore, maxScore);
    } else if (type === ReviewCriterionType.CHOICE) {
      options = Array.from(
        new Set((criterion.options ?? []).map((option) => option.trim()).filter(Boolean))
      );
      if (options.length < 2) {
        invalid(`Criterion "${label}" needs at least two choices.`);
      }
    } else if (type !== ReviewCriterionType.TEXT) {
      invalid(`Criterion "${label}" has an unsupported type.`);
    }

    return {
      ...(criterion.id ? { id: criterion.id } : {}),
      label,
      description: (criterion.description ?? '').trim(),
      type,
      minScore,
      maxScore,
      options,
      required: criterion.required ?? true,
      sortOrder: index,
    };
  });
};

export const createReviewFormService = ({ prisma }: { prisma: PrismaClient }) => {
  const requireConference = async (conferenceId: string) => {
    const conference = await prisma.conference.findUnique({
      where: { id: conferenceId },
      select: { id: true },
    });
    if (!conference) {
      throw new AppError(404, 'CONFERENCE_NOT_FOUND', 'Conference not found.');
    }
  };

  const activeMembership = (actor: UserWithRoles, conferenceId: string) =>
    prisma.conferenceMembership.findUnique({
      where: { userId_conferenceId: { userId: actor.id, conferenceId } },
      include: { roles: true },
    });

  const requireChair = async (actor: UserWithRoles, conferenceId: string) => {
    requireVerifiedEmail(actor);
    await requireConference(conferenceId);
    const membership = await activeMembership(actor, conferenceId);
    if (
      !membership ||
      membership.status !== MembershipStatus.ACTIVE ||
      !membership.roles.some((entry) => entry.role === ConferenceRole.CHAIR)
    ) {
      throw new AppError(403, 'FORBIDDEN', 'Conference Chair privileges are required.');
    }
  };

  const requireReader = async (actor: UserWithRoles, conferenceId: string) => {
    await requireConference(conferenceId);
    const membership = await activeMembership(actor, conferenceId);
    if (
      !membership ||
      membership.status !== MembershipStatus.ACTIVE ||
      !membership.roles.some((entry) => READER_ROLES.has(entry.role))
    ) {
      throw new AppError(403, 'FORBIDDEN', 'Only this conference’s Chair or Reviewers can read its review form.');
    }
  };

  const getReviewForm = async (
    actor: UserWithRoles,
    conferenceId: string
  ): Promise<ReviewFormDto | null> => {
    await requireReader(actor, conferenceId);
    const form = await prisma.reviewFormConfig.findUnique({
      where: { conferenceId },
      include: { criteria: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } },
    });
    return form ? toReviewFormDto(form) : null;
  };

  const saveReviewForm = async (
    actor: UserWithRoles,
    conferenceId: string,
    input: SaveReviewFormInput
  ): Promise<ReviewFormDto> => {
    await requireChair(actor, conferenceId);
    const normalizedCriteria = normalizeCriteria(input.criteria);

    const saved = await prisma.$transaction(async (tx) => {
      const existingForm = await tx.reviewFormConfig.findUnique({
        where: { conferenceId },
        include: { criteria: true },
      });

      const minOverallScore = input.minOverallScore ?? existingForm?.minOverallScore ?? 1;
      const maxOverallScore = input.maxOverallScore ?? existingForm?.maxOverallScore ?? 5;
      validateScale('Overall evaluation', minOverallScore, maxOverallScore);

      const config = await tx.reviewFormConfig.upsert({
        where: { conferenceId },
        create: {
          conferenceId,
          mode: input.mode,
          minOverallScore,
          maxOverallScore,
        },
        update: {
          mode: input.mode,
          minOverallScore,
          maxOverallScore,
        },
      });

      const existingById = new Map((existingForm?.criteria ?? []).map((criterion) => [criterion.id, criterion]));
      const retainedIds = new Set<string>();

      for (const criterion of normalizedCriteria) {
        if (criterion.id) {
          const existing = existingById.get(criterion.id);
          if (!existing) {
            invalid('One of the criteria does not belong to this conference’s review form.');
          }
          await tx.reviewCriterion.update({
            where: { id: criterion.id },
            data: {
              label: criterion.label,
              description: criterion.description,
              type: criterion.type,
              minScore: criterion.minScore,
              maxScore: criterion.maxScore,
              options: criterion.options,
              required: criterion.required,
              sortOrder: criterion.sortOrder,
            },
          });
          retainedIds.add(criterion.id);
        } else {
          await tx.reviewCriterion.create({
            data: {
              formConfigId: config.id,
              key: `criterion-${randomUUID()}`,
              label: criterion.label,
              description: criterion.description,
              type: criterion.type,
              minScore: criterion.minScore,
              maxScore: criterion.maxScore,
              options: criterion.options,
              required: criterion.required,
              sortOrder: criterion.sortOrder,
            },
          });
        }
      }

      for (const existing of existingForm?.criteria ?? []) {
        if (retainedIds.has(existing.id)) continue;
        const scoreCount = await tx.reviewScore.count({ where: { criterionId: existing.id } });
        if (scoreCount > 0) {
          throw new AppError(
            409,
            'CRITERION_IN_USE',
            `Criterion "${existing.label}" already has review scores and cannot be removed.`
          );
        }
        await tx.reviewCriterion.delete({ where: { id: existing.id } });
      }

      return tx.reviewFormConfig.findUniqueOrThrow({
        where: { conferenceId },
        include: { criteria: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } },
      });
    });

    return toReviewFormDto(saved);
  };

  return { getReviewForm, saveReviewForm };
};

export type ReviewFormService = ReturnType<typeof createReviewFormService>;
