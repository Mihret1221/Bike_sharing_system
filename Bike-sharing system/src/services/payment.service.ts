import axios from "axios";
import crypto from "crypto";

export type PaymentMethod = "chapa" | "telebirr";
export type ProviderPaymentStatus = "paid" | "pending" | "failed";

export interface PaymentInitiation {
  checkoutUrl: string;
  providerTransactionId: string | null;
}

export interface PaymentVerification {
  status: ProviderPaymentStatus;
  providerTransactionId: string | null;
  message?: string;
}

export class PaymentProviderError extends Error {
  constructor(message: string, public readonly statusCode: number = 503) {
    super(message);
    this.name = "PaymentProviderError";
  }
}

const apiBaseUrl = (): string => {
  const value = process.env.API_URL;
  if (!value) throw new PaymentProviderError("API_URL must be configured for payment callbacks");
  return value.replace(/\/+$/, "");
};

const safeCheckoutUrl = (candidate: unknown): string => {
  if (typeof candidate !== "string") throw new PaymentProviderError("Payment provider did not return a checkout URL", 502);
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new PaymentProviderError("Payment provider returned an invalid checkout URL", 502);
  }
  if (url.protocol !== "https:") throw new PaymentProviderError("Payment provider returned an insecure checkout URL", 502);
  return url.toString();
};

async function initiateChapa(
  amount: number,
  reference: string,
  email: string,
  customerName: string,
): Promise<PaymentInitiation> {
  const secret = process.env.CHAPA_SECRET_KEY;
  if (!secret) throw new PaymentProviderError("Chapa payments are not configured (CHAPA_SECRET_KEY is missing)");
  const baseUrl = (process.env.CHAPA_API_URL || "https://api.chapa.co/v1").replace(/\/+$/, "");
  const response = await axios.post(`${baseUrl}/transaction/initialize`, {
    amount: amount.toFixed(2),
    currency: process.env.PAYMENT_CURRENCY || "ETB",
    email,
    first_name: customerName.slice(0, 100),
    tx_ref: reference,
    callback_url: `${apiBaseUrl()}/api/payment/callback/chapa`,
    return_url: `${apiBaseUrl()}/user?payment=${encodeURIComponent(reference)}`,
  }, {
    headers: { Authorization: `Bearer ${secret}` },
    timeout: 15_000,
  });

  if (response.data?.status !== "success") {
    throw new PaymentProviderError("Chapa did not accept the payment request", 502);
  }
  return {
    checkoutUrl: safeCheckoutUrl(response.data?.data?.checkout_url),
    providerTransactionId: null,
  };
}

async function initiateTelebirr(
  amount: number,
  reference: string,
  email: string,
  customerName: string,
): Promise<PaymentInitiation> {
  const appId = process.env.TELEBIRR_APP_ID;
  const appKey = process.env.TELEBIRR_APP_KEY;
  const endpoint = process.env.TELEBIRR_INIT_URL;
  if (!appId || !appKey || !endpoint) {
    throw new PaymentProviderError(
      "Telebirr payments are unavailable until TELEBIRR_APP_ID, TELEBIRR_APP_KEY, and TELEBIRR_INIT_URL are configured",
    );
  }

  const payload = {
    app_id: appId,
    out_trade_no: reference,
    amount: amount.toFixed(2),
    currency: process.env.PAYMENT_CURRENCY || "ETB",
    email,
    customer_name: customerName.slice(0, 100),
    notify_url: `${apiBaseUrl()}/api/payment/callback/telebirr`,
    return_url: `${apiBaseUrl()}/user?payment=${encodeURIComponent(reference)}`,
  };
  const body = JSON.stringify(payload);
  const signature = crypto.createHmac("sha256", appKey).update(body).digest("hex");
  const response = await axios.post(endpoint, payload, {
    headers: { "X-App-Id": appId, "X-Signature": signature },
    timeout: 15_000,
  });
  if (response.data?.status !== "success") {
    throw new PaymentProviderError("Telebirr adapter did not accept the payment request", 502);
  }
  return {
    checkoutUrl: safeCheckoutUrl(response.data?.checkout_url),
    providerTransactionId: typeof response.data?.transaction_id === "string" ? response.data.transaction_id : null,
  };
}

export async function initiatePayment(
  method: PaymentMethod,
  amount: number,
  reference: string,
  customer: { email: string; name: string },
): Promise<PaymentInitiation> {
  if (!Number.isFinite(amount) || amount <= 0) throw new PaymentProviderError("Payment amount must be greater than zero", 400);
  if (method === "chapa") return initiateChapa(amount, reference, customer.email, customer.name);
  if (method === "telebirr") return initiateTelebirr(amount, reference, customer.email, customer.name);
  throw new PaymentProviderError("Unsupported payment method", 400);
}

function isAmountEqual(actual: unknown, expected: number): boolean {
  const parsed = Number(actual);
  return Number.isFinite(parsed) && Math.round(parsed * 100) === Math.round(expected * 100);
}

async function verifyChapa(reference: string, expectedAmount: number): Promise<PaymentVerification> {
  const secret = process.env.CHAPA_SECRET_KEY;
  if (!secret) throw new PaymentProviderError("Chapa verification is not configured");
  const baseUrl = (process.env.CHAPA_API_URL || "https://api.chapa.co/v1").replace(/\/+$/, "");
  const response = await axios.get(`${baseUrl}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
    timeout: 15_000,
  });
  const data = response.data?.data;
  if (response.data?.status !== "success" || !data) return { status: "pending", providerTransactionId: null };
  if (data.tx_ref !== reference) return { status: "failed", providerTransactionId: null, message: "Provider reference mismatch" };
  if (!isAmountEqual(data.amount, expectedAmount) || data.currency !== (process.env.PAYMENT_CURRENCY || "ETB")) {
    return { status: "failed", providerTransactionId: null, message: "Verified payment amount or currency does not match" };
  }
  const status = String(data.status).toLowerCase();
  return {
    status: status === "success" ? "paid" : status === "failed" ? "failed" : "pending",
    providerTransactionId: typeof data.reference === "string" ? data.reference : null,
  };
}

async function verifyTelebirr(reference: string, expectedAmount: number): Promise<PaymentVerification> {
  const appId = process.env.TELEBIRR_APP_ID;
  const appKey = process.env.TELEBIRR_APP_KEY;
  const endpoint = process.env.TELEBIRR_VERIFY_URL;
  if (!appId || !appKey || !endpoint) {
    throw new PaymentProviderError(
      "Telebirr verification is unavailable until TELEBIRR_APP_ID, TELEBIRR_APP_KEY, and TELEBIRR_VERIFY_URL are configured",
    );
  }
  const payload = { app_id: appId, out_trade_no: reference };
  const body = JSON.stringify(payload);
  const signature = crypto.createHmac("sha256", appKey).update(body).digest("hex");
  const response = await axios.post(endpoint, payload, {
    headers: { "X-App-Id": appId, "X-Signature": signature },
    timeout: 15_000,
  });
  const data = response.data?.data;
  if (response.data?.status !== "success" || !data) return { status: "pending", providerTransactionId: null };
  if (data.out_trade_no !== reference) return { status: "failed", providerTransactionId: null, message: "Provider reference mismatch" };
  if (!isAmountEqual(data.amount, expectedAmount) || data.currency !== (process.env.PAYMENT_CURRENCY || "ETB")) {
    return { status: "failed", providerTransactionId: null, message: "Verified payment amount or currency does not match" };
  }
  const status = String(data.trade_status || data.status).toLowerCase();
  return {
    status: ["success", "successful", "paid"].includes(status) ? "paid" :
      ["failed", "cancelled", "canceled"].includes(status) ? "failed" : "pending",
    providerTransactionId: typeof data.transaction_id === "string" ? data.transaction_id : null,
  };
}

export async function verifyPayment(
  method: PaymentMethod,
  reference: string,
  expectedAmount: number,
): Promise<PaymentVerification> {
  if (method === "chapa") return verifyChapa(reference, expectedAmount);
  if (method === "telebirr") return verifyTelebirr(reference, expectedAmount);
  throw new PaymentProviderError("Unsupported payment method", 400);
}
