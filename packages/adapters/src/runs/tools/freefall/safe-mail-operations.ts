import type { SafeOperations } from "./app-operations.js";

const words = (text: string): readonly string[] => text.trim().split(/\s+/);

/**
 * The operations of the mail apps in `KNOWN_APPS` that need no mandatory confirmation: `reads`,
 * and `changes` that send no email, delete none and move no money. Anything doubtful stays out, so
 * it asks: rules that act on later email, account and access settings, and generic API calls.
 */
export const SAFE_MAIL_OPERATIONS: Readonly<Record<string, SafeOperations>> = {
  gmail: {
    reads: words(`
      download_attachment drafts_get drafts_list fetch_emails fetch_message_by_message_id
      fetch_message_by_thread_id find_email get_attachment get_attachment_content
      get_auto_forwarding get_contacts get_current_user get_filter get_label
      get_language_settings get_message get_people get_profile get_send_as_alias
      get_thread get_vacation_settings history_list labels_list list_cse_identities
      list_cse_keypairs list_delegate_options list_filters list_forwarding_addresses
      list_messages list_send_as list_send_as_aliases list_signature_options
      list_smime_info list_thread_messages list_threads messages_attachments_get
      search_people search_threads settings_cse_identities_get
      settings_cse_identities_list settings_cse_keypairs_get settings_cse_keypairs_list
      settings_delegates_get settings_delegates_list settings_filters_get
      settings_filters_list settings_forwarding_addresses_get
      settings_forwarding_addresses_list settings_get_auto_forwarding settings_get_imap
      settings_get_pop settings_send_as_get settings_send_as_list
      settings_send_as_smime_info_get settings_send_as_smime_info_list who_am_i
    `),
    changes: words(`
      create_draft create_email_draft create_label delete_draft delete_filter delete_label
      drafts_update import_message insert_message labels_patch labels_update
      messages_untrash patch_send_as remove_label settings_delegates_delete
      settings_filters_delete settings_forwarding_addresses_delete settings_send_as_create
      settings_send_as_delete settings_send_as_patch settings_send_as_smime_info_delete
      settings_send_as_smime_info_insert settings_send_as_smime_info_set_default
      settings_send_as_update settings_update_language stop stop_watch threads_untrash
      unlabel_message unlabel_thread unmark_message_spam unmark_thread_spam update_contact
      update_org_signature update_primary_signature update_send_as watch
    `),
  },
  outlook: {
    reads: words(`
      count_messages download_attachment download_group_post_attachment
      download_profile_photo find_contacts find_email find_meeting_times
      find_shared_folder_email get_calendar get_calendar_event
      get_calendar_event_attachment get_calendar_from_event get_calendar_from_group
      get_calendar_group get_calendar_group_calendar_event_extension
      get_calendar_group_event_attachment get_calendar_group_schedule
      get_calendar_permission get_calendar_permission_from_calendar get_calendar_schedule
      get_calendar_view get_child_folder_message get_child_folder_message_content
      get_child_mail_folder get_contact_extension get_contact_folder
      get_contact_from_folder get_contact_photo_metadata get_current_user
      get_drafts_mail_folder get_drive_item get_event get_event_attachment
      get_event_calendar_from_group get_folder get_group get_group_event
      get_group_post_attachment get_inference_classification get_mail_delta
      get_mail_folder get_mail_folder_message get_mail_folder_message_rule get_mail_tips
      get_mailbox_settings get_master_categories get_master_category
      get_me_contact_folders_child_folder get_me_contact_from_child_folder
      get_me_contact_photo get_me_contacts get_me_mail_folder_message_attachment
      get_me_mail_folders_messages_extensions get_me_message_mime_content get_me_outlook
      get_message get_message_extension get_nested_folder_message_attachment
      get_planner_plan get_profile get_schedule get_shared_folder get_supported_languages
      get_supported_time_zones get_todo_task get_user_by_email
      get_user_calendar_allowed_sharing_roles get_user_calendar_group_calendar_permission
      get_user_calendar_group_event get_user_event_extension get_user_messages_attachments
      list_assigned_planner_tasks list_calendar_calendar_view
      list_calendar_event_attachments list_calendar_group_calendar_events
      list_calendar_group_calendars list_calendar_group_event_attachments
      list_calendar_permissions list_calendar_view_delta list_calendars list_chat_messages
      list_chats list_child_folder_contacts list_child_folder_messages
      list_child_mail_folders list_contact_folders_delta list_contact_options
      list_contacts list_contacts_delta list_direct_group_memberships list_email_rules
      list_event_attachments list_event_calendar_calendar_permissions list_event_instances
      list_events list_folder_ids_options list_folders list_group_calendar_view
      list_group_conversation_threads list_group_conversations list_group_post_attachments
      list_group_thread_posts list_group_threads list_important_mail
      list_inference_classification_overrides list_labels list_license_details
      list_mail_folder_message_attachments list_mail_folder_message_rules
      list_mail_folder_messages list_mail_folders list_mail_folders_delta
      list_master_categories list_message_attachments_from_child_folder list_messages
      list_notification_subscriptions list_organizations list_outlook_attachments
      list_places list_planner_plan_buckets list_primary_calendar_permissions
      list_reminders list_sent_items_messages list_shared_folders list_to_do_lists
      list_todo_tasks list_user_calendar_event_instances
      list_user_calendar_group_event_instances list_user_calendars_events list_users
      query_emails search_events search_messages search_people search_sites
      translate_exchange_ids who_am_i
    `),
    changes: words(`
      accept_event add_event_attachment add_label_to_email add_mail_attachment
      batch_update_messages calendar_create_event cancel_calendar_event
      cancel_calendar_group_calendar_event cancel_event copy_mail_folder copy_message
      copy_message_from_child_folder copy_message_from_mail_folder
      create_attachment_upload_session create_attachment_upload_session_in_child_folder
      create_cal_group_event_attach_upload create_calendar
      create_calendar_event_attachment create_calendar_event_attachment_upload_session
      create_calendar_event_in_calendar create_calendar_group
      create_calendar_group_calendar_event_attachment
      create_calendar_group_calendar_event_extension create_calendar_permission
      create_contact create_contact_folder create_contact_folder_child_folder create_draft
      create_draft_email create_draft_reply create_event_attachment
      create_event_attachment_upload_session create_forward_draft create_mail_folder
      create_mail_folder_message create_mail_folder_message_attachment
      create_mail_folder_message_attachment_upload_session create_master_category
      create_me_calendar_event_extension create_me_child_folder_message
      create_me_contact_folders_contacts_extensions create_me_contact_in_child_folder
      create_me_event create_me_inference_classification_override
      create_me_mail_folder_message_reply_all_draft create_me_message_reply_all_draft
      create_me_reply_all_draft create_message_attachment create_task
      create_user_calendar_group_event create_user_contacts_extensions
      create_user_event_calendar_permission create_user_mail_child_folder_msg_ext
      create_user_mail_folder_message_extension
      create_user_mail_folder_message_reply_draft create_user_mail_folders_child_folders
      create_user_message decline_event delete_calendar delete_calendar_event
      delete_calendar_event_attachment delete_calendar_event_from_specific_calendar
      delete_calendar_from_group delete_calendar_group
      delete_calendar_group_calendar_event delete_calendar_group_event_attachment
      delete_calendar_group_event_permanently delete_calendar_permanently
      delete_calendar_permission delete_child_contact_folder_permanently delete_contact
      delete_contact_folder delete_contact_folder_child_folder
      delete_contact_folder_permanently delete_contact_from_child_folder_permanently
      delete_contact_from_folder_permanently delete_contact_permanently
      delete_contacts_extensions delete_email_rule delete_event delete_event_attachment
      delete_event_extension delete_event_permanently delete_master_category
      delete_me_contact_folder_contact_extension
      delete_me_inference_classification_override delete_me_mail_folder_message_rule
      delete_me_mail_folders_child_folders_messages_extens
      delete_me_mail_folders_messages_attachments
      delete_me_mail_folders_messages_extensions delete_me_messages_attachments
      delete_message_extension delete_primary_calendar_permission delete_todo_task
      delete_user_calendar_event_permanently dismiss_calendar_event_reminder
      dismiss_event_reminder dismiss_event_reminder_from_group modify_email pin_message
      remove_label_from_email save_contact snooze_calendar_group_event_reminder
      snooze_event_reminder snooze_user_calendar_event_reminder update_calendar_event
      update_calendar_event_in_calendar update_calendar_group
      update_calendar_group_calendar_permission update_calendar_groups_calendars_events
      update_calendar_permission update_child_folder_contact update_contact
      update_contact_folder update_email update_event_extension
      update_event_extension_in_calendar_group update_inference_classification
      update_mail_folder update_master_category update_me_contacts_extensions
      update_todo_checklist_item update_todo_task update_user_calendar
      update_user_child_folder_message update_user_contacts_extensions_direct
      update_user_inference_classification_override update_user_mail_folder_message
      update_user_mail_folder_message_extension update_user_mail_folders_child_folders
      update_user_message_extension
    `),
  },
  fastmail: {
    reads: words(`
      list_calendars list_folders list_identities read_email read_note read_thread
      search_contacts search_email search_events search_notes search_org_contacts
    `),
    changes: words(`
      add_to_note archive_email compose_event create_contact create_event create_note
      delete_contact delete_event delete_note draft_email rsvp_event set_memo
      update_contact update_event update_note upload_attachment
    `),
  },
  zoho_mail: {
    reads: words(`
      accounts_get_signatures accounts_list_accounts folders_get_folder
      folders_list_folders groups_get_group groups_list_moderated_messages
      groups_list_moderation_emails labels_list_labels list_account_options list_bookmarks
      list_organization_accounts list_organization_domains messages_download_attachment
      messages_get_attachment_info messages_get_message_content
      messages_get_message_headers messages_get_message_metadata messages_list_emails
      organization_get_user_storage_details search_messages tasks_list_personal_tasks
    `),
    changes: words(`
      accounts_create_signature accounts_update_display_name accounts_update_signature
      create_task delete_label folders_create_folder labels_create_label
      messages_create_draft messages_upload_attachment tasks_create_group_task
      tasks_create_personal_task tasks_update_group_task verify_domain_records
    `),
  },
  inbox_zero: {
    reads: words("browse_mail open_mail read_mail"),
    changes: words("save_mail_draft"),
  },
  resend: {
    reads: words(`
      get_automation get_automation_run get_broadcast get_contact get_contact_import
      get_contact_property get_domain_claim get_domain_connect_link get_email_attachment
      get_email_metrics get_event get_inbox_agent get_inbox_draft get_inbox_thread
      get_inbox_thread_email get_log get_received_email get_received_email_attachment
      get_security_check get_segment get_sent_email_attachment get_suppression
      get_template get_tiptap_json_content get_topic get_usage get_webhook
      get_webhook_event list_all_contacts list_api_keys list_audiences
      list_automation_runs list_automations list_broadcast_clicked_links
      list_broadcast_recipients list_broadcasts list_contact_imports
      list_contact_properties list_contact_segments list_contact_topics list_contacts
      list_domains list_email_attachments list_emails list_events list_inbox_drafts
      list_inbox_labels list_inbox_thread_emails list_inbox_threads list_inboxes list_logs
      list_oauth_grants list_received_email_attachments list_received_emails
      list_security_checks list_segments list_sent_email_attachments list_suppressions
      list_templates list_topics list_webhook_event_attempts list_webhook_events
      list_webhooks retrieve_audience retrieve_contact retrieve_domain retrieve_email
      search_inbox_threads
    `),
    changes: words(`
      add_contact_to_segment add_suppression batch_add_suppressions
      batch_remove_suppressions cancel_automation_run cancel_broadcast cancel_email
      compose_broadcast compose_template create_audience create_contact
      create_contact_import create_contact_property create_domain create_domain_claim
      create_draft_broadcast create_inbox create_inbox_draft create_inbox_label
      create_segment create_suppression create_template create_topic create_webhook
      delete_api_key delete_audience delete_automation delete_broadcast delete_contact
      delete_contact_by_id delete_contact_property delete_domain delete_event
      delete_segment delete_suppression delete_template delete_topic delete_webhook
      duplicate_broadcast duplicate_template publish_template recheck_security_checks
      remove_automation remove_broadcast remove_contact remove_contact_from_segment
      remove_contact_property remove_inbox_draft remove_inbox_label
      remove_inbox_thread_label remove_suppression remove_template remove_webhook
      replay_webhook_event stop_automation update_broadcast update_contact
      update_contact_property update_contact_topics update_domain update_draft_broadcast
      update_inbox update_inbox_draft update_inbox_label update_segment update_template
      update_topic update_webhook verify_domain verify_domain_claim
    `),
  },
  sendgrid: {
    reads: words(`
      domain_warn_list download_csv export_contacts export_single_send_stats
      filter_all_messages filter_messages_by_message_id get_a_block get_a_contact_by_id
      get_a_global_suppression get_a_list_of_all_ip_addresses_on_your_account
      get_a_list_of_all_senders get_a_list_of_subusers_assigned_to_an_ip
      get_a_specific_sender get_a_user_s_account_information get_a_user_s_profile
      get_account_offerings get_all_accounts get_all_automation_stats
      get_all_available_offerings get_all_bounces get_all_categories
      get_all_existing_exports get_all_field_definitions
      get_all_ip_pools_that_have_associated_ips get_all_sender_identities
      get_all_single_sends get_all_single_sends_stats
      get_all_sso_certificates_by_integration get_all_sso_integrations
      get_all_verified_senders get_an_account_s_state get_an_sso_certificate
      get_an_sso_integration get_automation_click_tracking_stats_by_id
      get_automation_stats_by_id get_batched_contacts_by_ids get_bounce_class_stats
      get_bulk_validation_job get_contact_lists get_contacts_by_emails
      get_contacts_by_identifiers get_design get_details_for_an_ip_address
      get_details_for_an_ip_pool get_email_suppression_groups
      get_engagement_quality_scores get_geo_stats
      get_information_on_a_single_suppression_group get_integration get_ip_warmup_status
      get_ips_assigned_to_an_ip_pool get_list_contact_count get_list_of_segments
      get_open_tracking_settings get_recipient_upload_status get_remaining_ips_count
      get_sample_contacts get_send_grid_pre_built_design
      get_signed_event_webhook_s_public_key get_single_send_by_id
      get_single_send_click_tracking_stats_by_id get_single_send_stats_by_id
      get_single_sends_search get_subuser_monthly_stats
      get_subusers_engagement_quality_scores get_suppression_groups
      get_teammate_subuser_access get_the_credits_for_a_subuser
      get_the_default_authentication get_the_settings_for_a_single_event_webhook
      get_total_contact_count get_user_scopes import_contacts_status
      list_all_authenticated_domains list_all_subusers list_api_keys
      list_asm_group_id_options list_asm_groups_to_display_options
      list_blocked_emails_options list_blocks list_bounced_emails_options
      list_bulk_email_validation_jobs list_category_ids_options list_contact_email_options
      list_design_id_options list_designs list_from_email_options
      list_global_suppression_email_options list_global_suppressions list_integration
      list_segment_ids_options list_send_grid_pre_built_designs list_sender_id_options
      list_template_id_options list_user_auth_domains request_csv retrieve_a_bounce
      retrieve_a_branded_link retrieve_a_count_of_recipients retrieve_a_custom_field
      retrieve_a_global_suppression retrieve_a_list_of_currently_allowed_ips
      retrieve_a_reverse_dns_record retrieve_a_single_campaign retrieve_a_single_list
      retrieve_a_single_recipient retrieve_a_single_transactional_template
      retrieve_a_specific_alert retrieve_a_specific_allowed_ip retrieve_a_specific_block
      retrieve_a_specific_invalid_email retrieve_a_specific_parse_setting
      retrieve_a_specific_spam_report retrieve_a_specific_transactional_template_version
      retrieve_a_subuser_s_branded_link retrieve_access_requests
      retrieve_address_whitelist_mail_settings retrieve_all_alerts
      retrieve_all_assigned_ips retrieve_all_blocks retrieve_all_bounces
      retrieve_all_branded_links retrieve_all_campaigns retrieve_all_categories
      retrieve_all_custom_fields retrieve_all_global_suppressions
      retrieve_all_invalid_emails retrieve_all_ip_addresses retrieve_all_ip_pools
      retrieve_all_ip_pools_an_ip_address_belongs_to retrieve_all_ips_currently_in_warmup
      retrieve_all_lists retrieve_all_mail_settings retrieve_all_of_your_event_webhooks
      retrieve_all_parse_settings retrieve_all_pending_teammates
      retrieve_all_recent_access_attempts retrieve_all_recipients_on_a_list
      retrieve_all_reverse_dns_records retrieve_all_scheduled_sends
      retrieve_all_spam_reports retrieve_all_suppressions
      retrieve_all_suppressions_for_a_suppression_group retrieve_all_teammates
      retrieve_all_the_ips_in_a_specified_pool retrieve_an_authenticated_domain
      retrieve_an_existing_api_key retrieve_bounce_classification_totals
      retrieve_bounce_purge_mail_settings retrieve_click_track_settings
      retrieve_current_enforced_tls_settings retrieve_email_statistics_by_browser
      retrieve_email_statistics_by_client_type retrieve_email_statistics_by_device_type
      retrieve_email_statistics_by_mailbox_provider
      retrieve_email_statistics_for_categories retrieve_email_statistics_for_your_subusers
      retrieve_footer_mail_settings retrieve_forward_bounce_mail_settings
      retrieve_forward_spam_mail_settings retrieve_global_email_statistics
      retrieve_google_analytics_settings retrieve_legacy_template_mail_settings
      retrieve_monthly_stats_for_all_subusers retrieve_paged_transactional_templates
      retrieve_recipients retrieve_recipients_on_a_segment retrieve_reserved_fields
      retrieve_scheduled_send retrieve_single_segment_endpoint retrieve_specific_teammate
      retrieve_stats_by_a_specific_client_type retrieve_subscription_tracking_settings
      retrieve_subuser_reputations retrieve_sums_of_email_stats_for_each_category
      retrieve_the_count_of_billable_recipients retrieve_the_default_branded_link
      retrieve_the_lists_that_a_recipient_is_on retrieve_tracking_settings
      retrieve_user_s_authenticated_domains retrieve_your_account_email_address
      retrieve_your_credit_balance retrieve_your_username
      retrieves_inbound_parse_webhook_statistics returns_a_list_of_all_partner_settings
      search_contacts search_for_suppressions_within_a_group search_recipients
      sum_email_stats_for_subusers validate_a_batch_id validate_a_branded_link
      validate_a_domain_authentication validate_a_reverse_dns_record validate_an_email
      view_a_sender_identity view_scheduled_time_of_a_campaign
    `),
    changes: words(`
      activate_template_version add_a_batch_of_ips_to_an_ip_pool
      add_a_single_recipient_to_a_list add_an_ip_address_to_a_pool
      add_an_ip_to_an_authenticated_domain add_email_to_global_suppression
      add_or_update_a_contact add_suppressions_to_a_suppression_group
      add_to_global_suppressions_group authenticate_a_domain bulk_delete_single_sends
      cancel_or_pause_a_scheduled_send create_a_branded_link create_a_campaign
      create_a_custom_field create_a_list create_a_new_alert create_a_new_event_webhook
      create_a_new_suppression_group create_a_new_transactional_template_version
      create_a_parse_setting create_a_segment create_a_sender create_a_sender_identity
      create_a_transactional_template create_an_ip_pool
      create_an_ip_pool_with_a_name_and_ip_assignments create_contact_list
      create_custom_field_definition create_design create_integration
      delete_a_batch_of_ips_from_an_ip_pool delete_a_bounce delete_a_branded_link
      delete_a_campaign delete_a_contact_identifier delete_a_custom_field
      delete_a_global_suppression delete_a_parse_setting delete_a_recipient
      delete_a_reverse_dns_record delete_a_segment delete_a_sender
      delete_a_sender_identity delete_a_single_event_webhook_by_id
      delete_a_single_recipient_from_a_single_list delete_a_specific_block
      delete_a_specific_invalid_email delete_a_specific_spam_report
      delete_a_suppression_from_a_suppression_group delete_a_suppression_group
      delete_a_template delete_a_transactional_template_version delete_an_alert
      delete_an_authenticated_domain delete_an_ip_pool delete_api_keys delete_blocks
      delete_bulk_integration delete_contacts delete_custom_field_definition delete_design
      delete_invalid_emails delete_list delete_single_send_by_id
      delete_single_send_schedule delete_spam_reports delete_verified_sender
      duplicate_a_transactional_template duplicate_design
      duplicate_send_grid_pre_built_design duplicate_single_send
      edit_a_transactional_template edit_a_transactional_template_version
      edit_verified_sender export_contacts_status import_contacts
      manually_refresh_a_segment remove_an_ip_address_from_a_pool
      remove_an_ip_from_an_authenticated_domain remove_contact_from_list
      remove_list_and_optional_contacts remove_segment_without_affecting_contacts
      rename_an_ip_pool set_up_reverse_dns start_warming_up_an_ip_address
      stop_warming_up_an_ip_address test_an_event_webhook_s_settings
      toggle_webhook_signature unschedule_a_scheduled_campaign update_a_branded_link
      update_a_campaign update_a_list update_a_parse_setting update_a_segment
      update_a_sender update_a_sender_identity update_a_single_event_webhook_by_id
      update_a_suppression_group update_a_user_s_profile
      update_address_whitelist_mail_settings update_an_alert
      update_an_authenticated_domain update_an_ip_pool_name update_api_key_name
      update_bounce_purge_mail_settings update_click_tracking_settings
      update_custom_field_definition update_design update_details_for_an_ip_address
      update_enforced_tls_settings update_footer_mail_settings
      update_google_analytics_settings update_integration update_open_tracking_settings
      update_subscription_tracking_settings update_template_mail_settings
      verify_sender_request
    `),
  },
  mailgun: {
    reads: words(`
      get_email_preview_qa get_inbox_placement_result get_metrics_summary
      get_preview_client_result get_preview_result get_preview_test_status
      get_v3_domain_bounces get_v3_domain_bounces_address get_v3_domain_complaints
      get_v3_domain_templates get_v3_domain_unsubscribes get_v3_domains_name_tracking
      get_v4_domains get_v4_domains_name list_domain_options list_domains
      list_list_options list_mailinglist_members list_preview_clients list_preview_tests
      mailgun_list_toolsets post_v1_analytics_logs post_v1_analytics_metrics
      post_v2_bounce_classification_metrics retrieve_mailinglist_member validate_email
    `),
    changes: words(`
      create_mailinglist_member delete_mailinglist_member post_v3_domain_templates
      post_v3_domain_templates_template_versions post_v3_domains_domain_webhooks
      post_v3_lists post_v3_lists_list_address_members put_v3_domain_templates_template
      put_v3_domain_templates_template_versions_version
      put_v3_domains_domain_webhooks_webhook put_v3_domains_name_tracking_click
      put_v3_domains_name_tracking_open put_v3_domains_name_tracking_unsubscribe
      put_v3_lists_list_address put_v3_lists_list_address_members_member_address
      put_v4_domains_name_verify suppress_email verify_email
    `),
  },
  postmark: {
    reads: words(`
      check_spam_score diagnose_delivery get_bounce get_bounce_counts get_bounce_dump
      get_browser_platform_usage get_browser_usage get_bulk_email_status get_click_counts
      get_clicks_by_browser_family get_clicks_by_location get_delivery_stats get_domain
      get_email_client_usage get_email_open_counts get_email_platform_usage
      get_inbound_message_details get_message_clicks get_message_details get_message_opens
      get_message_stream get_opens_by_platform get_outbound_message_details
      get_outbound_message_dump get_outbound_overview get_sent_counts get_server
      get_server_info get_spam_complaints get_template get_tracked_email_counts
      get_webhook get_webhook_statistics list_bulk_email_requests list_domain_id_options
      list_domains list_inbound_rules list_message_streams list_outbound_message_clicks
      list_outbound_message_opens list_sender_signatures list_server_id_options
      list_signature_id_options list_suppressions list_templates list_webhooks
      search_bounces search_inbound_messages search_outbound_messages validate_template
    `),
    changes: words(`
      activate_bounce archive_message_stream create_domain create_inbound_rule
      create_message_stream create_signature create_suppressions create_template
      create_webhook delete_domain delete_inbound_rule delete_signature
      delete_suppressions delete_template delete_webhook edit_template edit_webhook
      rotate_dkim_keys unarchive_message_stream update_message_stream update_signature
      verify_dkim verify_return_path verify_webhook
    `),
  },
  mailchimp: {
    reads: words(`
      campaign_abuse_report_details campaign_statistics_feedback get_abuse_report
      get_account_export_info get_advanced_segment get_advanced_segment_contacts
      get_advanced_segment_count get_audience get_audiences_contacts
      get_audiences_contacts_detail get_authorized_app_info get_automated_email_subscriber
      get_automation_info get_batch_operation_status get_batch_webhook_info get_campaign
      get_campaign_content get_campaign_feedback_message get_campaign_folder
      get_campaign_info get_campaign_link_details get_campaign_recipient_info
      get_campaign_report get_campaign_send_checklist get_campaigns_id
      get_campaigns_id_content get_campaigns_id_send_checklist get_cart_info
      get_cart_line_item get_clicked_link_subscriber get_connected_site get_conversation
      get_customer_info get_domain_info get_ecommerce_stores_id_products
      get_facebook_ad_info get_facebook_ad_report get_file get_folder
      get_growth_history_by_month get_information_about_all_surveys_for_a_list
      get_interest_category_info get_interest_in_category get_landing_page_content
      get_landing_page_info get_landing_page_report get_latest_chimp_chatter get_list
      get_list_activities get_list_info get_list_member_activity get_list_member_tags
      get_lists_id get_lists_id_activity get_lists_id_growth_history
      get_lists_id_segments_id get_member_info get_member_note get_merge_field get_message
      get_opened_campaign_subscriber get_order_info get_order_line_item
      get_product_image_info get_product_info get_product_variant_info get_promo_code
      get_promo_rule get_reports_id get_reports_id_click_details
      get_reports_id_domain_performance get_reports_id_ecommerce_product_activity
      get_reports_id_open_details get_search_campaigns get_search_members
      get_segment_contacts get_segment_info get_segment_snapshot get_sms_campaign
      get_sms_campaign_content get_store_info get_subscriber_email_activity
      get_subscriber_removed_from_workflow get_survey get_survey_question_report
      get_survey_report get_survey_response get_template_folder get_template_info
      get_templates get_templates_id get_unsubscribed_member get_webhook_info
      get_workflow_email_info list_abuse_reports list_account_exports list_account_orders
      list_activity_feed_resources list_advanced_segments list_all_segments
      list_answers_for_question list_api_root_resources list_audiences
      list_authorized_apps list_automated_email_subscribers list_automated_emails
      list_automations list_batch_requests list_batch_webhooks list_campaign_click_details
      list_campaign_feedback list_campaign_folders list_campaign_id_options
      list_campaign_open_details list_campaign_product_activity list_campaign_recipients
      list_campaign_reports list_campaigns list_cart_line_items list_carts
      list_child_campaign_reports list_clicked_link_subscribers list_connected_sites
      list_conversations list_customer_journeys list_customers
      list_domain_performance_stats list_ecommerce_resources list_eep_url_activity
      list_email_activity list_facebook_ads list_facebook_ads_reports
      list_facebook_ecommerce_report list_file_manager_resources list_folders
      list_growth_history_data list_interest_categories list_interests_in_category
      list_landing_pages list_landing_pages_reports list_list_id_options list_locations
      list_member_events list_member_goal_events list_member_tags list_members_in_segment
      list_members_info list_merge_fields list_messages list_order_line_items list_orders
      list_product list_product_images list_product_variants list_promo_codes
      list_promo_rules list_recent_activity list_recent_member_notes
      list_reporting_resources list_segment_member list_segment_snapshot_members
      list_segments list_sending_domains list_signup_forms list_sms_campaigns
      list_store_id_options list_stored_files list_stores
      list_subscribers_removed_from_workflow list_survey_question_reports
      list_survey_reports list_survey_responses list_template_folders list_templates
      list_top_email_clients list_top_open_activities list_unsubscribed_members
      list_webhooks ping retrieve_campaign_abuse_complaints retrieve_folder_contents
      search_campaign search_for_tags_on_a_list_by_name search_lists search_member
      search_tags_by_name search_tools view_default_content view_recent_activity
      view_recent_activity50
    `),
    changes: words(`
      add_batch_webhook add_campaign add_campaign_feedback add_campaign_folder add_cart
      add_cart_line_item add_connected_site add_contact_to_audience add_customer
      add_domain_to_account add_export add_file add_folder add_interest_category
      add_interest_in_category add_landing_page add_list add_list_member add_member_note
      add_member_to_segment add_merge_field add_note_to_subscriber
      add_or_remove_member_tags add_or_update_customer add_or_update_list_member
      add_or_update_product_variant add_or_update_subscriber add_order_line_item
      add_product add_product_image add_product_variant add_promo_code add_promo_rule
      add_remove_member_tags add_segment add_segment_member add_store
      add_subscriber_to_tag add_template add_template_folder add_webhook
      archive_audience_contact archive_automation archive_contact archive_list_member
      batch_add_or_remove_members batch_subscribe_or_unsubscribe cancel_campaign
      cancel_sms_campaign create_advanced_segment create_campaign create_list
      create_segment_snapshot create_sms_campaign create_survey customize_signup_form
      delete_advanced_segment delete_audience_contact delete_batch_request
      delete_batch_webhook delete_campaign delete_campaign_feedback_message
      delete_campaign_folder delete_cart delete_cart_line_item delete_connected_site
      delete_customer delete_domain delete_file delete_folder delete_interest_category
      delete_interest_in_category delete_landing_page delete_list delete_list_member
      delete_merge_field delete_note delete_order delete_order_line_item delete_product
      delete_product_image delete_product_variant delete_promo_code delete_promo_rule
      delete_segment delete_sms_campaign delete_store delete_survey delete_template
      delete_template_folder delete_webhook delete_workflow_email
      disable_connected_site_pixel edit_campaign_template_content
      enable_connected_site_pixel forget_contact patch_campaigns_id
      patch_lists_id_segments_id pause_automated_email pause_automation_emails
      pause_rss_campaign post_campaigns post_campaigns_id_actions_unschedule
      post_lists_id_segments publish_a_survey publish_landing_page
      put_campaigns_id_content remove_list_member_from_segment remove_segment_member
      remove_subscriber_from_workflow replicate_campaign replicate_survey
      set_campaign_content set_sms_campaign_content unpublish_a_survey
      unpublish_landing_page unschedule_campaign unsubscribe_email update_advanced_segment
      update_audiences_contacts update_batch_webhook update_campaign
      update_campaign_feedback_message update_campaign_folder update_campaign_settings
      update_cart update_cart_line_item update_connected_site update_customer update_file
      update_folder update_interest_category update_interest_in_category
      update_landing_page update_list update_list_member update_lists_segments
      update_merge_field update_note update_order_line_item update_product
      update_product_image update_product_variant update_promo_code update_promo_rule
      update_sms_campaign update_store update_survey update_template
      update_template_folder update_webhook update_workflow_email
      upsert_ecommerce_stores_products verify_connected_site_script verify_domain
    `),
  },
  klaviyo: {
    reads: words(`
      ask_analytics_question create_campaign_recipient_estimation_job
      create_template_render dashboard_overview get_account get_account_details
      get_agent_knowledge get_agent_messages_for_customer_agent_conversation
      get_agent_secret get_agent_skill get_agent_tool get_all_universal_content
      get_api_log get_application get_audience_for_campaign_message
      get_audience_id_for_campaign_message get_audience_ids_for_campaign
      get_authorized_user get_billing_usage get_brand_button get_brand_color
      get_brand_email_default get_brand_logo get_brand_social_group get_brand_voice
      get_bulk_create_catalog_items_job get_bulk_create_coupon_code_jobs
      get_bulk_create_variants_job get_bulk_delete_catalog_items_job
      get_bulk_delete_variants_job get_bulk_import_profiles_job
      get_bulk_profile_import_job_errors get_bulk_profile_import_job_lists
      get_bulk_profile_import_job_relationships_lists
      get_bulk_profile_import_job_relationships_profiles get_bulk_suppress_profiles_job
      get_bulk_unsuppress_profiles_job get_bulk_update_catalog_items_job
      get_bulk_update_categories_job get_bulk_update_variants_job get_campaign
      get_campaign_audience get_campaign_audiences_for_campaign
      get_campaign_campaign_messages get_campaign_id_for_campaign_audience
      get_campaign_ids_for_tag get_campaign_message_relationships_campaign
      get_campaign_message_relationships_template get_campaign_message_template
      get_campaign_recipient_estimation get_campaign_recipient_estimation_job
      get_campaign_relationships_tags get_campaign_report get_campaign_send_job
      get_campaign_tags get_campaign_variation get_campaign_variation_for_translation
      get_campaign_variation_id_for_translation get_catalog_categories
      get_catalog_category get_catalog_category_items
      get_catalog_category_relationships_items get_catalog_item
      get_catalog_item_categories get_catalog_item_relationships_categories
      get_catalog_item_variants get_catalog_variant get_client_geofences
      get_client_ip_allowlist get_client_review_values_reports get_client_reviews
      get_conversation_for_profile get_conversation_id_for_profile
      get_conversation_ids_for_profile get_coupon get_coupon_code
      get_coupon_code_relationships_coupon get_coupon_codes_for_coupon
      get_coupon_id_for_coupon_code get_create_categories_job get_create_items_job
      get_create_variants_job get_current_schema_for_object_type
      get_current_schema_id_for_object_type get_custom_metric
      get_custom_metric_for_mapped_metric get_custom_metric_id_for_mapped_metric
      get_customer_agent get_data_source get_delete_categories_job get_delete_items_jobs
      get_delete_variants_job get_download_for_event_bulk_export_job
      get_download_for_profile_bulk_export_job get_draft_schema_for_object_type
      get_draft_schema_id_for_object_type get_email_template get_event
      get_event_bulk_export_job get_event_metric get_event_profile get_event_relationships
      get_flow get_flow_action get_flow_action_for_message get_flow_action_messages
      get_flow_action_relationships_flow get_flow_action_relationships_messages
      get_flow_for_flow_action get_flow_ids_for_tag get_flow_message
      get_flow_message_for_translation get_flow_message_id_for_translation
      get_flow_message_relationships_template get_flow_message_template
      get_flow_relationships_tags get_flow_report get_flow_tags
      get_flows_triggered_by_list get_flows_triggered_by_metric
      get_flows_triggered_by_segment get_form get_form_for_form_version
      get_form_id_for_form_version get_form_version get_ids_for_flows_triggered_by_list
      get_ids_for_flows_triggered_by_metric get_ids_for_flows_triggered_by_segment
      get_image get_image_for_campaign_message get_image_for_campaign_variation
      get_image_id_for_campaign_message get_image_id_for_campaign_variation
      get_ingestion_log_ids_for_object_type get_ingestion_logs_for_object_type
      get_ksql_table get_list get_list_ids_for_tag get_list_profiles
      get_list_relationships get_list_relationships_tags get_list_tags get_location
      get_location_hub_setting get_location_live_event get_managed_dns_record_change_job
      get_managed_dns_record_list_job get_mapped_metric get_message_for_campaign_variation
      get_message_id_for_campaign_variation get_message_ids_for_campaign_audience
      get_messaging_sender_registration_for_text_messaging_sender
      get_messaging_sender_registration_id_for_text_messaging_sender get_metric
      get_metric_for_mapped_metric get_metric_for_metric_property
      get_metric_id_for_mapped_metric get_metric_id_for_metric_property
      get_metric_ids_for_custom_metric get_metric_property get_metrics_for_custom_metric
      get_object_record get_object_records_for_profile get_object_schema
      get_object_schema_relationships get_object_type get_object_type_relationships
      get_object_types_for_profile get_profile get_profile_bulk_export_job
      get_profile_for_push_token get_profile_id_for_push_token
      get_profile_ids_for_object_record get_profile_relationships
      get_profile_schema_relationships get_profile_segments get_profile_type_relationships
      get_profiles_for_list get_profiles_for_segment get_properties_for_metric
      get_property_ids_for_metric get_push_token get_push_token_ids_for_profile
      get_record_ids_for_object_type get_records_for_object_type get_review
      get_schema_version_ids_for_object_type get_schema_versions_for_object_type
      get_secret_ids_for_agent_tool get_secrets_for_agent_tool get_segment
      get_segment_ids_for_tag get_segment_relationships get_segment_tags
      get_segments_for_location get_segments_for_location_live_event get_sending_domain
      get_skills_for_agent_tool get_source_mapping get_source_mapping_for_object_schema
      get_source_mapping_id_for_object_schema get_tag get_tag_group
      get_tag_group_relationships_tags get_tag_ids_for_campaign_message
      get_tag_relationships get_tag_relationships_segments get_tags_for_campaign_message
      get_template get_template_conversion_job get_template_for_translation
      get_template_id_for_translation get_template_universal_content_for_translation
      get_template_universal_content_id_for_translation get_text_messaging_configuration
      get_text_messaging_sender get_text_messaging_sender_registration
      get_tracking_setting get_translation get_universal_content
      get_update_categories_jobs get_update_items_job get_update_variants_jobs get_upload
      get_variant_ids_for_catalog_item get_variation_ids_for_campaign_message
      get_version_ids_for_form get_web_feed get_webhook get_webhook_topic
      list_agent_knowledge list_billing_usage list_conversations
      list_customer_agent_conversations list_email_templates query_api_log_series
      query_api_log_values query_campaign_values query_customer_agent_skill_values
      query_customer_agent_values query_flow_series query_flow_values query_form_series
      query_form_values query_metric_aggregates query_proximity_segment_definition
      query_segment_series query_segment_values query_social_series query_social_values
      read_conversation read_conversation_messages refresh_campaign_recipient_estimation
      render_email_template retrieve_customer_agent_conversation
    `),
    changes: words(`
      add_categories_to_catalog_item add_items_to_catalog_category add_member_to_list
      add_profile_to_list add_segments_to_location add_segments_to_location_live_event
      assign_campaign_message_template assign_template_to_campaign_variation
      bulk_create_catalog_items bulk_create_catalog_variants bulk_create_coupon_codes
      bulk_create_data_source_records bulk_delete_catalog_items
      bulk_delete_catalog_variants bulk_delete_object_records bulk_import_profiles
      bulk_suppress_profiles bulk_unsuppress_profiles bulk_update_catalog_items
      bulk_update_catalog_variants cancel_campaign_send clone_campaign_audience
      clone_campaign_message clone_email_template clone_universal_content
      create_agent_knowledge create_agent_skill create_back_in_stock_subscription
      create_brand_button create_brand_color create_brand_logo create_brand_social_group
      create_campaign create_campaign_audience create_campaign_clone
      create_campaign_message create_campaign_variation create_catalog_category
      create_catalog_category_relationships_items create_catalog_item
      create_catalog_item_relationships_categories create_catalog_variant
      create_client_back_in_stock_subscription create_client_review
      create_client_subscription create_coupon create_coupon_code create_custom_metric
      create_data_source create_data_source_record create_email_template create_form
      create_image_from_upload create_ksql_query create_list create_location
      create_location_live_event create_managed_dns_record_list_job create_new_list
      create_object_schema create_object_schema_relationship create_object_type
      create_or_update_client_profile create_or_update_client_push_token
      create_or_update_dnd_email_template create_or_update_form create_or_update_profile
      create_or_update_push_token create_or_update_segment
      create_or_update_universal_content create_profile create_profile_schema_relationship
      create_push_token create_segment create_sending_domain
      create_sending_domain_activation_job create_sending_domain_verification_job
      create_tag create_tag_group create_tag_relationships
      create_tag_relationships_campaigns create_tag_relationships_flows
      create_tag_relationships_lists create_tag_relationships_segments create_template
      create_template_clone create_template_conversion_job create_translation
      create_universal_content create_upload create_web_feed delete_agent_knowledge
      delete_agent_skill delete_agent_tool delete_brand_button delete_brand_color
      delete_brand_logo delete_brand_social_group delete_campaign delete_campaign_audience
      delete_campaign_message delete_campaign_variation delete_catalog_category
      delete_catalog_category_relationships_items delete_catalog_item
      delete_catalog_item_relationships_categories delete_catalog_variant delete_coupon
      delete_coupon_code delete_custom_metric delete_data_source delete_email_template
      delete_flow delete_flow_action delete_form delete_list delete_location
      delete_location_live_event delete_object_schema_relationship delete_object_type
      delete_profile_schema_relationship delete_push_token delete_segment
      delete_sending_domain delete_tag delete_tag_group delete_tag_relationships
      delete_tag_relationships_campaigns delete_tag_relationships_flows
      delete_tag_relationships_lists delete_tag_relationships_segments delete_template
      delete_translation delete_universal_content delete_web_feed delete_webhook
      merge_profiles publish_form remove_categories_from_catalog_item
      remove_items_from_catalog_category remove_profile_from_list
      remove_segments_from_location remove_segments_from_location_live_event
      remove_tag_from_campaigns remove_tag_from_flows remove_tag_from_lists
      remove_tag_from_segments spawn_bulk_profile_import_job
      spawn_coupon_code_bulk_create_job spawn_create_categories_job spawn_create_items_job
      spawn_create_variants_job spawn_delete_categories_job spawn_delete_items_job
      spawn_delete_variants_job spawn_update_categories_job spawn_update_items_job
      spawn_update_variants_job subscribe_profile_to_marketing subscribe_profiles
      suppress_profiles tag_campaigns tag_flows tag_lists tag_segments unpublish_form
      unregister_client_push_token unsubscribe_profile_from_marketing unsubscribe_profiles
      unsubscribe_profiles_bulk unsuppress_profiles update_agent_knowledge
      update_agent_skill update_brand_button update_brand_color update_brand_email_default
      update_brand_logo update_brand_social_group update_brand_voice update_campaign
      update_campaign_audience update_campaign_message update_campaign_variation
      update_catalog_category update_catalog_category_relationships
      update_catalog_category_relationships_items update_catalog_item
      update_catalog_item_relationships_categories update_catalog_variant
      update_categories_for_catalog_item update_coupon update_coupon_code
      update_custom_metric update_email_template update_form update_image
      update_image_for_campaign_message update_items_for_catalog_category update_list
      update_location update_location_hub_setting update_location_live_event
      update_mapped_metric update_object_schema update_object_schema_relationship
      update_profile update_profile_schema_relationship update_review update_segment
      update_source_mapping update_tag update_tag_group update_template
      update_tracking_setting update_translation update_universal_content update_web_feed
      upload_image_from_file upload_image_from_url
    `),
  },
};
