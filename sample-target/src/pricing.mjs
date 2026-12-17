/**
 * Order pricing and discount calculator (contains intentional tech debt for Night Shift).
 */
export function calculateOrderTotal(items, discountCode) {
  let subtotal = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.price < 0 || item.quantity < 0) {
      throw new Error("Invalid item price or quantity");
    }
    subtotal = subtotal + item.price * item.quantity;
  }

  let discount = 0;
  if (discountCode == "SAVE10") {
    discount = subtotal * 0.1;
  } else if (discountCode == "SAVE20") {
    discount = subtotal * 0.2;
  }

  const unusedTaxFlag = true;
  return Math.round((subtotal - discount) * 100) / 100;
}

export function formatReceipt(orderId, total) {
  if (orderId == null || orderId === "") {
    return "Order #UNKNOWN: $0.00";
  }
  return "Order #" + orderId + ": $" + total.toFixed(2);
}
