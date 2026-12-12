import { handlePrepaidProposalPayment } from "./prepaidProposalCheckout";
import { paymentArrangement } from "./paymentArrangement";
import { onRequest } from "firebase-functions/v2/https";

import {
  FieldValue,
  getFirestore,
} from "firebase-admin/firestore";

import Stripe from "stripe";

import {
  getStripe,
  STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET,
} from "./stripeClient";

import { BILLING_COLLECTIONS } from "./billingCollections";

import {
  syncStripeSubscription,
} from "./subscriptions";
import { handleManagementPassCheckoutCompleted } from "./managementPassWebhook";
import { resolveLockedRecurringPricing } from "../proposals/lockedRecurringPricing";
import { ensureProposalMonthlySponsorCoupon, recoverOrCreateProposalSubscription } from "./proposalMonthlySponsor";
import { handleProposalAutopaySetupCompleted } from "./proposalAutopaySetup";
import { resolveHistoricalCashCheckoutTerms } from "./historicalCashCheckoutTerms";
import {
  handleSeasonalProposalPaymentFailed,
  handleSeasonalProposalPaymentSucceeded,
} from "./seasonalProposalWebhook";

function cleanString(value: unknown): string {
  return String(value ?? "").trim();
}

function getFamilyIdFromObject(
  object: Stripe.Event.Data.Object
): string {
  const possibleObject =
    object as unknown as {
      metadata?: Record<string, string>;
      client_reference_id?: string | null;
    };

  return cleanString(
    possibleObject.metadata?.familyId ||
    possibleObject.client_reference_id
  );
}

function getObjectId(
  object: Stripe.Event.Data.Object
): string | null {
  const possibleObject =
    object as unknown as {
      id?: string;
    };

  return cleanString(possibleObject.id) || null;
}

async function recordBillingEvent(
  event: Stripe.Event,
  familyId: string | null
): Promise<void> {
  const db = getFirestore();

  await db
    .collection(BILLING_COLLECTIONS.billingEvents)
    .doc(event.id)
    .set(
      {
        stripeEventId: event.id,
        type: event.type,
        familyId,
        stripeObjectId:
          getObjectId(event.data.object),

        livemode: event.livemode,
        apiVersion: event.api_version || null,

        processed: true,
        processedAt:
          FieldValue.serverTimestamp(),

        createdAt:
          FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

async function eventAlreadyProcessed(
  eventId: string
): Promise<boolean> {
  const db = getFirestore();

  const eventSnap =
    await db
      .collection(BILLING_COLLECTIONS.billingEvents)
      .doc(eventId)
      .get();

  return (
    eventSnap.exists &&
    eventSnap.data()?.processed === true
  );
}

export async function handleProposalCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<string | null> {
  const proposalId =
    cleanString(session.metadata?.proposalId);

  if (!proposalId) {
    return null;
  }

  if (
    cleanString(session.metadata?.source) !==
    "admissions_proposal"
  ) {
    console.warn(
      "[stripeWebhook] Proposal checkout has unexpected source:",
      {
        proposalId,
        sessionId: session.id,
      }
    );

    return null;
  }

  if (session.payment_status !== "paid") {
    console.warn(
      "[stripeWebhook] Proposal checkout completed without confirmed payment:",
      {
        proposalId,
        sessionId: session.id,
        paymentStatus:
          session.payment_status,
      }
    );

    return proposalId;
  }

  const stripeCustomerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id || null;

  if (!stripeCustomerId) {
    throw new Error(
      `Proposal ${proposalId} Checkout is missing a Stripe Customer.`
    );
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id || null;

  if (!paymentIntentId) {
    throw new Error(
      `Proposal ${proposalId} Checkout is missing a PaymentIntent.`
    );
  }

  const db = getFirestore();

  const proposalRef =
    db
      .collection("proposals")
      .doc(proposalId);

  const proposalSnap =
    await proposalRef.get();

  if (!proposalSnap.exists) {
    throw new Error(
      `Proposal ${proposalId} was not found.`
    );
  }

  const proposal =
    proposalSnap.data() || {};

  if (paymentArrangement(proposal.lockedSnapshot?.pricing || {}) !== "monthly_autopay") {
    throw new Error("Prepaid memberships cannot enter the monthly subscription handler.");
  }

  const currentStatus =
    cleanString(proposal.status);

  const savedSubscriptionId = cleanString(proposal.stripeSubscriptionId);
  if (currentStatus !== "CHECKOUT_CREATED" &&
      !(currentStatus === "PAID" && savedSubscriptionId)) {
    throw new Error(
      `Proposal ${proposalId} must be CHECKOUT_CREATED or already PAID with a subscription.`
    );
  }

  const pendingCheckoutSessionId =
    cleanString(
      proposal.pendingCheckoutSessionId
    );

  if (currentStatus === "CHECKOUT_CREATED" &&
      (!pendingCheckoutSessionId || pendingCheckoutSessionId !== session.id)) {
    throw new Error(
      `Stripe Checkout Session ${session.id} does not match proposal ${proposalId}.`
    );
  }

  const snapshot =
    proposal.lockedSnapshot &&
    typeof proposal.lockedSnapshot ===
      "object"
      ? proposal.lockedSnapshot as
          Record<string, unknown>
      : null;

  if (!snapshot) {
    throw new Error(
      `Proposal ${proposalId} is missing its locked snapshot.`
    );
  }

  const pricing =
    snapshot.pricing &&
    typeof snapshot.pricing === "object"
      ? snapshot.pricing as
          Record<string, unknown>
      : {};

  if (Array.isArray(proposal.priorPayments) && proposal.priorPayments.length > 0) {
    // Payment already happened: never start the subscription if it differs
    // from the family's approved historical-cash amount and schedule.
    const expected = resolveHistoricalCashCheckoutTerms(proposal);
    if (!expected ||
        JSON.stringify(snapshot.historicalCashCheckoutTerms) !== JSON.stringify(expected) ||
        JSON.stringify(proposal.clientAcceptance?.signedSnapshot) !== JSON.stringify(snapshot) ||
        Math.round(Number(pricing.dueNow) * 100) !== expected.dueNowCents ||
        Math.round(Number(pricing.enrollmentDueNow) * 100) !== expected.enrollmentRemainingCents ||
        Number(pricing.proratedFirstMonth) !== 0 ||
        Number(pricing.additionalMembershipMonthsDue || 0) !== 0 ||
        session.amount_total !== expected.dueNowCents ||
        cleanString(session.metadata?.historicalCashCheckoutVersion) !== "1" ||
        cleanString(session.metadata?.historicalCashLedgerFingerprint) !== expected.ledgerFingerprint ||
        cleanString(session.metadata?.historicalCashDueNowCents) !== String(expected.dueNowCents) ||
        cleanString(session.metadata?.firstRecurringChargeDate) !== expected.firstRecurringChargeDate) {
      throw new Error(
        `Proposal ${proposalId} historical cash payment or subscription schedule does not match signed terms.`
      );
    }
  }

  const firstRecurringChargeDate =
    cleanString(
      pricing.firstRecurringChargeDate
    );

  const recurringBillingDay =
    Number(
      pricing.recurringBillingDay
    );

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(
      firstRecurringChargeDate
    )
  ) {
    throw new Error(
      `Proposal ${proposalId} has an invalid first recurring charge date.`
    );
  }

  const [
    recurringYear,
    recurringMonth,
    recurringDay,
  ] =
    firstRecurringChargeDate
      .split("-")
      .map(Number);

  const firstRecurringChargeMs =
    Date.UTC(
      recurringYear,
      recurringMonth - 1,
      recurringDay,
      12,
      0,
      0
    );

  const validatedRecurringDate =
    new Date(
      firstRecurringChargeMs
    );

  if (
    validatedRecurringDate
      .getUTCFullYear() !==
        recurringYear ||
    validatedRecurringDate
      .getUTCMonth() !==
        recurringMonth - 1 ||
    validatedRecurringDate
      .getUTCDate() !==
        recurringDay ||
    recurringBillingDay !== 5 ||
    recurringDay !== 5
  ) {
    throw new Error(
      `Proposal ${proposalId} has an invalid recurring billing schedule.`
    );
  }

  const firstRecurringChargeUnix =
    Math.floor(
      firstRecurringChargeMs / 1000
    );

  const rawCatalogItems =
    Array.isArray(
      pricing.stripeCatalogItems
    )
      ? pricing.stripeCatalogItems
      : [];

  if (rawCatalogItems.length === 0) {
    throw new Error(
      `Proposal ${proposalId} has no recurring Stripe catalog items.`
    );
  }

  const stripe =
    getStripe();

  const paymentIntent =
    await stripe.paymentIntents.retrieve(
      paymentIntentId
    );

  const paymentMethodId =
    typeof paymentIntent.payment_method ===
      "string"
      ? paymentIntent.payment_method
      : paymentIntent.payment_method?.id ||
        null;

  if (!paymentMethodId) {
    throw new Error(
      `Proposal ${proposalId} payment did not return a reusable payment method.`
    );
  }

  const subscriptionItems:
    Stripe.SubscriptionCreateParams.Item[] =
    [];
  let catalogMonthlyTotal = 0;

  for (
    let index = 0;
    index < rawCatalogItems.length;
    index += 1
  ) {
    const rawItem =
      rawCatalogItems[index];

    if (
      !rawItem ||
      typeof rawItem !== "object"
    ) {
      throw new Error(
        `Proposal ${proposalId} Stripe catalog item ${index + 1} is invalid.`
      );
    }

    const item =
      rawItem as Record<
        string,
        unknown
      >;

    const lookupKey =
      cleanString(
        item.lookupKey
      );

    if (
      ![
        "sandman_academy-2026-v3_",
        "sandman_academy-2026-v4_",
      ].some((prefix) =>
        lookupKey.startsWith(prefix)
      )
    ) {
      throw new Error(
        `Proposal ${proposalId} contains an invalid Stripe lookup key.`
      );
    }

    const expectedAmount =
      Math.round(
        Number(item.amount) * 100
      );

    if (!Number.isSafeInteger(expectedAmount) || expectedAmount < 50) {
      throw new Error(`Proposal ${proposalId} has an invalid recurring catalog amount.`);
    }

    const rawQuantity =
      Number(
        item.quantity ?? 1
      );

    const quantity =
      Number.isInteger(
        rawQuantity
      ) &&
      rawQuantity > 0
        ? rawQuantity
        : 1;

    catalogMonthlyTotal += expectedAmount * quantity;

    const prices =
      await stripe.prices.list({
        lookup_keys: [
          lookupKey,
        ],

        active: true,

        limit: 10,
      });

    if (
      prices.data.length !== 1
    ) {
      throw new Error(
        `Unable to resolve exactly one active Stripe Price for ${lookupKey}.`
      );
    }

    const price =
      prices.data[0];

    if (
      price.type !== "recurring" ||
      !price.recurring ||
      price.recurring.interval !==
        "month" ||
      price.recurring.interval_count !==
        1 ||
      price.unit_amount === null ||
      price.unit_amount !==
        expectedAmount
    ) {
      throw new Error(
        `Stripe Price ${lookupKey} no longer matches proposal ${proposalId}.`
      );
    }

    subscriptionItems.push({
      price:
        price.id,

      quantity,
    });
  }

  const recurringAmounts = resolveLockedRecurringPricing(pricing, catalogMonthlyTotal);
  const sponsorCoupon = await ensureProposalMonthlySponsorCoupon(
    stripe,
    proposalId,
    cleanString(pricing.catalog || pricing.pricingModel),
    recurringAmounts
  );

  const { subscription, discountId: sponsorDiscountId } =
    await recoverOrCreateProposalSubscription(stripe, {
      proposalId,
      checkoutSessionId: session.id,
      customerId: stripeCustomerId,
      firstRecurringChargeUnix,
      items: subscriptionItems.map((item) => ({
        price: String(item.price), quantity: Number(item.quantity),
      })),
      amounts: recurringAmounts,
      coupon: sponsorCoupon,
    }, savedSubscriptionId || null, () => {
      if (firstRecurringChargeUnix <= Math.floor(Date.now() / 1000)) {
        throw new Error(`Proposal ${proposalId} recurring billing date is no longer in the future; no subscription was found to recover.`);
      }
      return stripe.subscriptions.create(
      {
        customer:
          stripeCustomerId,

        items:
          subscriptionItems,

        ...(sponsorCoupon ? { discounts: [{ coupon: sponsorCoupon.id }] } : {}),

        expand: ["discounts"],

        collection_method:
          "charge_automatically",

        default_payment_method:
          paymentMethodId,

        billing_cycle_anchor:
          firstRecurringChargeUnix,

        proration_behavior:
          "none",

        metadata: {
          proposalId,
          checkoutSessionId: session.id,

          source:
            "admissions_proposal",

          billingFlowVersion:
            "payment_then_subscription_v1",

          firstRecurringChargeDate,

          recurringBillingDay:
            String(
              recurringBillingDay
            ),

          monthlyBaseCents: String(recurringAmounts.monthlyBaseCents),
          monthlySponsorCents: String(recurringAmounts.monthlySponsorCents),
          monthlyBalanceCents: String(recurringAmounts.monthlyBalanceCents),
        },
      },
      {
        idempotencyKey:
          `proposal-subscription-${proposalId}-${session.id}`,
      }
    );
    });

  await db.runTransaction(
    async (tx) => {
      const currentSnap =
        await tx.get(proposalRef);

      if (!currentSnap.exists) {
        throw new Error(
          `Proposal ${proposalId} was not found.`
        );
      }

      const currentProposal =
        currentSnap.data() || {};

      const transactionStatus =
        cleanString(
          currentProposal.status
        );

      if (
        transactionStatus === "PAID" &&
        cleanString(
          currentProposal
            .stripeSubscriptionId
        ) === subscription.id
      ) {
        return;
      }

      if (
        transactionStatus !==
        "CHECKOUT_CREATED"
      ) {
        throw new Error(
          `Proposal ${proposalId} is no longer eligible for payment completion.`
        );
      }

      const transactionSessionId =
        cleanString(
          currentProposal
            .pendingCheckoutSessionId
        );

      if (
        transactionSessionId !==
        session.id
      ) {
        throw new Error(
          `Proposal ${proposalId} Checkout Session changed before payment completion.`
        );
      }

      const historyRef =
        proposalRef
          .collection("history")
          .doc();

      tx.update(
        proposalRef,
        {
          status:
            "PAID",

          stripeCheckoutSessionId:
            session.id,

          stripeCustomerId,

          stripePaymentIntentId:
            paymentIntentId,

          stripePaymentMethodId:
            paymentMethodId,

          stripeSubscriptionId:
            subscription.id,

          stripeMonthlySponsorCouponId:
            sponsorCoupon?.id || null,

          stripeMonthlySponsorDiscountId:
            sponsorDiscountId,

          stripeLivemode:
            session.livemode,

          firstRecurringChargeDate,

          recurringBillingDay,

          paymentStatus:
            session.payment_status,

          paidAt:
            FieldValue.serverTimestamp(),

          pendingCheckoutSessionId:
            FieldValue.delete(),

          updatedAt:
            FieldValue.serverTimestamp(),
        }
      );

      tx.create(
        historyRef,
        {
          proposalId,

          event:
            "STATUS_CHANGED",

          fromStatus:
            "CHECKOUT_CREATED",

          toStatus:
            "PAID",

          createdBy:
            "stripe",

          createdByName:
            "Stripe Webhook",

          stripeCheckoutSessionId:
            session.id,

          stripePaymentIntentId:
            paymentIntentId,

          stripeSubscriptionId:
            subscription.id,

          stripeLivemode:
            session.livemode,

          firstRecurringChargeDate,

          createdAt:
            FieldValue.serverTimestamp(),
        }
      );
    }
  );

  return proposalId;
}

async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<string | null> {
  const familyId =
    cleanString(
      session.metadata?.familyId ||
      session.client_reference_id
    );

  if (!familyId) {
    console.warn(
      "[stripeWebhook] Checkout completed without familyId:",
      session.id
    );

    return null;
  }

  const stripeCustomerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id || null;

  const stripeSubscriptionId =
    typeof session.subscription === "string"
      ? session.subscription
      : session.subscription?.id || null;

  const db = getFirestore();

  const familyRef =
    db
      .collection(BILLING_COLLECTIONS.families)
      .doc(familyId);

  await familyRef.set(
    {
      stripeCustomerId,

      billing: {
        stripeCustomerId,
        stripeSubscriptionId,

        membershipStatus: "pending",

        checkoutCompletedAt:
          FieldValue.serverTimestamp(),

        pendingCheckoutSessionId:
          FieldValue.delete(),

        lastStripeEventType:
          "checkout.session.completed",

        lastStripeEventAt:
          FieldValue.serverTimestamp(),
      },

      updatedAt:
        FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return familyId;
}

async function handleSubscriptionChanged(
  subscription: Stripe.Subscription,
  eventType: string
): Promise<string | null> {
  const result =
    await syncStripeSubscription(
      subscription,
      eventType
    );

  return result?.familyId ?? null;
}

async function handleInvoiceEvent(
  invoice: Stripe.Invoice,
  eventType: string
): Promise<string | null> {
  const subscriptionDetails =
    invoice.parent?.subscription_details;

  const familyId =
    cleanString(
      invoice.metadata?.familyId ||
      subscriptionDetails?.metadata?.familyId
    );

  const stripeCustomerId =
    typeof invoice.customer === "string"
      ? invoice.customer
      : invoice.customer?.id || null;

  const db = getFirestore();

  if (!familyId) {
    console.warn(
      "[stripeWebhook] Invoice event without familyId:",
      invoice.id
    );

    return null;
  }

  const familyRef =
    db
      .collection(BILLING_COLLECTIONS.families)
      .doc(familyId);

  const paymentSucceeded =
    eventType === "invoice.payment_succeeded";

  await familyRef.set(
    {
      stripeCustomerId,

      billing: {
        stripeCustomerId,

        lastInvoiceId:
          invoice.id,

        lastInvoiceStatus:
          invoice.status || null,

        lastPaymentSucceeded:
          paymentSucceeded,

        lastPaymentAt:
          paymentSucceeded
            ? FieldValue.serverTimestamp()
            : null,

        lastPaymentFailureAt:
          paymentSucceeded
            ? null
            : FieldValue.serverTimestamp(),

        lastStripeEventType:
          eventType,

        lastStripeEventAt:
          FieldValue.serverTimestamp(),
      },

      updatedAt:
        FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return familyId;
}

export const stripeBillingWebhook =
  onRequest(
    {
      secrets: [
        STRIPE_SECRET_KEY,
        STRIPE_WEBHOOK_SECRET,
      ],
    },
    async (req, res) => {
if (req.method !== "POST") {
      res
        .status(405)
        .send("Method Not Allowed");

      return;
    }

const webhookSecret =
  STRIPE_WEBHOOK_SECRET.value();
    if (!webhookSecret) {
      console.error(
        "[stripeBillingWebhook] Missing STRIPE_WEBHOOK_SECRET"
      );

      res
        .status(500)
        .send("Webhook configuration error");

      return;
    }

    const signature =
      req.headers["stripe-signature"];

    if (!signature) {
      res
        .status(400)
        .send("Missing Stripe signature");

      return;
    }

    let event: Stripe.Event;

    try {
      event =
        getStripe().webhooks.constructEvent(
          req.rawBody,
          signature,
          webhookSecret
        );
    } catch (error) {
      console.error(
        "[stripeBillingWebhook] Invalid signature:",
        error
      );

      res
        .status(400)
        .send("Invalid webhook signature");

      return;
    }

    try {
      const alreadyProcessed =
        await eventAlreadyProcessed(event.id);

      if (alreadyProcessed) {
        res.status(200).json({
          received: true,
          duplicate: true,
          eventId: event.id,
        });

        return;
      }

      let familyId: string | null = null;

      switch (event.type) {
        case "checkout.session.completed": {
          const session =
            event.data.object as Stripe.Checkout.Session;

          if (session.metadata?.source === "membership_prepaid") {
            await handlePrepaidProposalPayment(session);
            familyId = null;
            break;
          }
          if (cleanString(session.metadata?.source) === "winter_wrestling_seasonal") {
            await handleSeasonalProposalPaymentSucceeded(session, event.created);
            familyId = null;
            break;
          }

          if (cleanString(session.metadata?.paymentFlow) === "management_pass") {
            await handleManagementPassCheckoutCompleted(session);
            familyId = null;
            break;
          }

          if (
            cleanString(
              session.metadata?.source
            ) === "cash_prepaid_autopay" ||
            cleanString(session.metadata?.source) === "historical_cash_autopay"
          ) {
            await handleProposalAutopaySetupCompleted(
              session
            );
            familyId = null;
            break;
          }

          const proposalId =
            cleanString(
              session.metadata?.proposalId
            );

          if (proposalId) {
            await handleProposalCheckoutCompleted(
              session
            );

            familyId = null;
          } else {
            familyId =
              await handleCheckoutCompleted(
                session
              );
          }

          break;
        }

        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object as Stripe.Checkout.Session;
          if (session.metadata?.source === "membership_prepaid") {
            await handlePrepaidProposalPayment(session);
            familyId = null;
            break;
          }
          if (cleanString(session.metadata?.source) === "winter_wrestling_seasonal") {
            await handleSeasonalProposalPaymentSucceeded(session, event.created);
            familyId = null;
            break;
          }
          familyId = getFamilyIdFromObject(session);
          break;
        }

        case "checkout.session.async_payment_failed":
        case "checkout.session.expired": {
          const session = event.data.object as Stripe.Checkout.Session;
          if (cleanString(session.metadata?.source) === "winter_wrestling_seasonal") {
            await handleSeasonalProposalPaymentFailed(session, event.type);
            familyId = null;
            break;
          }
          familyId = getFamilyIdFromObject(session);
          break;
        }

        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
          familyId =
            await handleSubscriptionChanged(
              event.data.object as Stripe.Subscription,
              event.type
            );
          break;

        case "invoice.payment_succeeded":
        case "invoice.payment_failed":
          familyId =
            await handleInvoiceEvent(
              event.data.object as Stripe.Invoice,
              event.type
            );
          break;

        default:
          familyId =
            getFamilyIdFromObject(
              event.data.object
            );

          console.log(
            "[stripeBillingWebhook] Ignored event:",
            event.type
          );
      }

      await recordBillingEvent(
        event,
        familyId
      );

      res.status(200).json({
        received: true,
        eventId: event.id,
        eventType: event.type,
        familyId,
      });
    } catch (error) {
      console.error(
        "[stripeBillingWebhook] Processing failed:",
        {
          eventId: event.id,
          eventType: event.type,
          error,
        }
      );

      res
        .status(500)
        .send("Webhook processing failed");
    }
  }
);
