import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { assignmentSchema, departmentReservationSchema, companyIdSchema, departmentIdSchema, departmentSchema, invitationSchema, renameDepartmentSchema, roleChangeSchema, unassignmentSchema } from '@koala/core';
import type { Database } from './database.types';
export type { Database, Json } from './database.types';
export type DatabaseClient = SupabaseClient<Database>;

export function checked<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw result.error;
  if (result.data === null || result.data === undefined) throw new Error('Risposta del database incompleta');
  return result.data;
}
export async function listCompanies(client: DatabaseClient, userId: unknown) {
  return checked(await client.from('memberships').select('company_id, role, can_manage_agents, companies!memberships_company_id_fkey(name, is_koala)').eq('user_id', z.uuid().parse(userId)).order('created_at'));
}
export async function companyData(client: DatabaseClient, input: unknown) {
  const companyId = companyIdSchema.parse(input);
  const [people, departments, assignments, invitations] = await Promise.all([
    client.from('memberships').select('user_id, role, can_manage_agents, agent_permission_granted_by, agent_permission_granted_at, profiles!memberships_user_id_fkey(email, display_name)').eq('company_id', companyId).order('created_at'),
    client.from('departments').select('*').eq('company_id', companyId).order('name'),
    client.from('department_members').select('*').eq('company_id', companyId),
    client.from('invitations').select('*').eq('company_id', companyId).order('created_at'),
  ]);
  return { people: checked(people), departments: checked(departments), assignments: checked(assignments), invitations: checked(invitations) };
}
export async function createDepartment(client: DatabaseClient, input: unknown) {
  const data = departmentSchema.parse(input);
  return checked(await client.from('departments').insert({ company_id: data.companyId, name: data.name }).select().single());
}
export async function renameDepartment(client: DatabaseClient, input: unknown) {
  const data = renameDepartmentSchema.parse(input);
  return checked(await client.from('departments').update({ name: data.name }).eq('company_id', data.companyId).eq('id', data.departmentId).select().single());
}
export async function deleteDepartment(client: DatabaseClient, input: unknown) {
  const data = departmentIdSchema.parse(input);
  return checked(await client.from('departments').delete().eq('company_id', data.companyId).eq('id', data.departmentId).select().single());
}
export async function changeRole(client: DatabaseClient, input: unknown) {
  const data = roleChangeSchema.parse(input);
  return checked(await client.from('memberships').update({ role: data.role }).eq('company_id', data.companyId).eq('user_id', data.userId).select().single());
}
export async function assignPerson(client: DatabaseClient, input: unknown) {
  const data = assignmentSchema.parse(input);
  return checked(await client.from('department_members').upsert({ company_id: data.companyId, department_id: data.departmentId, user_id: data.userId, is_head: data.isHead }).select().single());
}
export async function unassignPerson(client: DatabaseClient, input: unknown) {
  const data = unassignmentSchema.parse(input);
  return checked(await client.from('department_members').delete().eq('company_id', data.companyId).eq('department_id', data.departmentId).eq('user_id', data.userId).select().single());
}
export async function createInvitation(client: DatabaseClient, input: unknown, userId: unknown) {
  const data = invitationSchema.parse(input);
  return checked(await client.from('invitations').insert({ company_id: data.companyId, email: data.email, role: data.role, invited_by: z.uuid().parse(userId) }).select().single());
}
// La revoca elimina anche l’utente invitato mai confermato, senza altre appartenenze o inviti in attesa.
export async function cancelInvitation(client: DatabaseClient, invitationId: unknown) {
  return checked(await client.from('invitations').delete().eq('id', z.uuid().parse(invitationId)).select().single());
}
// Vero solo per chi non ha ancora una password: chi ha già un account non la cambia accettando un invito.
export async function needsPassword(client: DatabaseClient) {
  const { data, error } = await client.rpc('needs_password');
  if (error) throw error;
  return data === true;
}
export async function acceptInvitation(client: DatabaseClient, invitationId: unknown) {
  return checked(await client.rpc('accept_invitation', { invitation_id: z.uuid().parse(invitationId) }));
}

export * from './agents';
export * from './documents';

export async function changeDepartmentReservation(client: DatabaseClient, input: unknown) {
  const data = departmentReservationSchema.parse(input);
  return checked(await client.from('departments').update({ is_reserved: data.enabled }).eq('company_id', data.companyId).eq('id', data.departmentId).select().single());
}
export * from './conversations';
