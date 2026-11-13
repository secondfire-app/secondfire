export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {

  "public": {
          Tables: {
            "access_events": {
                  Row: {
                    "actor_id": string | null,"actor_name": string,"company_id": string,"department_id": string | null,"details": NonNullable<Json>,"document_id": string | null,"event_type": string,"id": string,"occurred_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_name": string,"company_id": string,"department_id"?: string | null,"details"?: NonNullable<Json>,"document_id"?: string | null,"event_type": string,"id"?: string,"occurred_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_name"?: string,"company_id"?: string,"department_id"?: string | null,"details"?: NonNullable<Json>,"document_id"?: string | null,"event_type"?: string,"id"?: string,"occurred_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "access_events_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    }
                  ]
                },"agent_executions": {
                  Row: {
                    "actual_model": string | null,"agent_id": string,"agent_version_id": string | null,"cancel_requested": boolean,"charged_tokens": number,"company_id": string,"conversation_id": string,"created_at": string,"dispatched_at": string | null,"duration_ms": number | null,"excluded_chunk_ids": (string)[],"finished_at": string | null,"history_message_ids": (string)[],"id": string,"input_tokens": number | null,"notice_id": string | null,"outcome": string | null,"output_tokens": number | null,"question_id": string,"reason": string | null,"requested_by": string | null,"requested_level": string | null,"reserved_tokens": number,"response_id": string | null,"usage_month": string,"used_chunk_ids": (string)[],"visibility": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actual_model"?: string | null,"agent_id": string,"agent_version_id"?: string | null,"cancel_requested"?: boolean,"charged_tokens"?: number,"company_id": string,"conversation_id": string,"created_at"?: string,"dispatched_at"?: string | null,"duration_ms"?: number | null,"excluded_chunk_ids"?: (string)[],"finished_at"?: string | null,"history_message_ids"?: (string)[],"id"?: string,"input_tokens"?: number | null,"notice_id"?: string | null,"outcome"?: string | null,"output_tokens"?: number | null,"question_id": string,"reason"?: string | null,"requested_by"?: string | null,"requested_level"?: string | null,"reserved_tokens"?: number,"response_id"?: string | null,"usage_month": string,"used_chunk_ids"?: (string)[],"visibility"?: string
                  }
                  Update: {
                    "actual_model"?: string | null,"agent_id"?: string,"agent_version_id"?: string | null,"cancel_requested"?: boolean,"charged_tokens"?: number,"company_id"?: string,"conversation_id"?: string,"created_at"?: string,"dispatched_at"?: string | null,"duration_ms"?: number | null,"excluded_chunk_ids"?: (string)[],"finished_at"?: string | null,"history_message_ids"?: (string)[],"id"?: string,"input_tokens"?: number | null,"notice_id"?: string | null,"outcome"?: string | null,"output_tokens"?: number | null,"question_id"?: string,"reason"?: string | null,"requested_by"?: string | null,"requested_level"?: string | null,"reserved_tokens"?: number,"response_id"?: string | null,"usage_month"?: string,"used_chunk_ids"?: (string)[],"visibility"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_executions_company_id_agent_id_fkey"
      columns: ["company_id","agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_executions_company_id_agent_version_id_fkey"
      columns: ["company_id","agent_version_id"]
isOneToOne: false
      referencedRelation: "agent_versions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_executions_company_id_conversation_id_question_id_fkey"
      columns: ["company_id","conversation_id","question_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["company_id","conversation_id","id"]
    },{
      foreignKeyName: "agent_executions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "agent_executions_company_id_notice_id_fkey"
      columns: ["company_id","notice_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_executions_company_id_response_id_fkey"
      columns: ["company_id","response_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_executions_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_restorations": {
                  Row: {
                    "agent_id": string,"company_id": string,"from_version_id": string,"id": string,"restored_at": string,"restored_by": string | null,"to_version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_id": string,"company_id": string,"from_version_id": string,"id"?: string,"restored_at"?: string,"restored_by"?: string | null,"to_version_id": string
                  }
                  Update: {
                    "agent_id"?: string,"company_id"?: string,"from_version_id"?: string,"id"?: string,"restored_at"?: string,"restored_by"?: string | null,"to_version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_restorations_company_id_agent_id_fkey"
      columns: ["company_id","agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_restorations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "agent_restorations_company_id_from_version_id_fkey"
      columns: ["company_id","from_version_id"]
isOneToOne: false
      referencedRelation: "agent_versions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_restorations_company_id_to_version_id_fkey"
      columns: ["company_id","to_version_id"]
isOneToOne: false
      referencedRelation: "agent_versions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_restorations_restored_by_fkey"
      columns: ["restored_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_version_documents": {
                  Row: {
                    "agent_version_id": string,"company_id": string,"document_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_version_id": string,"company_id": string,"document_id": string
                  }
                  Update: {
                    "agent_version_id"?: string,"company_id"?: string,"document_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_version_documents_company_id_agent_version_id_fkey"
      columns: ["company_id","agent_version_id"]
isOneToOne: false
      referencedRelation: "agent_versions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_version_documents_company_id_document_id_fkey"
      columns: ["company_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_version_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    }
                  ]
                },"agent_versions": {
                  Row: {
                    "agent_id": string,"change_note": string,"company_id": string,"created_at": string,"created_by": string | null,"id": string,"instructions": string,"model_level": string,"published_at": string | null,"published_by": string | null,"status": string,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_id": string,"change_note"?: string,"company_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"instructions"?: string,"model_level"?: string,"published_at"?: string | null,"published_by"?: string | null,"status"?: string,"version_number": number
                  }
                  Update: {
                    "agent_id"?: string,"change_note"?: string,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"instructions"?: string,"model_level"?: string,"published_at"?: string | null,"published_by"?: string | null,"status"?: string,"version_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_versions_company_id_agent_id_fkey"
      columns: ["company_id","agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "agent_versions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "agent_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_versions_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"agents": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"description": string,"id": string,"name": string,"origin": string,"role": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"name": string,"origin"?: string,"role": string,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"name"?: string,"origin"?: string,"role"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "agents_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"companies": {
                  Row: {
                    "company_id": string,"created_at": string,"is_koala": boolean,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id"?: string,"created_at"?: string,"is_koala"?: boolean,"name": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"is_koala"?: boolean,"name"?: string
                  }
                  Relationships: [

                  ]
                },"company_token_budgets": {
                  Row: {
                    "company_id": string,"monthly_limit": number
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"monthly_limit": number
                  }
                  Update: {
                    "company_id"?: string,"monthly_limit"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_token_budgets_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    }
                  ]
                },"conversation_agents": {
                  Row: {
                    "added_at": string,"agent_id": string,"company_id": string,"conversation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"agent_id": string,"company_id": string,"conversation_id": string
                  }
                  Update: {
                    "added_at"?: string,"agent_id"?: string,"company_id"?: string,"conversation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_agents_company_id_agent_id_fkey"
      columns: ["company_id","agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "conversation_agents_company_id_conversation_id_fkey"
      columns: ["company_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "conversation_agents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    }
                  ]
                },"conversation_members": {
                  Row: {
                    "company_id": string,"conversation_id": string,"joined_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"conversation_id": string,"joined_at"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"conversation_id"?: string,"joined_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_members_company_id_conversation_id_fkey"
      columns: ["company_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "conversation_members_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "conversation_members_company_id_user_id_fkey"
      columns: ["company_id","user_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["company_id","user_id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"id": string,"kind": string,"personal_agent_id": string | null,"status": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"personal_agent_id"?: string | null,"status"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"personal_agent_id"?: string | null,"status"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "conversations_company_id_personal_agent_id_fkey"
      columns: ["company_id","personal_agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "conversations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"department_members": {
                  Row: {
                    "company_id": string,"department_id": string,"is_head": boolean,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"department_id": string,"is_head"?: boolean,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"department_id"?: string,"is_head"?: boolean,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "department_members_company_id_department_id_fkey"
      columns: ["company_id","department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "department_members_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "department_members_company_id_user_id_fkey"
      columns: ["company_id","user_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["company_id","user_id"]
    }
                  ]
                },"departments": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"is_reserved": boolean,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"is_reserved"?: boolean,"name": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"is_reserved"?: boolean,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "departments_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    }
                  ]
                },"document_access": {
                  Row: {
                    "access_level": string,"company_id": string,"conversation_id": string | null,"department_id": string | null,"document_id": string,"id": string,"kind": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_level"?: string,"company_id": string,"conversation_id"?: string | null,"department_id"?: string | null,"document_id": string,"id"?: string,"kind": string,"user_id"?: string | null
                  }
                  Update: {
                    "access_level"?: string,"company_id"?: string,"conversation_id"?: string | null,"department_id"?: string | null,"document_id"?: string,"id"?: string,"kind"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_access_company_id_department_id_fkey"
      columns: ["company_id","department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "document_access_company_id_document_id_fkey"
      columns: ["company_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "document_access_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "document_access_company_id_user_id_fkey"
      columns: ["company_id","user_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["company_id","user_id"]
    },{
      foreignKeyName: "document_access_conversation_fkey"
      columns: ["company_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"document_chunks": {
                  Row: {
                    "chunk_index": number,"company_id": string,"content": string,"embedding": string,"embedding_dimensions": number,"embedding_model": string,"id": string,"page_number": number | null,"search_text": unknown,"section": string,"suspicious": boolean,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chunk_index": number,"company_id": string,"content": string,"embedding": string,"embedding_dimensions": number,"embedding_model": string,"id"?: string,"page_number"?: number | null,"search_text"?: never,"section": string,"suspicious"?: boolean,"version_id": string
                  }
                  Update: {
                    "chunk_index"?: number,"company_id"?: string,"content"?: string,"embedding"?: string,"embedding_dimensions"?: number,"embedding_model"?: string,"id"?: string,"page_number"?: number | null,"search_text"?: never,"section"?: string,"suspicious"?: boolean,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_chunks_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "document_chunks_company_id_version_id_fkey"
      columns: ["company_id","version_id"]
isOneToOne: false
      referencedRelation: "document_versions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"document_versions": {
                  Row: {
                    "byte_size": number,"company_id": string,"content_hash": string,"created_at": string,"created_by": string | null,"document_id": string,"failure_reason": string | null,"file_name": string,"id": string,"media_type": string,"processed_at": string | null,"processing_claimed_at": string | null,"processing_status": string,"processing_token": string | null,"storage_path": string,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "byte_size": number,"company_id": string,"content_hash": string,"created_at"?: string,"created_by"?: string | null,"document_id": string,"failure_reason"?: string | null,"file_name": string,"id"?: string,"media_type": string,"processed_at"?: string | null,"processing_claimed_at"?: string | null,"processing_status"?: string,"processing_token"?: string | null,"storage_path": string,"version_number": number
                  }
                  Update: {
                    "byte_size"?: number,"company_id"?: string,"content_hash"?: string,"created_at"?: string,"created_by"?: string | null,"document_id"?: string,"failure_reason"?: string | null,"file_name"?: string,"id"?: string,"media_type"?: string,"processed_at"?: string | null,"processing_claimed_at"?: string | null,"processing_status"?: string,"processing_token"?: string | null,"storage_path"?: string,"version_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_versions_company_id_document_id_fkey"
      columns: ["company_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "document_versions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "document_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "company_id": string,"conversation_id": string | null,"created_at": string,"id": string,"origin": string,"status": string,"title": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"conversation_id"?: string | null,"created_at"?: string,"id"?: string,"origin"?: string,"status"?: string,"title": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"conversation_id"?: string | null,"created_at"?: string,"id"?: string,"origin"?: string,"status"?: string,"title"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "documents_conversation_fkey"
      columns: ["company_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "company_id": string,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"role": Database["public"]['Enums']["company_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by": string,"role"?: Database["public"]['Enums']["company_role"]
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string,"role"?: Database["public"]['Enums']["company_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "agent_permission_granted_at": string | null,"agent_permission_granted_by": string | null,"can_manage_agents": boolean,"company_id": string,"created_at": string,"role": Database["public"]['Enums']["company_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_permission_granted_at"?: string | null,"agent_permission_granted_by"?: string | null,"can_manage_agents"?: boolean,"company_id": string,"created_at"?: string,"role"?: Database["public"]['Enums']["company_role"],"user_id": string
                  }
                  Update: {
                    "agent_permission_granted_at"?: string | null,"agent_permission_granted_by"?: string | null,"can_manage_agents"?: boolean,"company_id"?: string,"created_at"?: string,"role"?: Database["public"]['Enums']["company_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_agent_permission_granted_by_fkey"
      columns: ["agent_permission_granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"message_sources": {
                  Row: {
                    "chunk_id": string | null,"company_id": string,"document_id": string,"id": string,"message_id": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chunk_id"?: string | null,"company_id": string,"document_id": string,"id"?: string,"message_id": string,"version_id": string
                  }
                  Update: {
                    "chunk_id"?: string | null,"company_id"?: string,"document_id"?: string,"id"?: string,"message_id"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_sources_company_id_document_id_version_id_fkey"
      columns: ["company_id","document_id","version_id"]
isOneToOne: false
      referencedRelation: "document_versions"
      referencedColumns: ["company_id","document_id","id"]
    },{
      foreignKeyName: "message_sources_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "message_sources_company_id_message_id_fkey"
      columns: ["company_id","message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "message_sources_company_id_version_id_chunk_id_fkey"
      columns: ["company_id","version_id","chunk_id"]
isOneToOne: false
      referencedRelation: "document_chunks"
      referencedColumns: ["company_id","version_id","id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "author_id": string | null,"author_name": string,"author_type": string,"body": string | null,"called_agent_ids": (string)[],"called_agent_names": (string)[],"company_id": string,"conversation_id": string,"created_at": string,"deleted_at": string | null,"id": string,"recipient_id": string | null,"visibility": string,"reply_to_id": string | null
                  }
                  ComputedFields: "reply_to_id"
                  Insert: {
                    "author_id"?: string | null,"author_name": string,"author_type": string,"body"?: string | null,"called_agent_ids"?: (string)[],"called_agent_names"?: (string)[],"company_id": string,"conversation_id": string,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"recipient_id"?: string | null,"visibility"?: string
                  }
                  Update: {
                    "author_id"?: string | null,"author_name"?: string,"author_type"?: string,"body"?: string | null,"called_agent_ids"?: (string)[],"called_agent_names"?: (string)[],"company_id"?: string,"conversation_id"?: string,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"recipient_id"?: string | null,"visibility"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_company_id_conversation_id_fkey"
      columns: ["company_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "messages_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "messages_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"monthly_token_usage": {
                  Row: {
                    "company_id": string,"month": string,"reserved_tokens": number,"used_tokens": number
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"month": string,"reserved_tokens"?: number,"used_tokens"?: number
                  }
                  Update: {
                    "company_id"?: string,"month"?: string,"reserved_tokens"?: number,"used_tokens"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "monthly_token_usage_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["company_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string,"email": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"email": string,"id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"email"?: string,"id"?: string
                  }
                  Relationships: [

                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "invitation_id": string }; Returns: string
                           },
"agent_origin":
{ Args: { "target_agent": string,"target_company": string }; Returns: string
                           },
"agent_version_fingerprint":
{ Args: { "target_company": string,"target_version": string }; Returns: string
                           },
"agent_workshop_versions":
{ Args: { "target_agent": string,"target_company": string }; Returns: {
              "agent_id": string,"change_note": string,"company_id": string,"created_at": string,"created_by": string,"fingerprint": string,"id": string,"instructions": string,"model_level": string,"published_at": string,"published_by": string,"status": string,"version_number": number
            }[]
                           },
"begin_agent_execution":
{ Args: { "actor": string,"initial_limit": number,"reservation": number,"retrying"?: boolean,"target_agent": string,"target_company": string,"target_question": string }; Returns: Json
                           },
"cancel_agent_execution":
{ Args: { "actor": string,"target_execution": string }; Returns: undefined
                           },
"change_conversation_agent":
{ Args: { "adding": boolean,"target_agent": string,"target_company": string,"target_conversation": string }; Returns: undefined
                           },
"change_conversation_member":
{ Args: { "adding": boolean,"person": string,"target_company": string,"target_conversation": string }; Returns: undefined
                           },
"check_agent_execution":
{ Args: { "target_execution": string }; Returns: string
                           },
"check_attachment_message_rate":
{ Args: { "target_company": string,"target_conversation": string }; Returns: undefined
                           },
"choose_personal_agent":
{ Args: { "target_agent": string,"target_company": string,"target_conversation": string }; Returns: undefined
                           },
"claim_document_processing":
{ Args: { "actor": string,"retrying": boolean,"target_company": string,"target_version": string }; Returns: string
                           },
"conversation_document_audience":
{ Args: { "target_company": string,"target_conversation": string,"target_document": string }; Returns: boolean
                           },
"create_agent":
{ Args: { "agent_description"?: string,"agent_name": string,"agent_role": string,"target_company": string }; Returns: string
                           },
"create_agent_draft":
{ Args: { "target_agent": string,"target_company": string }; Returns: string
                           },
"create_conversation":
{ Args: { "chosen_agent": string,"conversation_kind": string,"conversation_title": string,"people": (string)[],"target_company": string }; Returns: string
                           },
"delete_message":
{ Args: { "target_company": string,"target_message": string }; Returns: undefined
                           },
"discard_unposted_attachment":
{ Args: { "actor": string,"target_company": string,"target_version": string }; Returns: string
                           },
"document_permissions":
{ Args: { "target_company": string,"target_document": string }; Returns: Json
                           },
"document_processing_actor":
{ Args: { "target_company": string,"target_version": string }; Returns: string
                           },
"ensure_company_budget":
{ Args: { "initial_limit": number,"target_company": string }; Returns: undefined
                           },
"finish_agent_execution":
{ Args: { "answer": string,"completion_tokens": number,"final_outcome": string,"model_name": string,"prompt_tokens": number,"readable_reason": string,"target_execution": string }; Returns: Json
                           },
"finish_document_processing":
{ Args: { "failure": string,"pieces": Json,"target_company": string,"target_version": string,"token": string }; Returns: undefined
                           },
"heartbeat_document_processing":
{ Args: { "target_company": string,"target_version": string,"token": string }; Returns: undefined
                           },
"my_response_states":
{ Args: { "target_company": string,"target_conversation": string }; Returns: {
              "agent_id": string,"outcome": string,"question_id": string,"reason": string
            }[]
                           },
"needs_password":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"post_message":
{ Args: { "called_agents": (string)[],"message_body": string,"private_recipient": string,"reply_to": string,"sources": Json,"target_company": string,"target_conversation": string }; Returns: string
                           },
"prepare_agent_execution":
{ Args: { "excluded_chunks": (string)[],"history_messages": (string)[],"private_response": boolean,"public_notice": boolean,"target_execution": string,"used_chunks": (string)[] }; Returns: undefined
                           },
"preview_conversation_member":
{ Args: { "person": string,"target_company": string,"target_conversation": string }; Returns: number
                           },
"publish_agent_version":
{ Args: { "expected_fingerprint": string,"target_agent": string,"target_company": string,"target_version": string }; Returns: undefined
                           },
"published_agents":
{ Args: { "target_company": string }; Returns: {
              "id": string,"name": string,"role": string
            }[]
                           },
"reply_to_id":
{ Args: { "m": Omit<Database["public"]['Tables']["messages"]['Row'], Database["public"]['Tables']["messages"]['ComputedFields']> }; Returns: string
                           },
"reserve_document_upload":
{ Args: { "byte_size": number,"content_hash": string,"entries": Json,"expected_version": number,"file_name": string,"media_type": string,"target_company": string,"target_conversation"?: string,"target_document": string }; Returns: string
                           },
"response_history":
{ Args: { "shared": boolean,"target_execution": string }; Returns: {
              "author": string,"body": string,"id": string
            }[]
                           },
"restore_agent_version":
{ Args: { "target_agent": string,"target_company": string,"target_version": string }; Returns: undefined
                           },
"search_documents":
{ Args: { "match_count"?: number,"query_embedding": string,"query_model": string,"query_text": string,"target_agent"?: string,"target_company": string }; Returns: {
              "chunk_id": string,"chunk_index": number,"content": string,"document_id": string,"document_title": string,"page_number": number,"score": number,"section": string,"suspicious": boolean,"version_id": string,"version_number": number
            }[]
                           },
"search_response_documents":
{ Args: { "query_embedding": string,"query_model": string,"query_text": string,"shared": boolean,"target_execution": string }; Returns: {
              "chunk_id": string,"chunk_index": number,"content": string,"document_id": string,"document_title": string,"page_number": number,"score": number,"section": string,"suspicious": boolean,"version_id": string,"version_number": number
            }[]
                           },
"set_agent_document":
{ Args: { "assigned": boolean,"target_company": string,"target_document": string,"target_version": string }; Returns: undefined
                           },
"set_company_budget":
{ Args: { "new_limit": number,"target_company": string }; Returns: undefined
                           },
"set_document_access":
{ Args: { "entries": Json,"target_company": string,"target_document": string }; Returns: undefined
                           },
"set_document_status":
{ Args: { "new_status": string,"target_company": string,"target_document": string }; Returns: undefined
                           }
          }
          Enums: {
            "company_role": "owner"|"admin"|"department_head"|"member"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "company_role": ["owner", "admin", "department_head", "member"]
          }
        }
} as const
