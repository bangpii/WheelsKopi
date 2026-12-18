import { NextResponse } from "next/server";

const GLOBAL_PAYMENTS = [
  "Cash",
  "Transfer Bank",
  "BCA",
  "Mandiri",
  "BNI",
  "BRI",
  "BSI",
  "CIMB Niaga",
  "Permata Bank",
  "Danamon",
  "QRIS",
  "GoPay",
  "OVO",
  "DANA",
  "ShopeePay",
  "LinkAja",
  "PayPal",
  "Visa",
  "Mastercard",
  "JCB",
  "American Express",
  "Apple Pay",
  "Google Pay",
  "Stripe",
  "Kartu Debit",
  "Kartu Kredit",
  "COD (Bayar di Tempat)",
];

export async function GET() {
  return NextResponse.json({
    source: "wheelskopi-catalog",
    updatedAt: new Date().toISOString(),
    data: GLOBAL_PAYMENTS.map((name) => ({ name })),
  });
}
