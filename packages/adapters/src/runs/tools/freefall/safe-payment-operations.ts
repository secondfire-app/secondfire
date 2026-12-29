import type { SafeOperations } from "./app-operations.js";

const words = (text: string): readonly string[] => text.trim().split(/\s+/);

/**
 * The operations of the payment apps in `KNOWN_APPS` that need no mandatory confirmation: `reads`,
 * and `changes` that send no email, delete none and move no money. Anything doubtful stays out, so
 * it asks: rules that act on later email, account and access settings, and generic API calls.
 */
export const SAFE_PAYMENT_OPERATIONS: Readonly<Record<string, SafeOperations>> = {
  stripe: {
    reads: words(`
      create_fx_quote create_preview_invoice create_tax_calculation download_file_contents
      download_quote_pdf find_apps_secret find_tax_association get_account
      get_account_capabilities get_account_capability get_account_person get_account_token
      get_active_entitlement get_apple_pay_domain get_balance_history get_balance_settings
      get_balance_summary get_balance_transaction get_billing_alert
      get_billing_credit_balance_summary get_billing_credit_balance_transactions_id
      get_billing_credit_grants get_billing_credit_grants_id get_billing_meters
      get_billing_meters_id get_billing_portal_configurations get_charges_charge_dispute
      get_charges_charge_refunds_refund get_checkout_sessions_session_line_items
      get_climate_products_product get_climate_suppliers_supplier
      get_confirmation_tokens_confirmation_token get_country_specs_country get_coupon
      get_credit_notes_credit_note_lines get_credit_notes_id get_credit_notes_preview
      get_credit_notes_preview_lines get_customers_cash_balance_transactions
      get_customers_customer_balance_transactions get_customers_customer_balance_txns_txn
      get_customers_customer_bank_accounts get_customers_customer_bank_accounts_id
      get_customers_customer_cards get_customers_customer_cards_id
      get_customers_customer_cash_balance get_customers_customer_discount
      get_customers_customer_payment_methods get_customers_customer_sources
      get_customers_customer_sources_id get_customers_customer_subs_sub_exposed_id
      get_customers_customer_subs_sub_exposed_id_discount
      get_customers_customer_subscriptions get_customers_customer_tax_ids
      get_customers_customer_tax_ids_id get_entitlements_features_id get_events
      get_events_id get_file_links_link get_files_file
      get_financial_connections_sessions_session get_fx_quote get_invoice_payments_id
      get_invoiceitems_invoiceitem get_invoices_invoice get_invoices_invoice_lines
      get_linked_account get_mandate get_monthly_recurring_revenue
      get_payment_attempt_records_id get_payment_intent_amount_details_line_items
      get_payment_link get_payment_links_payment_link_line_items get_payment_method
      get_payment_method_configuration get_payment_method_domain get_payment_record
      get_payout get_plan get_prices_price get_products_id
      get_products_product_features_id get_promotion_codes get_quotes_quote
      get_quotes_quote_computed_upfront_line_items get_quotes_quote_line_items
      get_radar_value_list get_radar_value_list_items get_refunds_refund
      get_reporting_report_runs_report_run get_reporting_report_type get_setup_attempts
      get_setup_intent get_shipping_rate get_sources_source get_stripe_account_info
      get_subscription get_subscription_item get_subscription_schedules_schedule
      get_tax_calculation get_tax_calculations_calculation_line_items get_tax_code
      get_tax_id get_tax_rate get_tax_registration get_tax_settings get_tax_transaction
      get_tax_transactions_transaction_line_items get_terminal_configuration
      get_terminal_location get_terminal_reader get_test_clock get_token
      get_transfer_reversal get_upcoming_invoice_line_items
      get_v1_customers_search_customers get_v1_disputes_disputes
      get_v1_invoice_payments_overview2 get_v1_payment_method_configs_list_payment_method2
      get_v1_payment_methods_payment_methods2 get_v1_radar_early_fraud_warnings_overview
      get_v1_radar_value_lists_overview_radar_value_lists
      get_v1_reporting_report_types_overview_reporting get_v1_shipping_rates_overview2
      get_v1_subscription_schedules_overview2 get_v1_tax_codes_tax_code2
      get_v1_tax_ids_overview2 get_v1_tax_rates_tax_rate2
      get_v2_core_events_retrieve_an_event list_all_subscription_item_period_summaries
      list_apple_pay_domains list_application_fees list_apps_secrets list_balance_history
      list_balance_transactions list_billing_alerts
      list_billing_credit_balance_transactions list_charge_refunds list_charges
      list_checkout_sessions list_climate_orders list_climate_products
      list_climate_suppliers list_country_specs list_coupons list_credit_notes
      list_customer_subscriptions list_customers list_disputes list_entitlements_features
      list_file_links list_files list_financial_connections_accounts
      list_forwarding_requests list_fx_quotes list_invoice_payments
      list_invoice_rendering_templates list_invoiceitems list_invoices
      list_meter_event_summaries list_payment_attempt_records list_payment_intents
      list_payment_links list_payouts list_plans list_prices list_products
      list_products_product_features list_promotion_codes list_quotes
      list_radar_early_fraud_warnings list_radar_reviews list_refunds
      list_reporting_report_runs list_reviews list_setup_attempts list_setup_intents
      list_sigma_scheduled_query_runs list_subscription_items list_subscriptions
      list_tax_codes list_tax_rates list_tax_registrations list_terminal_configurations
      list_terminal_locations list_terminal_readers list_test_clocks list_topups
      list_transfers list_v2_core_event_destinations list_v2_core_events retrieve_balance
      retrieve_charge retrieve_checkout_session retrieve_checkout_session_line_items
      retrieve_customer retrieve_invoice retrieve_invoice_item retrieve_payment_intent
      retrieve_payout retrieve_price retrieve_product retrieve_promotion_code
      retrieve_refund retrieve_upcoming_invoice search_charges search_customers
      search_invoices search_payment_intents search_prices search_products
      search_stripe_documentation search_subscriptions stripe_analytics stripe_api_details
      stripe_api_read stripe_api_search stripe_directory_search
      stripe_implementation_planner validate_payment_method_domain who_am_i
    `),
    changes: words(`
      activate_billing_alert add_invoice_lines archive_billing_alert
      attach_customer_source attach_payment_method attach_product_feature cancel_quote
      cancel_setup_intent cancel_terminal_reader_action confirm_setup_intent
      create_apple_pay_domain create_billing_alert create_billing_meter
      create_billing_portal_configuration create_billing_portal_session
      create_checkout_session create_coupon create_customer create_customer_bank_account
      create_customer_card create_customer_session create_customer_source
      create_customer_tax_id create_entitlement_feature create_file create_file_link
      create_invoice_item create_payment_link create_payment_method
      create_payment_method_configuration create_payment_method_domain create_plan
      create_price create_product create_promotion_code create_quote create_report_run
      create_setup_intent create_shipping_rate create_tax_id create_tax_rate
      create_tax_registration create_terminal_configuration create_terminal_location
      create_terminal_onboarding_link create_terminal_reader create_test_clock
      deactivate_billing_alert deactivate_billing_meter delete_apple_pay_domain
      delete_apps_secret delete_coupon delete_customer delete_customer_bank_account
      delete_customer_discount delete_customer_subscription_discount
      delete_customer_tax_id delete_ephemeral_key delete_invoice delete_invoice_item
      delete_invoiceitem delete_or_void_invoice delete_plan delete_product
      delete_product_feature delete_subscription_discount delete_tax_id
      delete_terminal_configuration delete_terminal_location delete_terminal_reader
      delete_test_clock delete_v1_invoices_void_an_invoice detach_payment_method
      expire_checkout_session finalize_quote mark_invoice_uncollectible
      post_charges_charge post_customers_sources_verify_the_bank_account
      post_file_links_link post_invoices_invoice_void post_payment_records_report_payment
      post_setup_intents_intent post_terminal_configurations_configuration
      post_terminal_readers_reader_set_reader_display
      post_v1_billing_portal_configs_overview_billing
      post_v1_checkout_sessions_retrieve_a_checkout post_v1_credit_notes_credit_note2
      post_v1_customers_search_customers post_v1_invoices_lines_overview
      post_v1_invoices_remove_lines_overview
      post_v1_payment_method_configs_list_payment_method2
      post_v1_payment_method_domains_payment_method post_v1_payment_records_report_attempt
      post_v1_payment_records_report_guaranteed post_v1_payment_records_report_info
      post_v1_payment_records_report_refund_overview post_v1_payouts_retrieve_a_payout
      post_v1_plans_overview post_v1_promotion_codes_promotion_code
      post_v1_shipping_rates_overview2 post_v1_tax_rates_tax_rate2
      reactivate_billing_meter send_stripe_feedback set_reader_display
      set_terminal_reader_display update_billing_meter update_billing_portal_configuration
      update_charge update_charge_dispute update_charge_refund update_checkout_session
      update_coupon update_customer update_customer_bank_account
      update_customer_bank_account_source update_customer_card update_customer_source
      update_dispute update_entitlement_feature update_invoice_item update_invoice_lines
      update_invoiceitem update_payment_link update_payment_method update_payout
      update_price update_product update_promotion_code update_quote update_refund
      update_source update_tax_registration update_tax_settings update_terminal_location
      update_terminal_reader verify_microdeposits void_invoice write_off_invoice
    `),
  },
  paypal: {
    reads: words(`
      create_webhook_lookup fetch_node find_eligible_methods generate_invoice_number
      generate_invoice_qr_code generate_next_invoice_number generate_qr_code
      get_billing_subscriptions get_dispute get_invoice get_invoicing_invoices_qr_code
      get_invoicing_template get_merchant_insights get_order get_payment
      get_payments_refund get_plan get_product get_recurring_series get_refund
      get_shipment_tracking get_subscription get_user_info get_userinfo get_web_profile
      get_webhook get_webhook_lookup list_balances list_disputes list_invoices
      list_legacy_billing_plans list_payment_event_types_options list_payments list_plans
      list_products list_subscription_plans list_templates list_transactions
      list_web_profiles list_webhook_event_type_subscriptions list_webhook_event_types
      list_webhook_lookups list_webhooks ping_braintree query_braintree_report
      retrieve_payment_resource search_invoices search_invoicing search_transactions
      show_product_details show_subscription_details show_subscription_plan_details
      verify_payment_method verify_webhook_signature
    `),
    changes: words(`
      activate_plan add_batch_trackers cancel_invoice_auto_reminder cancel_reminders
      create_invoice create_payments_billing_plans create_plan create_product
      create_shipment_tracking create_subscription_plan create_template create_web_profile
      create_webhook deactivate_plan delete_external_payment delete_invoice
      delete_invoice_payment_record delete_invoice_refund_record delete_recurring_series
      delete_template delete_web_profile delete_webhook patch_plan patch_web_profile
      record_payment_for_invoice record_refund_for_invoice update_invoice update_invoicing
      update_pay_pal_product update_pay_pal_webhook update_plan update_shipment_tracking
      update_templates update_web_profile
    `),
  },
  square: {
    reads: words(`
      calculate_order get_booking get_business_booking_profile get_current_merchant
      get_customer_custom_attribute get_customers_custom_attribute_definitions
      get_customers_graphql get_dispute_evidence get_gift_card_from_gan get_invoice
      get_loyalty_account get_merchant get_online_checkout_location_settings get_refund
      get_service_info get_subscription get_team_member get_type_info list_cards
      list_channels list_customer_custom_attribute_definitions
      list_customer_custom_attribute_definitions_graph_ql list_customer_custom_attributes
      list_customer_groups list_customer_segments list_customers list_dispute_evidence
      list_event_types_options list_invoices list_location_custom_attribute_definitions
      list_location_options list_locations list_locations_custom_attributes
      list_merchant_custom_attribute_definitions list_merchants
      list_merchants_custom_attributes list_payments list_subscriptions
      list_webhook_event_types list_webhook_subscriptions retrieve_bulk_customers
      retrieve_channel retrieve_channels_bulk retrieve_customer retrieve_customer_group
      retrieve_customer_segment retrieve_dispute retrieve_inventory_changes
      retrieve_inventory_counts_batch retrieve_location retrieve_location_custom_attribute
      retrieve_location_custom_attribute_definition retrieve_merchant_custom_attribute
      retrieve_merchant_custom_attribute_definition retrieve_merchants retrieve_order
      retrieve_payment_link retrieve_token_status retrieve_webhook_subscription
      search_booking_availability search_catalog_objects search_customers search_orders
    `),
    changes: words(`
      add_group_to_customer create_batch_inventory_changes create_bulk_customers
      create_customer create_customer_custom_attribute_definition create_customer_group
      create_dispute_evidence_file create_dispute_evidence_text create_invoice
      create_invoice_attachment create_location
      create_location_custom_attribute_definition create_order delete_catalog_object
      delete_catalog_objects_batch delete_customer delete_customer_custom_attribute
      delete_customer_custom_attribute_definition delete_customer_group
      delete_customers_bulk delete_dispute_evidence delete_invoice
      delete_invoice_attachment delete_location_custom_attribute
      delete_location_custom_attribute_definition delete_locations_custom_attributes_batch
      delete_merchant_custom_attribute delete_merchant_custom_attribute_definition
      delete_merchants_custom_attributes_batch delete_webhook_subscription
      remove_group_from_customer test_webhook_subscription update_customer
      update_customer_custom_attribute_definition update_customer_group
      update_customers_bulk update_location update_location_custom_attribute_definition
      update_merchant_custom_attribute_definition update_online_checkout_location_settings
      update_order update_webhook_subscription upsert_catalog_object
      upsert_catalog_objects_batch upsert_customer_custom_attribute
      upsert_customer_custom_attributes_batch upsert_location_custom_attribute
      upsert_locations_custom_attributes_batch upsert_merchant_custom_attribute
      upsert_merchants_custom_attributes_batch
    `),
  },
  shopify: {
    reads: words(`
      bulk_query_operation calculate_refund count_articles count_blogs
      count_custom_collections count_draft_orders count_events count_fulfillments
      count_location count_metafields count_order count_pages count_price_rules
      count_product_images count_product_listings count_product_variants count_products
      count_script_tags count_webhooks get_abandonment
      get_abandonment_by_abandoned_checkout_id get_access_scopes get_app get_app_by_handle
      get_app_installation get_application_charge_by_id get_application_charges
      get_application_credit get_article get_assigned_fulfillment_orders
      get_batch_discount_codes get_blog get_blog_article_tags get_bulk_operation
      get_carrier_service get_catalogs_count get_checkout_payment get_checkout_profile
      get_checkouts_count get_collect_by_id get_collection_by_id
      get_collection_by_identifier get_collection_listing get_collects get_collects_count
      get_comment get_comments_count get_consent_policy get_countries get_countries_count
      get_countries_param_country_id_provinces_count
      get_countries_param_country_id_provinces_param_provi get_country
      get_country_provinces get_currencies get_current_user get_custom_collection_by_id
      get_custom_collections get_custom_collections_count get_customer
      get_customer_address get_customer_addresses get_customer_orders get_customers_count
      get_customers_search get_discount_code get_discount_code_batch_job
      get_discount_codes_count get_discount_codes_lookup get_dispute_evidence
      get_draft_order get_event get_fulfillment get_fulfillment_event
      get_fulfillment_order get_fulfillment_order_locations_for_move
      get_fulfillment_order_move_locations get_fulfillment_orders_for_order
      get_fulfillment_service get_gift_card_by_id get_gift_cards get_gift_cards_count
      get_inventory_item get_inventory_levels get_inventory_levels_for_location
      get_location get_locations_count get_marketing_event get_marketing_events_count
      get_metafield get_metafield_by_id get_metafields_count get_metaobjects
      get_mobile_platform_application get_order get_order_list get_order_refund_by_id
      get_order_refunds get_order_risk get_order_transactions_count
      get_orders_with_filters get_ordersby_id get_page_by_id get_pages get_payment_dispute
      get_payments_balance get_payments_payout get_policies get_price_rule
      get_price_rule_batch_info get_price_rule_discount_codes get_product
      get_product_image get_product_listing get_product_metafield get_product_variant
      get_products_in_collection get_products_paginated get_recurring_application_charge
      get_redirect get_redirect_by_id get_redirects_count get_refund get_scripttag
      get_segments_count get_shipping_zones get_shop_billing_address
      get_shop_configuration get_shop_details get_shop_info get_shop_metafield
      get_smart_collection get_smart_collection_by_id get_smart_collections_count
      get_storefront_access_tokens get_tender_transactions get_theme
      get_themes_param_theme_id_assets get_transaction get_usage_charge get_user
      get_webhook get_webhook_subscriptions_count graph_ql_query graph_ql_read_query
      graph_ql_schema list_abandoned_checkouts list_application_credits
      list_article_authors list_article_tags list_assigned_fulfillment_orders
      list_available_locales list_blog_articles list_blogs list_bulk_operations
      list_channels list_checkout_profiles list_collection_listing_product_ids
      list_collection_listings list_collection_products list_collects list_comments
      list_countries list_currencies list_custom_collections list_customer_orders
      list_customers list_deprecated_api_calls list_discount_codes list_draft_orders
      list_inventory_levels list_location_inventory_levels list_locations
      list_marketing_events list_mobile_platform_applications list_order
      list_order_refunds list_pages list_payment_disputes list_payment_terms_templates
      list_payments_balance_transactions list_payments_payouts list_price_rules
      list_product_images list_product_listing_product_ids list_product_listings
      list_product_resource_feedback list_product_variants list_resource_feedbacks
      list_script_tags list_theme_assets list_transactions list_usage_charges list_users
      query_app_by_key query_business_entities query_business_entity query_catalogs
      query_channel query_consent_policy_regions query_current_app_installation
      query_current_bulk_operation query_customer_account_pages query_deletion_events
      query_disputes query_domain query_events query_events_count query_job
      query_metafield_definition query_metafield_definition_types query_node
      query_online_store query_product_duplicate_job query_public_api_versions
      query_publication query_server_pixel query_shop query_shop_billing_preferences
      query_shop_pay_payment_request_receipts query_shopify_functions
      query_standard_metafield_definition_templates query_taxonomy
      query_webhook_subscription receive_a_count_of_all_product_images
      receive_a_single_fulfillment receive_a_single_webhook retrieve_a_specific_metafield
      retrieve_list_metafields_resource_s_endpoint retrieve_specific_fulfillment_order
      retrieves_a_list_of_abandoned_checkouts retrieves_a_list_of_all_article_tags
      retrieves_a_list_of_price_rules retrieves_a_list_of_products
      retrieves_a_list_of_webhooks retrieves_a_single_location_by_its_id
      retrieves_a_single_order_risk_by_its_id retrieves_a_single_price_rule
      retrieves_a_single_product retrieves_a_specific_fulfillment_event
      retrieves_an_order_count retrieves_list_all_article_tags_specific_blog
      retrieves_list_discount_codes_discount_code
      retrieves_list_storefront_access_tokens_that_have retrieves_the_shop_s_configuration
      run_analytics_query run_bulk_operation_query search_custom_collection_by_name
      search_customers search_fulfillment_orders search_orders search_product_variant
      search_products searches_for_gift_cards validate_access
    `),
    changes: words(`
      accept_fulfillment_cancellation_request accept_fulfillment_request
      add_product_to_collection add_product_to_custom_collection add_tags
      adjust_inventory_level apply_fulfillment_hold approve_comment bulk_create_products
      bulk_delete_customer_addresses bulk_delete_metafields bulk_delete_metaobjects
      bulk_update_product_status cancel_bulk_operation cancel_fulfillment
      cancel_fulfillment_order close_fulfillment_order close_order connect_inventory_level
      create_a_metafield create_a_new_product_image create_article create_article_comment
      create_blog create_carrier_service create_country create_custom_collection
      create_customer create_customer_account_activation_url create_customer_address
      create_discount create_discount_code create_discount_code_batch create_draft_order
      create_event_bridge_webhook_subscription create_fulfillment_event
      create_fulfillment_service create_marketing_engagements create_marketing_event
      create_metaobject create_order_risk create_page create_price_rule create_product
      create_product_image create_product_metafield create_product_resource_feedback
      create_product_variant create_product_with_variants
      create_pub_sub_webhook_subscription create_redirect create_resource_feedback
      create_script_tag create_smart_collection create_theme create_webhook
      create_webhook_subscription creates_a_new_product
      creates_or_updates_an_asset_for_a_theme delete_article delete_blog
      delete_carrier_service delete_collect delete_comment delete_country
      delete_custom_collection delete_customer delete_customer_address
      delete_discount_code delete_dispute_evidence_file delete_draft_order
      delete_fulfillment_event delete_fulfillment_service delete_inventory_level
      delete_marketing_event delete_metafield delete_metaobject
      delete_metaobject_definition delete_mobile_platform_application delete_order_risk
      delete_page delete_price_rule delete_product delete_product_image
      delete_product_metafield delete_product_variant delete_redirect delete_saved_search
      delete_script_tag delete_smart_collection delete_storefront_access_token
      delete_theme delete_theme_asset delete_web_presence delete_webhook
      delete_webhook_subscription enable_standard_metaobject_definition
      hold_fulfillment_order mark_comment_as_not_spam mark_comment_as_spam
      modify_an_existing_product_variant modify_existing_webhook move_fulfillment_order
      open_fulfillment_order pin_metafield_definition publish_collection_listing
      publish_product_listing reject_fulfillment_cancellation_request
      reject_fulfillment_request release_fulfillment_hold release_fulfillment_order_hold
      reopen_closed_order reschedule_fulfillment_order restore_comment
      set_default_customer_address set_fulfillment_orders_deadline set_inventory_level
      set_metafields submit_fulfillment_cancellation_request submit_fulfillment_request
      unpublish_collection_listing unpublish_product_listing update_article update_blog
      update_carrier_service update_comment update_countries_param_country_id
      update_countries_param_country_id_provinces_param_pr update_country
      update_custom_collection update_customer update_customer_address
      update_customers_param_customer_id_addresses_set update_discount_code
      update_dispute_evidence update_draft_order update_event_bridge_webhook_subscription
      update_fulfillment_service update_inventory_item update_inventory_level
      update_marketing_event update_metafield update_metafield_by_id
      update_metafield_definition update_metafield_generic update_metafield_resource
      update_metaobject update_mobile_platform_application update_order update_order_risk
      update_page update_price_rule update_product update_product_image
      update_product_metafield update_product_variant update_product_variants_bulk
      update_products_param_product_id update_province update_pub_sub_webhook_subscription
      update_redirect update_redirect_alt update_script_tag update_shop_metafield
      update_smart_collection update_smart_collection_alt update_smart_collection_order
      update_theme update_webhook_subscription updates_an_existing_discount_code
      upload_dispute_evidence_file
    `),
  },
};
