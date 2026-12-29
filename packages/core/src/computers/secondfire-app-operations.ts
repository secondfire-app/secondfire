/**
 * The apps whose operations Secondfire knows, and what each operation does when a person must
 * confirm it every time. The harmless operations are listed in
 * `packages/adapters/src/runs/tools/freefall/safe-*-operations.ts`; one in neither list asks too.
 * Names come from the apps' public API references, their own MCP servers and the public catalogs of
 * the connectors that serve them. Word order, case, separators and the app's own name do not matter.
 */
export interface AppOperations {
  /** The app's names as connectors and servers spell them. */
  aliases: readonly string[];
  send_email?: readonly string[];
  delete_email?: readonly string[];
  paid_request?: readonly string[];
  /** Changes labels or folders, so its arguments say whether the email lands in the trash. */
  moves?: readonly string[];
}

const words = (text: string): readonly string[] => text.trim().split(/\s+/);

/** Plain names any server of a known app can use. */
export const COMMON_OPERATIONS = {
  send_email: words(`
    send_email send_mail send_message send_draft send_reply send_batch_emails
    send_bulk_emails reply reply_all reply_email reply_mail reply_message reply_thread
    reply_to_email reply_to_mail reply_to_message reply_to_thread reply_all_to_email forward
    forward_email forward_mail forward_message forward_thread schedule_email
    schedule_message schedule_send
  `),
  delete_email: words(`
    delete_email delete_mail delete_message delete_thread delete_conversation trash_email
    trash_mail trash_message trash_thread move_to_trash move_email_to_trash
    move_message_to_trash move_thread_to_trash batch_delete_emails batch_delete_messages
    bulk_delete_emails bulk_delete_messages permanently_delete_email
    permanently_delete_message empty_trash empty_spam empty_folder
  `),
  paid_request: words(`
    pay charge refund capture payout transfer create_payment make_payment send_payment
    execute_payment process_payment confirm_payment capture_payment complete_payment
    create_charge capture_charge charge_customer charge_card create_refund issue_refund
    process_refund refund_payment refund_charge refund_order create_payout send_payout
    create_transfer send_money transfer_money create_payment_intent confirm_payment_intent
    capture_payment_intent pay_invoice pay_order capture_order create_subscription
    update_subscription
  `),
} as const;

export const KNOWN_APPS: Readonly<Record<string, AppOperations>> = {
  gmail: {
    aliases: words("google_mail googlemail gmail"),
    send_email: words("settings_send_as_verify"),
    delete_email: words(`
      mark_message_spam mark_thread_spam apply_sensitive_message_label
      apply_sensitive_thread_label
    `),
    moves: words(`
      add_label_to_email modify_labels batch_modify_messages modify_thread_labels
      messages_modify threads_modify label_message label_thread update_message_labels
    `),
  },
  outlook: {
    aliases: words("microsoft_outlook outlook"),
    send_email: words("forward_user_calendar_event messages_reply_all"),
    delete_email: words(`
      permanent_delete_message delete_mail_folder_message delete_child_folder_message
      delete_message_permanently_from_folder delete_user_child_folder_message_permanently
      delete_mail_folder delete_me_mail_folder_child_folder
      delete_me_mail_folder_child_folder_permanently delete_user_mail_folder_permanently
    `),
    moves: words(`
      move_message move_message_from_folder move_message_from_child_folder
      batch_move_messages move_email_to_folder move_mail_folder
    `),
  },
  fastmail: {
    aliases: words("fastmail fast_mail"),
    moves: words("update_email"),
  },
  zoho_mail: {
    aliases: words("zoho_mail zohomail"),
    send_email: words("messages_send_email messages_reply_to_email"),
    delete_email: words("messages_delete_email folders_delete_folder"),
    moves: words("messages_update_emails messages_update_messages"),
  },
  inbox_zero: {
    aliases: words("inbox_zero inboxzero"),
    moves: words("change_mail"),
  },
  resend: {
    aliases: words("resend"),
    send_email: words(`
      send_broadcast send_event send_inbox_draft send_new_inbox_email
      reply_to_inbox_thread_email forward_inbox_thread_email retry_automation_run
    `),
    delete_email: words("remove_inbox_thread remove_inbox"),
    moves: words("update_inbox_thread add_inbox_thread_labels set_inbox_thread_labels"),
  },
  sendgrid: {
    aliases: words("sendgrid send_grid"),
    send_email: words(`
      send_a_campaign send_a_test_campaign send_a_test_marketing_email
      send_email_with_twilio_send_grid send_email_multiple_recipients
      send_email_single_recipient schedule_a_campaign schedule_single_send
      update_a_scheduled_campaign email_dns_records_to_a_co_worker invite_teammate
      resend_a_sender_verification resend_sender_identity_verification
      resend_teammate_invite resend_verified_sender_request create_verified_sender_request
      delete_cancellation_or_pause_from_scheduled_send
    `),
    paid_request: words("add_ips add_a_twilio_send_grid_ip_address"),
  },
  mailgun: {
    aliases: words("mailgun"),
    send_email: words("post_v3_domain_messages post_v3_domains_domain_messages_storage_key"),
  },
  postmark: {
    aliases: words("postmark postmarkapp"),
    send_email: words(`
      send_single_email send_email_with_template send_batch send_batch_with_template
      resend_confirmation
    `),
  },
  mailchimp: {
    aliases: words("mailchimp mail_chimp"),
    send_email: words(`
      send_campaign send_test_email schedule_campaign resend_campaign resume_rss_campaign
      start_automated_email start_automation_emails add_subscriber_to_workflow_email
      customer_journeys_api_trigger_for_a_contact post_campaigns_id_actions_send
      post_campaigns_id_actions_schedule post_campaigns_id_actions_test
      post_campaigns_id_actions_resume
    `),
  },
  klaviyo: {
    aliases: words("klaviyo"),
    send_email: words(`
      send_campaign create_campaign_send_job create_template_preview_send_job
      schedule_campaign_message update_campaign_message_schedule
      create_conversation_message create_customer_agent_response
    `),
  },
  stripe: {
    aliases: words("stripe"),
    send_email: words("send_invoice post_v1_invoices_send_void_an_invoice"),
    paid_request: words(`
      create_charge_refund apply_customer_balance finalize_invoice
      post_v1_invoices_finalize_void_an_invoice attach_invoice_payment accept_quote
      create_credit_note create_customer_balance_transaction create_customer_subscription
      create_subscription_item create_subscription_schedule update_customer_subscription
      update_subscription_schedule resume_subscription
      post_customers_customer_subs_sub_exposed_id
      post_subscriptions_subscription_exposed_id post_v1_subscriptions_list_subscriptions
      post_subscription_items_item post_v1_subscription_schedules_overview2
      cancel_or_reverse_payout confirm_terminal_reader_payment_intent
      post_terminal_readers_reader_process_payment_intent process_payment_intent
      close_dispute convert_currency atlas_company_formation
    `),
  },
  paypal: {
    aliases: words("paypal pay_pal"),
    send_email: words(`
      send_invoice send_invoice_reminder setup_invoice_auto_reminders
      update_invoice_auto_reminder
    `),
    paid_request: words(`
      authorize_order capture_authorization capture_subscription_payment
      charge_payment_method refund_captured_payment patch_subscription
      activate_subscription activate_recurring_series accept_dispute_claim
      finalize_pay_pal_braintree_dispute
    `),
  },
  square: {
    aliases: words("square squareup square_up"),
    send_email: words("send_invoice"),
    paid_request: words("create_gift_card_activity accept_dispute"),
  },
  shopify: {
    aliases: words("shopify_developer_app shopify"),
    send_email: words(`
      send_invoice send_order_invoice send_customer_invite send_customer_account_invite
    `),
    paid_request: words(`
      refund_return create_order_transaction create_checkout_payment cancel_order
      create_gift_card activate_one_time_charge create_usage_charge
      create_one_time_application_charge create_recurring_application_charge
      customize_recurring_application_charge create_app_subscription
      update_app_subscription_line_item
    `),
  },
};
