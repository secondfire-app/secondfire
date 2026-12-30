import { operationName } from "@secondfire/core";

interface AppReads {
  /** What the app lets a reading verb read, as its public API names it. */
  objects: string;
  /** Reads with a name of their own. */
  names?: string;
  /** Words that some connectors put before every operation, such as the API's own section. */
  sections?: string;
}

/**
 * The reads of the known apps. A name is one of them only when it is a reading verb and one of
 * these objects and no other word, or one of `names`. The objects are those
 * the apps' public API references read with a GET or a search, which change nothing. A tool that
 * runs a document, a query or a request the bot wrote is not here, unless its provider promises to
 * refuse writes; the comment beside it says where.
 */
const APP_READS: Readonly<Record<string, AppReads>> = {
  // https://developers.google.com/workspace/gmail/api/reference/rest
  gmail: {
    sections: "user_setting user setting",
    objects: `
      message, email, thread, thread message, message by message id, message by thread id, draft,
      label, label detail, attachment, attachment content, message attachment, history, filter,
      profile, current user, contact, people, send as, send as alias, send as aliases, delegate,
      forwarding address, auto forwarding, vacation setting, language setting, imap, pop
    `,
    names: `
      download attachment, who am i, draft get, draft list, label list, history list,
      message attachment get, setting send as get, setting send as list
    `,
  },
  // https://learn.microsoft.com/en-us/graph/api/resources/mail-api-overview
  outlook: {
    objects: `
      message, email, important mail, mail folder, folder, shared folder, shared folder email,
      mail folder message, child mail folder, child folder message, sent item message,
      draft mail folder, attachment, outlook attachment, message attachment, label,
      master category, mailbox setting, email rule, calendar, calendar view, calendar event,
      event, event attachment, event instance, contact, contact folder, profile, current user,
      todo task, to do list, reminder, meeting time, schedule, supported time zone
    `,
    names: "download attachment, query email, who am i",
  },
  // https://www.fastmail.com/dev/
  fastmail: {
    objects: `
      email, thread, message, mailbox, folder, identity, contact, org contact, calendar, event, note
    `,
  },
  // https://www.zoho.com/mail/help/api/
  zoho_mail: {
    sections: "account folder label message task organization",
    objects: `
      email, message, message content, message header, message metadata, attachment info, folder,
      label, account, account option, organization account, organization domain, signature,
      personal task, bookmark
    `,
    names: "download attachment",
  },
  // https://github.com/elie222/inbox-zero (apps/web/utils/mcp/mail-client-ui.ts)
  inbox_zero: { objects: "mail, thread", names: "browse mail" },
  // https://resend.com/docs/api-reference
  resend: {
    objects: `
      email, sent email, received email, email attachment, sent email attachment,
      received email attachment, email metric, broadcast, broadcast recipient,
      broadcast clicked link, contact, contact property, contact segment, contact topic, contact import,
      audience, segment, topic, template, domain, suppression, webhook, webhook event, event, log,
      api key, usage, automation, automation run, inbox, inbox thread, inbox thread email,
      inbox draft, inbox label
    `,
  },
  // https://www.twilio.com/docs/sendgrid/api-reference
  sendgrid: {
    objects: `
      block, bounce, global suppression, suppression, suppression group,
      email suppression group, spam report, invalid email, specific block, specific invalid email,
      specific spam report, contact, contact by id, contact by email, contact by identifier,
      contact list, list, segment, custom field, field definition, single send, single send by id,
      single send stat, scheduled send, campaign, single campaign, category, design,
      transactional template, single transactional template, paged transactional template, sender,
      sender identity, verified sender, authenticated domain, alert, teammate, api key, credit balance,
      your credit balance, email statistic, global email statistic, reverse dns record
    `,
  },
  // https://documentation.mailgun.com/docs/mailgun/api-reference
  mailgun: {
    objects: `
      domain, domain option, v4 domain, v4 domain name, v3 domain bounce, v3 domain bounce address,
      v3 domain complaint, v3 domain template, v3 domain unsubscribe, v3 domain name tracking,
      list option, mailinglist member, metric summary
    `,
  },
  // https://postmarkapp.com/developer
  postmark: {
    objects: `
      bounce, bounce count, bounce dump, delivery stat, outbound message, outbound message detail,
      outbound message dump, outbound message open, outbound message click, outbound overview,
      inbound message, inbound message detail, inbound rule, message detail, message open,
      message click, message stream, template, server, server info, domain, sender signature,
      suppression, sent count, email open count, click count, spam complaint, tracked email count,
      webhook
    `,
  },
  // https://mailchimp.com/developer/marketing/api/
  mailchimp: {
    objects: `
      audience, audience contact, list, list info, list activity, list member activity,
      list member tag, member, member info, member note, member tag, member event,
      segment, segment info, merge field, campaign, campaign info, campaign content,
      campaign feedback, campaign folder, campaign report, campaign recipient,
      campaign open detail, campaign click detail, campaign send checklist, abuse report, automation,
      automation info, template, template info, landing page, survey, store, customer, customer info,
      order, order info, cart, product, product info, promo code, promo rule, webhook, interest category,
      sending domain, file, folder, conversation
    `,
  },
  // https://developers.klaviyo.com/en/reference/api_overview
  klaviyo: {
    objects: `
      account, account detail, campaign, campaign message, campaign tag, campaign report,
      campaign recipient estimation, catalog item, catalog variant, catalog category, coupon,
      coupon code, event, event metric, event profile, flow, flow action, flow message, flow tag,
      flow report, form, form version, image, list, list tag, list profile, profile for list, metric,
      profile, profile list, profile segment, profile for segment, segment, segment tag, review, tag,
      tag group, template, email template, email template detail, universal content, webhook,
      webhook topic
    `,
  },
  // https://docs.stripe.com/api
  stripe: {
    objects: `
      account, account info, balance, balance transaction, balance history, charge, charge refund,
      checkout session, checkout session line item, coupon, credit note, customer,
      customer subscription, customer payment method, dispute, event, invoice, invoice item,
      invoiceitem, invoice payment, upcoming invoice, payment intent, payment link, payment method,
      payout, plan, price, product, promotion code, quote, refund, setup intent, shipping rate,
      subscription, subscription item, subscription schedule, tax code, tax id, tax rate, topup,
      transfer, transfer reversal, application fee, stripe account info, documentation,
      stripe documentation
    `,
    // "Read data with any Stripe API GET method": https://docs.stripe.com/mcp
    names: "api read, api search, api detail",
  },
  // https://developer.paypal.com/api/rest/
  paypal: {
    objects: `
      invoice, invoicing, invoicing template, template, order, payment, payment refund, refund, plan,
      product, product detail, subscription, subscription detail, subscription plan,
      subscription plan detail, billing subscription, recurring series, dispute, transaction, balance,
      shipment tracking, webhook, webhook event type, web profile, user info, userinfo,
      merchant insight
    `,
  },
  // https://developer.squareup.com/reference/square
  square: {
    objects: `
      customer, customer group, customer segment, location, location option, payment, refund, order,
      invoice, subscription, card, merchant, current merchant, dispute, dispute evidence, booking,
      booking availability, catalog object, team member, payment link, loyalty account,
      webhook subscription, webhook event type
    `,
    // They describe the API and call nothing: https://developer.squareup.com/docs/mcp
    names: "get service info, get type info",
  },
  // https://shopify.dev/docs/api/admin-graphql
  shopify: {
    objects: `
      order, order by id, orders with filter, order refund, order refund by id, order risk,
      order transaction, order list, customer order, draft order, abandoned checkout, abandonment,
      customer, customer address, product, products paginated, product image, product variant,
      product metafield, products in collection, product listing, collection, collection by id,
      custom collection, custom collection by id, custom collection by name, smart collection,
      smart collection by id, collection product, collect, inventory item, inventory level,
      location, location inventory level, fulfillment, fulfillment order, assigned fulfillment order,
      fulfillment event, fulfillment service, refund, transaction, tender transaction, gift card,
      gift card by id, discount code, price rule, article, blog, blog article, page, page by id,
      comment, metafield, metafield by id, metaobject, event, theme, redirect, script tag, webhook,
      policy, shop detail, shop info, shop configuration, shipping zone, currency, country, user,
      current user, payment dispute, payment payout, payment balance, channel
    `,
    // Refuses mutations: https://docs.composio.dev/toolkits/shopify
    names: "graph ql read query",
  },
};

const words = (text: string) => new Set(text.split(" "));
const VERBS = words("get list search find fetch retrieve retrieves read view show count");

const phrases = (text: string | undefined, app: string) =>
  new Set((text?.split(",") ?? []).map((phrase) => operationName(phrase, app)).filter(Boolean));

const COMPILED = new Map(
  Object.entries(APP_READS).map(([app, { objects, names, sections }]) => [
    app,
    {
      objects: phrases(objects, app),
      names: phrases(names, app),
      sections: (sections?.split(" ") ?? []).map((section) => section.replaceAll("_", " ")),
    },
  ]),
);

/** Whether `name`, an exact name from `appOperations`, only reads from the app. */
export function isAppRead(app: string, name: string): boolean {
  const reads = COMPILED.get(app);
  if (!reads) return false;
  const section = reads.sections.find((prefix) => name.startsWith(`${prefix} `));
  return [name, ...(section ? [name.slice(section.length + 1)] : [])].some((said) => {
    if (reads.names.has(said)) return true;
    const spoken = said.split(" ");
    if (!VERBS.has(spoken[0]!)) return false;
    // A path says `users.messages.list`, so the section can also follow the verb.
    const object = spoken
      .slice(1)
      .join(" ")
      .replace(/^list of /, "");
    const inside = reads.sections.find((prefix) => object.startsWith(`${prefix} `));
    return [
      object,
      object.replace(/ count$/, ""),
      ...(inside ? [object.slice(inside.length + 1)] : []),
    ].some((read) => reads.objects.has(read));
  });
}
