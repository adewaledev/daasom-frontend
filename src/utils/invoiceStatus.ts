import type { Invoice } from "../api/invoices"

export function invoiceAmountNumber(value: unknown): number {
  const amount = Number(String(value ?? "").replace(/,/g, "").trim())
  return Number.isFinite(amount) ? amount : 0
}

export function isIssuedInvoice(invoice: Pick<Invoice, "status" | "issued_date">): boolean {
  return invoice.status !== "VOID" && (invoice.status !== "DRAFT" || Boolean(invoice.issued_date))
}
