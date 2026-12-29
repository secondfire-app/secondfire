BEGIN;
SET LOCAL search_path = pg_catalog, public, pg_temp;

-- PostgreSQL's built-in EXECUTE grant can only be removed at the creator level.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Limit the change to project signatures. Deferred migrations can retire some
-- of these functions before or after this migration runs.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid, p.oid::regprocedure AS signature, p.prorettype = 'trigger'::regtype AS is_trigger
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege('public', p.oid, 'EXECUTE')
      AND ((p.prorettype = 'trigger'::regtype AND p.pronargs = 0 AND p.proname IN (
        'audit_events_append_only', 'billing_audit_account_closed', 'billing_audit_credit',
        'billing_audit_immutable', 'billing_audit_lot', 'billing_audit_revision',
        'billing_audit_usage', 'billing_credit_identity_immutable', 'billing_entry_service_kind',
        'bridge_run_instructions', 'clear_detached_mailbox_recipients',
        'clear_routine_computer_on_device_change', 'clear_routine_computer_prompt_hash',
        'clear_routine_failure_paused', 'clear_routine_items_on_transfer',
        'deployment_settings_host_enabled_at', 'ensure_default_space_membership',
        'import_ai_decision', 'lock_legacy_ai_member', 'lock_seat_account_creation',
        'mcp_inventory_origin', 'mirror_run_instructions', 'pilot_end_sign_ins', 'pilot_new_yes',
        'preserve_legacy_run_retry_wake', 'project_ai_decision', 'push_registrations_unmirror',
        'push_tokens_mirror', 'refuse_runs_in_paused_space', 'remove_run_task', 'revoke_bot_screens',
        'revoke_computer_screens', 'routine_previous_write', 'routine_project_subscriptions',
        'schedule_departed_calendar_disconnect', 'schedule_run_reply_delivery', 'schedule_seat_sync',
        'secondfire_guard_base_memory_write', 'secondfire_johnny_clear_follow_on_unshare',
        'secondfire_lock_arkbrain_membership_addition', 'secondfire_memory_directory_changed',
        'secondfire_pilot_model_agent_space', 'secondfire_pilot_on_space_delete_receipts',
        'secondfire_pilot_on_space_member_delete', 'secondfire_pilot_on_space_member_insert',
        'secondfire_pilot_on_user_delete', 'secondfire_pilot_refuse_guest_promotion',
        'secondfire_resume_arkbrain_event_purges', 'secondfire_stage_arkbrain_bot_purge',
        'secondfire_stage_arkbrain_space_seed', 'secondfire_wait_for_memory_moves',
        'security_events_append_only', 'shred_space_keys', 'shred_user_vault_keys',
        'signal_bot_computer_change', 'signal_computer_lease_released',
        'signal_computer_maintenance_end', 'signal_guest_departures', 'signal_integration_item',
        'signal_inventory_membership', 'signal_inventory_organization', 'signal_landing_space_change',
        'signal_run_lease_change', 'thread_reads_mirror_unread'
      )) OR p.oid IN (
        to_regprocedure('app_rls_bypass()'),
        to_regprocedure('queue_seat_sync(text)'),
        to_regprocedure('routine_legacy_subscriptions(routines)'),
        to_regprocedure('signal_integration_inventory(text)'),
        to_regprocedure('signal_lease_topic(text)'),
        to_regprocedure('secondfire_pilot_actor_space()'),
        to_regprocedure('secondfire_pilot_actor_user()'),
        to_regprocedure('secondfire_johnny_native_chat(text)'),
        to_regprocedure('secondfire_johnny_chat_reader(text,text)'),
        to_regprocedure('secondfire_memory_switch_lock(text,boolean)'),
        to_regprocedure('secondfire_queue_memory_sync(text,integer)')
      ))
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fn.signature);
    IF NOT fn.is_trigger THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO rakazo_app', fn.signature);
    END IF;
    IF has_function_privilege('public', fn.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Cannot restrict execution of %. Run migrations as the function owner.', fn.signature;
    END IF;
  END LOOP;
END $$;
COMMIT;
