import { z } from 'zod';
import type { Role } from './index';
export const agentIdSchema = z.object({ companyId: z.uuid(), agentId: z.uuid() });
export const agentSchema = z.object({ companyId: z.uuid(), name: z.string().trim().min(1).max(100), role: z.string().trim().min(1).max(160), description: z.string().trim().max(1000).default('') });
export const agentVersionSchema = agentIdSchema.extend({ versionId: z.uuid() });
export const draftSchema = agentVersionSchema.extend({ instructions: z.string().max(50000), modelLevel: z.enum(['standard', 'advanced']), changeNote: z.string().trim().max(1000) });
export const agentPermissionSchema = z.object({ companyId: z.uuid(), userId: z.uuid(), enabled: z.boolean() });
export type VersionStatus = 'draft' | 'published' | 'previous';
export const versionLabels: Readonly<Record<VersionStatus, string>> = { draft: 'Bozza', published: 'Pubblicata', previous: 'Precedente' };
export function canManageAgents(role: Role, granted: boolean): boolean { return role === 'owner' || granted; }

export const publicationSchema = agentVersionSchema.extend({fingerprint: z.string().regex(/^[a-f0-9]{64}$/)});
export const editAgentSchema = agentSchema.extend({agentId: z.uuid()});
export const originLabels: Readonly<Record<string, string>> = {custom: 'Su misura', adapted: 'Adattato', standard: 'Standard'};
