import { agentIdSchema, agentPermissionSchema, agentSchema, agentVersionSchema, companyIdSchema, draftSchema, publicationSchema, editAgentSchema } from '@koala/core';
import { checked, type DatabaseClient } from './index';
export async function listAgents(client: DatabaseClient, input: unknown) {
  return checked(await client.from('agents').select('id, company_id, name, role, description').eq('company_id', companyIdSchema.parse(input)).order('name'));
}
export async function listAgentVersions(client: DatabaseClient, input: unknown) {
  const data = agentIdSchema.parse(input);
  return checked(await client.rpc('agent_workshop_versions', {target_company: data.companyId, target_agent: data.agentId}));
}
export async function createAgent(client: DatabaseClient, input: unknown) {
  const data = agentSchema.parse(input);
  return checked(await client.rpc('create_agent', {target_company: data.companyId, agent_name: data.name, agent_role: data.role, agent_description: data.description}));
}
export async function createAgentDraft(client: DatabaseClient, input: unknown) {
  const data = agentIdSchema.parse(input);
  return checked(await client.rpc('create_agent_draft', {target_company: data.companyId, target_agent: data.agentId}));
}
export async function saveAgentDraft(client: DatabaseClient, input: unknown) {
  const data = draftSchema.parse(input);
  return checked(await client.from('agent_versions').update({instructions: data.instructions, model_level: data.modelLevel, change_note: data.changeNote}).eq('company_id', data.companyId).eq('agent_id', data.agentId).eq('id', data.versionId).select().single());
}
export async function releaseAgentVersion(client: DatabaseClient, input: unknown, restoring: boolean) {
  const data = agentVersionSchema.parse(input);
  const args = {target_company: data.companyId, target_agent: data.agentId, target_version: data.versionId};
  const {error} = restoring ? await client.rpc('restore_agent_version', args) : await client.rpc('publish_agent_version', {...args, expected_fingerprint: publicationSchema.parse(input).fingerprint});
  if (error) throw error;
}
export async function changeAgentPermission(client: DatabaseClient, input: unknown) {
  const data = agentPermissionSchema.parse(input);
  return checked(await client.from('memberships').update({can_manage_agents: data.enabled}).eq('company_id', data.companyId).eq('user_id', data.userId).select().single());
}

export async function editAgent(client: DatabaseClient, input: unknown) {
  const data = editAgentSchema.parse(input);
  return checked(await client.from('agents').update({name: data.name, role: data.role, description: data.description}).eq('company_id', data.companyId).eq('id', data.agentId).select('id').single());
}
export async function agentWorkshop(client: DatabaseClient, input: unknown) {
  const data = agentIdSchema.parse(input);
  const versions = await listAgentVersions(client, data);
  const origin = checked(await client.rpc('agent_origin', {target_company: data.companyId, target_agent: data.agentId}));
  const restorations = checked(await client.from('agent_restorations').select('*, profiles!agent_restorations_restored_by_fkey(display_name)').eq('company_id', data.companyId).eq('agent_id', data.agentId).order('restored_at', {ascending: false}));
  const draft = versions.find(version => version.status === 'draft');
  const fingerprint = draft?.fingerprint ?? '';
  return {versions, origin, restorations, fingerprint};
}
