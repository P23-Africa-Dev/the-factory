import { z } from 'zod';

import { taskHasMapLocation } from './location';

export const taskStatusSchema = z.enum([
  'pending',
  'in_progress',
  'paused',
  'resumed',
  'completed',
  'cancelled',
]);

function coerceCoordinate(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

const rawAssigneeSchema = z
  .object({
    id: z.union([z.number(), z.string()]).transform((v) => Number(v)),
    name: z.string().optional().nullable(),
    email: z.string().optional().nullable(),
    avatar_url: z.string().optional().nullable(),
    role: z.string().optional().nullable(),
  })
  .passthrough();

const rawProofSchema = z
  .object({
    id: z.union([z.number(), z.string()]).transform((v) => Number(v)),
    file_url: z.string().optional().nullable(),
    url: z.string().optional().nullable(),
    photo_url: z.string().optional().nullable(),
    file_path: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    note: z.string().optional().nullable(),
    latitude: z.union([z.number(), z.string(), z.null()]).optional(),
    longitude: z.union([z.number(), z.string(), z.null()]).optional(),
    captured_at: z.string().optional().nullable(),
    created_at: z.string().optional().nullable(),
  })
  .passthrough();

const rawTaskSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform((v) => String(v)),
    company_id: z.union([z.string(), z.number()]).transform((v) => Number(v)).optional(),
    project_id: z.union([z.string(), z.number(), z.null()]).optional(),
    title: z.string(),
    type: z.string().nullable().optional(),
    address: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    latitude: z.union([z.number(), z.string(), z.null()]).optional(),
    longitude: z.union([z.number(), z.string(), z.null()]).optional(),
    has_trackable_location: z.boolean().optional(),
    proximity_threshold: z.number().nullable().optional(),
    status: taskStatusSchema.catch('pending'),
    operational_status: z.string().nullable().optional(),
    due_date: z.string().nullable().optional(),
    assigned_at: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
    completed_at: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    instructions: z.string().nullable().optional(),
    completion_notes: z.string().nullable().optional(),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).nullable().optional().catch('medium'),
    assigned_by: z.string().nullable().optional(),
    assigned_agent_id: z.union([z.string(), z.number(), z.null()]).optional(),
    assigned_to: z.union([z.string(), z.number(), z.null(), rawAssigneeSchema]).optional(),
    assignee: rawAssigneeSchema.nullable().optional(),
    assignees: z.array(rawAssigneeSchema).nullable().optional(),
    /** Everyone currently assigned, as the API sends it. */
    assigned_users: z.array(rawAssigneeSchema).nullable().optional(),
    proofs: z.array(rawProofSchema).nullable().optional(),
    completion_proofs: z.array(rawProofSchema).nullable().optional(),
    project: z
      .object({
        id: z.union([z.number(), z.string()]).transform((v) => Number(v)),
        name: z.string().optional().nullable(),
      })
      .passthrough()
      .nullable()
      .optional(),
    required_actions: z.array(z.string()).optional().nullable(),
    minimum_photos_required: z.number().optional().nullable(),
    visit_verification_required: z.boolean().optional().nullable(),
    created_by_user_id: z.union([z.string(), z.number()]).nullish(),
    comments_count: z.number().nullish(),
    observers: z
      .array(
        z
          .object({
            id: z.union([z.string(), z.number()]),
            name: z.string(),
            avatar_url: z.string().nullish(),
          })
          .passthrough(),
      )
      .nullish(),
    is_observer: z.boolean().nullish(),
    subtasks: z
      .array(
        z
          .object({
            id: z.union([z.string(), z.number()]),
            title: z.string(),
            due_at: z.string().nullable().optional(),
            is_completed: z.boolean().optional(),
            assigned_user_id: z.union([z.string(), z.number()]).nullable().optional(),
            assignee: z
              .object({
                id: z.union([z.string(), z.number()]),
                name: z.string().optional(),
              })
              .passthrough()
              .nullable()
              .optional(),
          })
          .passthrough(),
      )
      .optional()
      .nullable(),
    creator: z
      .object({
        name: z.string().optional(),
        id: z.union([z.string(), z.number()]).optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough()
  .transform((data) => {
    const listedAssignees =
      Array.isArray(data.assigned_users) && data.assigned_users.length > 0
        ? data.assigned_users
        : data.assignees;
    const assigneesListRaw = Array.isArray(listedAssignees)
      ? listedAssignees.map((a) => ({
          id: Number(a.id),
          name: a.name ?? 'Agent',
          email: a.email ?? '',
          avatarUrl: a.avatar_url ?? null,
        }))
      : data.assignee
        ? [
            {
              id: Number(data.assignee.id),
              name: data.assignee.name ?? 'Agent',
              email: data.assignee.email ?? '',
              avatarUrl: data.assignee.avatar_url ?? null,
            },
          ]
        : typeof data.assigned_to === 'object' && data.assigned_to !== null
          ? [
              {
                id: Number(data.assigned_to.id),
                name: data.assigned_to.name ?? 'Agent',
                email: data.assigned_to.email ?? '',
                avatarUrl: data.assigned_to.avatar_url ?? null,
              },
            ]
          : [];
    // Primary assignee first, so single-assignee displays keep working.
    const primaryId =
      data.assigned_agent_id != null && data.assigned_agent_id !== '' ? Number(data.assigned_agent_id) : null;
    const assigneesList =
      primaryId != null
        ? [
            ...assigneesListRaw.filter((a) => a.id === primaryId),
            ...assigneesListRaw.filter((a) => a.id !== primaryId),
          ]
        : assigneesListRaw;

    const primaryAssignee = assigneesList[0] ?? null;
    const resolvedAgentId =
      primaryAssignee?.id ??
      (data.assigned_agent_id != null && data.assigned_agent_id !== ''
        ? Number(data.assigned_agent_id)
        : typeof data.assigned_to === 'number' || typeof data.assigned_to === 'string'
          ? Number(data.assigned_to)
          : null);

    const rawProofs = data.proofs ?? data.completion_proofs ?? [];
    const proofs = Array.isArray(rawProofs)
      ? rawProofs.map((p) => ({
          id: Number(p.id),
          url: p.file_url ?? p.url ?? p.photo_url ?? p.file_path ?? '',
          notes: p.notes ?? p.note ?? null,
          latitude: p.latitude != null ? coerceCoordinate(p.latitude) : null,
          longitude: p.longitude != null ? coerceCoordinate(p.longitude) : null,
          createdAt: p.captured_at ?? p.created_at ?? null,
        }))
      : [];

    return {
      id: data.id,
      companyId: data.company_id ?? null,
      projectId: data.project_id != null ? Number(data.project_id) : data.project?.id ?? null,
      projectName: data.project?.name ?? null,
      title: data.title,
      type: data.type ?? 'sales_visit',
      address: (data.address ?? data.location ?? '').trim() || '—',
      location: data.location ?? data.address ?? null,
      latitude: coerceCoordinate(data.latitude),
      longitude: coerceCoordinate(data.longitude),
      hasMapLocation:
        data.has_trackable_location ??
        taskHasMapLocation({
          latitude: coerceCoordinate(data.latitude),
          longitude: coerceCoordinate(data.longitude),
        }),
      proximityThreshold: data.proximity_threshold ?? 50,
      status: data.status,
      operationalStatus: data.operational_status ?? null,
      dueDate: data.due_date ?? null,
      assignedAt: data.assigned_at ?? data.created_at ?? new Date().toISOString(),
      completedAt: data.completed_at ?? null,
      description: data.description ?? undefined,
      instructions: data.instructions ?? undefined,
      completionNotes: data.completion_notes ?? null,
      priority: data.priority ?? undefined,
      ...((data.created_by_user_id ?? data.creator?.id) != null && { creatorId: String(data.created_by_user_id ?? data.creator?.id) }),
      ...(data.comments_count != null && { commentCount: data.comments_count }),
      observers: (data.observers ?? []).map((observer) => ({
        id: String(observer.id),
        name: observer.name,
        avatarUrl: observer.avatar_url ?? null,
      })),
      // True when the signed-in user follows, rather than performs, this task.
      isObserver: Boolean(data.is_observer),
      assignedBy: data.assigned_by ?? data.creator?.name ?? undefined,
      assignedAgentId: resolvedAgentId,
      assigneeName: primaryAssignee?.name ?? null,
      assigneeEmail: primaryAssignee?.email ?? null,
      assigneeAvatarUrl: primaryAssignee?.avatarUrl ?? null,
      assignees: assigneesList,
      proofs,
      requiredActions: (data.required_actions ?? []).filter(
        (a): a is string => typeof a === 'string' && a.trim().length > 0,
      ),
      minimumPhotosRequired:
        typeof data.minimum_photos_required === 'number' &&
        Number.isFinite(data.minimum_photos_required)
          ? Math.max(0, Math.floor(data.minimum_photos_required))
          : 0,
      visitVerificationRequired: Boolean(data.visit_verification_required),
      checklistSteps: (data.subtasks ?? []).map((item) => ({
        id: String(item.id),
        title: item.title,
        assigneeId: item.assignee?.id != null
          ? String(item.assignee.id)
          : item.assigned_user_id != null
            ? String(item.assigned_user_id)
            : '',
        assigneeName: item.assignee?.name ?? 'Unassigned',
        dueAt: item.due_at ?? null,
        done: Boolean(item.is_completed),
      })),
    };
  });

export const taskSchema = rawTaskSchema;
export const taskListSchema = z.array(taskSchema);

export const updateTaskStatusPayloadSchema = z.object({
  id: z.string(),
  status: taskStatusSchema,
});

export const taskFiltersSchema = z.object({
  status: taskStatusSchema.optional(),
  priority: z.string().optional(),
  assigned_to: z.union([z.number(), z.string()]).optional(),
  project_id: z.union([z.number(), z.string()]).optional(),
  search: z.string().optional(),
  page: z.number().optional(),
});

export const completionSchema = z.object({
  photos: z.array(z.string()).min(1, 'At least one photo is required'),
  notes: z.string().optional(),
});

export const createSelfTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Task title is required')
    .max(255, 'Title must be at most 255 characters'),
  type: z.enum(['sales_visit', 'inspection', 'delivery', 'collection', 'awareness']).optional(),
  description: z.string().trim().max(5000).optional().nullable(),
  location: z.string().max(255).optional().nullable(),
  address: z.string().max(1000).optional().nullable(),
  latitude: z.union([z.number(), z.string(), z.null()]).optional(),
  longitude: z.union([z.number(), z.string(), z.null()]).optional(),
  due_date: z.string().optional().nullable(),
  required_actions: z.array(z.string()).optional().nullable(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional().nullable(),
  minimum_photos_required: z.number().min(0).max(20).optional().nullable(),
  visit_verification_required: z.boolean().optional().nullable(),
  observer_ids: z.array(z.number()).optional(),
  assigned_to: z.union([z.number(), z.array(z.number()), z.null()]).optional(),
  assignee_ids: z.array(z.number()).optional(),
  project_id: z.number().optional().nullable(),
  kpi_id: z.number().optional().nullable(),
  subtasks: z
    .array(
      z.object({
        title: z.string().min(1).max(255),
        assigned_user_id: z.union([z.number(), z.string()]).optional(),
        due_at: z.string().nullable().optional(),
      }),
    )
    .max(50)
    .optional(),
});
