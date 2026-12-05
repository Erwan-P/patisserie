import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Product } from "@prisma/client";
import { PGlite } from "@electric-sql/pglite";
import type Stripe from "stripe";
import { stripeCheckoutState } from "../src/lib/checkout-contract";
import { pickupSlots } from "../src/lib/pickup-slots";
import { readJsonObject, readRequestBody, RequestBodyError } from "../src/lib/request-body";

const checkoutId = "8ba9ce22-25cb-419d-8be8-f4c294ae0765";
const sessionId = "cs_test_store_checkout";
const ownerId = "fixture-client";

test("Stripe can finish paying after checkout has been closed in the browser", () => {
  const stripeSession = {
    status: "open",
    payment_status: "unpaid",
    payment_intent: null,
  } as const;
  assert.equal(stripeCheckoutState(stripeSession), "open");
  assert.equal(stripeCheckoutState({ ...stripeSession, status: "complete" }), "processing");
  assert.equal(stripeCheckoutState({
    ...stripeSession,
    payment_intent: { status: "processing" } as Stripe.PaymentIntent,
  }), "processing");
  assert.equal(stripeCheckoutState({ ...stripeSession, status: "complete", payment_status: "paid" }), "paid");
  assert.equal(stripeCheckoutState({ ...stripeSession, status: "expired" }), "expired");
});

test("a confirmed checkout after reload subtracts only purchased quantities once", async () => {
  const storage = new Map<string, string>();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    },
  });
  try {
    const { cartStorageKey, useCartStore } = await import("../src/lib/store");
    const tart = { id: "fixture-tart" } as Product;
    const eclair = { id: "fixture-eclair" } as Product;
    const cart = useCartStore.getState();
    cart.claimCart(ownerId);
    cart.addItem(tart, 3);
    cart.addItem(eclair);
    cart.setPickupSlot("2026-12-10", "10:00");
    cart.beginCheckout(ownerId, checkoutId);
    cart.applyCheckoutStatus(ownerId, { status: "open", checkoutId, sessionId });
    cart.applyCheckoutStatus(ownerId, { status: "processing", checkoutId, sessionId });
    cart.applyCheckoutStatus(ownerId, { status: "open", checkoutId, sessionId });
    assert.equal(useCartStore.getState().pendingCheckout?.status, "processing");

    cart.updateQuantity(tart.id, 2);
    cart.addItem(tart, 4);
    cart.removeItem(eclair.id);
    cart.addItem(eclair, 5);
    // Simulate reloading the cart while a payment is completing.
    const savedCart = storage.get(cartStorageKey)!;
    useCartStore.setState({ ownerId: null, items: [], pendingCheckout: null, pickupDate: null });
    storage.set(cartStorageKey, savedCart);
    await useCartStore.persist.rehydrate();
    assert.equal(useCartStore.getState().pendingCheckout?.checkoutId, checkoutId);
    const paid = { status: "paid" as const, checkoutId, sessionId, orderId: sessionId };
    cart.applyCheckoutStatus("other-account", paid);
    cart.applyCheckoutStatus(ownerId, { ...paid, checkoutId: "older-checkout", sessionId: undefined });
    assert.deepEqual(useCartStore.getState().items.map(({ quantity }) => quantity), [6, 5]);
    cart.applyCheckoutStatus(ownerId, paid);
    cart.applyCheckoutStatus(ownerId, paid);
    assert.deepEqual(useCartStore.getState().items.map(({ quantity }) => quantity), [4, 5]);
    assert.equal(useCartStore.getState().pendingCheckout, null);
    assert.equal(useCartStore.getState().lastPaidOrder, sessionId);
    assert.equal(useCartStore.getState().pickupDate, "2026-12-10");

    cart.beginCheckout(ownerId, checkoutId);
    cart.applyCheckoutStatus(ownerId, { status: "expired", checkoutId });
    assert.deepEqual(useCartStore.getState().items.map(({ quantity }) => quantity), [4, 5]);
    cart.claimCart("other-account");
    assert.equal(useCartStore.getState().items.length, 0);
    assert.equal(useCartStore.getState().pickupDate, null);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("pickup slots use the Paris calendar, shop opening times and the lead time", () => {
  const hours = {
    hoursSunday: "Fermé",
    hoursMonday: "00:15 - 02:15, 08:15 - 09:00",
    hoursTuesday: "08:00 - 19:30",
    hoursWednesday: "08:00 - 19:30",
    hoursThursday: "08:00 - 19:30",
    hoursFriday: "08:00 - 19:30",
    hoursSaturday: "08:00 - 19:30",
  };
  const now = new Date("2026-07-12T21:30:00Z");
  assert.deepEqual(pickupSlots(hours, "2026-07-13", now), ["01:45", "02:15", "08:15", "08:45"]);
  assert.deepEqual(pickupSlots(hours, "2026-07-13", new Date("2026-07-12T22:00:00Z")), []);
  assert.deepEqual(pickupSlots(hours, "2026-07-27", now), []);
  assert.deepEqual(pickupSlots(hours, "2026-02-30", now), []);
});

test("bounded bodies accept normal JSON and reject an oversized stream without Content-Length", async () => {
  const normal = new Request("http://localhost", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: '{"status":"open"}',
  });
  assert.deepEqual(await readJsonObject(normal, 32), { status: "open" });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(20));
      controller.enqueue(new Uint8Array(20));
      controller.close();
    },
  });
  const streaming: RequestInit & { duplex: "half" } = { method: "POST", body: stream, duplex: "half" };
  await assert.rejects(
    readRequestBody(new Request("http://localhost", streaming), 32),
    (error) => error instanceof RequestBodyError && error.status === 413,
  );
});

test("checkout SQL migration is additive, repeatable and private to server roles", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE TABLE "User" ("id" text PRIMARY KEY);
      CREATE TABLE "Product" ("id" text PRIMARY KEY);
      CREATE TABLE "Order" ("id" text PRIMARY KEY);
      INSERT INTO "Order" ("id") VALUES ('older-order');
    `);
    const sql = await readFile(new URL("../prisma/sql/20261205_checkout_recovery.sql", import.meta.url), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    assert.deepEqual((await db.query('SELECT * FROM "Order"')).rows,
      [{ id: "older-order", checkoutAttemptId: null, stockReviewRequired: false }]);
    const access = await db.query(`
      SELECT relrowsecurity AS rls,
        has_table_privilege('anon', oid, 'SELECT') AS anon,
        has_table_privilege('authenticated', oid, 'INSERT') AS authenticated
      FROM pg_class WHERE oid IN ('"CheckoutAttempt"'::regclass, '"CheckoutReservation"'::regclass)
    `);
    assert.deepEqual(access.rows, Array(2).fill({ rls: true, anon: false, authenticated: false }));
  } finally {
    await db.close();
  }
});
