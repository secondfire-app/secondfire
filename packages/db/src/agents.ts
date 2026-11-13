import { agentIdSchema, agentPermissionSchema, agentSchema, agentVersionSchema, companyIdSchema, draftSchema } from '@koala/core';
import { checked, type DatabaseClient } from './index';
export async function listAgents(client: DatabaseClient, input: unknown) {
  return checked(await client.from('agents').select('id, company_id, name, role, description').eq('company_id', companyIdSchema.parse(input)).order('name'));
}
export async function listAgentVersions(client: DatabaseClient, input: unknown) {
  const data = agentIdSchema.parse(input);
  return checked(await client.from('agent_versions').select('*').eq('company_id', data.companyId).eq('agent_id', data.agentId).order('version_number', {ascending: false}));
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
  const {error} = await client.rpc(restoring ? 'restore_agent_version' : 'publish_agent_version', {target_company: data.companyId, target_agent: data.agentId, target_version: data.versionId});
  if (error) throw error;
}
export async function changeAgentPermission(client: DatabaseClient, input: unknown) {
  const data = agentPermissionSchema.parse(input);
  return checked(await client.from('memberships').update({can_manage_agents: data.enabled}).eq('company_id', data.companyId).eq('user_id', data.userId).select().single());
}
