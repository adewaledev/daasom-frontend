import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ReceiptsPage from "./ReceiptsPage"

const { listJobsMock, listInvoicesMock, listReceiptsMock } = vi.hoisted(() => ({
  listJobsMock: vi.fn(),
  listInvoicesMock: vi.fn(),
  listReceiptsMock: vi.fn(),
}))

vi.mock("../api/jobs", () => ({
  listJobs: listJobsMock,
}))

vi.mock("../api/invoices", () => ({
  listInvoices: listInvoicesMock,
  markInvoicePaid: vi.fn(),
  markInvoicePartial: vi.fn(),
  refreshInvoiceTotals: vi.fn(),
  updateInvoice: vi.fn(),
}))

vi.mock("../api/receipts", () => ({
  createReceipt: vi.fn(),
  deleteReceipt: vi.fn(),
  listReceipts: listReceiptsMock,
  updateReceipt: vi.fn(),
}))

vi.mock("../state/auth", () => ({
  useAuth: () => ({
    can: () => true,
    roleLabel: "Admin",
  }),
}))

describe("ReceiptsPage interaction", () => {
  afterEach(() => {
    cleanup()
    window.history.replaceState({}, "", "/")
  })

  beforeEach(() => {
    vi.clearAllMocks()
    listJobsMock.mockResolvedValue([
      { id: "job-1", file_number: "FILE-001", zone: "DUTY", bl_awb: "BL-RECEIPT-001" },
    ])
    listInvoicesMock.mockResolvedValue([
      { id: "invoice-1", job: "job-1", invoice_number: "INV-001", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "ISSUED" },
    ])
    listReceiptsMock.mockResolvedValue([
      {
        id: "receipt-1",
        invoice: "invoice-1",
        amount: "250",
        currency: "NGN",
        payment_date: "2026-03-01",
        method: "TRANSFER",
        reference: "REF-001",
        notes: "",
      },
    ])
  })

  it("shows filtered receipts as soon as a search suggestion is selected", async () => {
    render(<ReceiptsPage />)

    await waitFor(() => expect(listReceiptsMock).toHaveBeenCalled())

    expect(screen.getByRole("button", { name: "Show Receipt List" })).toBeTruthy()
    fireEvent.change(screen.getByRole("textbox", { name: "Search receipts by BL/AWB or details" }), {
      target: { value: "BL-RECEIPT" },
    })
    fireEvent.click(await screen.findByRole("button", { name: "BL-RECEIPT-001" }))

    expect(screen.getByRole("button", { name: "Hide Receipt List" })).toBeTruthy()
    expect(screen.getByText("1 of 1")).toBeTruthy()
    expect(screen.getAllByText("INV-001").length).toBeGreaterThan(0)
  })
})
