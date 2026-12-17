import test from "node:test";
import assert from "node:assert/strict";
import { calculateOrderTotal, formatReceipt } from "../src/pricing.mjs";

test("calculateOrderTotal computes subtotal and SAVE10 discount", () => {
  const total = calculateOrderTotal(
    [
      { price: 25, quantity: 2 },
      { price: 10, quantity: 1 }
    ],
    "SAVE10"
  );
  assert.equal(total, 54);
});

test("formatReceipt formats order id and currency", () => {
  assert.equal(formatReceipt("A-101", 54), "Order #A-101: $54.00");
});
