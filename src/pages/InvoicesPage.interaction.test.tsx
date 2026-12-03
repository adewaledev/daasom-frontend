import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import InvoicesPage from "./InvoicesPage"

const { listJobsMock, listInvoicesMock, listExpensesMock, listReceiptsMock } = vi.hoisted(() => ({
  listJobsMock: vi.fn(),
  listInvoicesMock: vi.fn(),
  listExpensesMock: vi.fn(),
  listReceiptsMock: vi.fn(),
}))

vi.mock("../api/jobs", () => ({
  listJobs: listJobsMock,
}))

vi.mock("../api/expenses", () => ({
  listExpenses: listExpensesMock,
}))

vi.mock("../api/receipts", () => ({
  listReceipts: listReceiptsMock,
}))

vi.mock("../api/invoices", () => ({
  createInvoice: vi.fn(),
  deleteInvoice: vi.fn(),
  issueInvoice: vi.fn(),
  listInvoices: listInvoicesMock,
  markInvoicePaid: vi.fn(),
  markInvoicePartial: vi.fn(),
  refreshInvoiceTotals: vi.fn(),
  updateInvoice: vi.fn(),
  voidInvoice: vi.fn(),
}))

vi.mock("../state/auth", () => ({
  useAuth: () => ({
    can: () => true,
    roleLabel: "Admin",
  }),
}))

describe("InvoicesPage interaction", () => {
  afterEach(cleanup)

  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState({}, "", "/")
    listJobsMock.mockResolvedValue([
      {
        id: "job-1",
        file_number: "FILE-001",
        zone: "DUTY",
        bl_awb: "BL-001",
      },
    ])
    listInvoicesMock.mockResolvedValue([
      {
        id: "invoice-1",
        job: "job-1",
        invoice_number: "INV-001",
        currency: "NGN",
        expenses_total: "0",
        addons_total: "0",
        grand_total: "1000",
        invoice_amount: "1000",
        status: "ISSUED",
        issued_date: "2026-03-01",
        due_date: "2026-04-01",
        notes: "",
        created_at: "2026-03-01T09:00:00Z",
        updated_at: "2026-03-01T09:00:00Z",
      },
    ])
    listExpensesMock.mockResolvedValue([])
    listReceiptsMock.mockResolvedValue([])
  })

  it("keeps invoice suggestions selectable when the input loses focus", async () => {
    render(<InvoicesPage />)

    await waitFor(() => expect(listInvoicesMock).toHaveBeenCalled())

    const search = screen.getByRole("textbox", { name: "Search invoices" })
    fireEvent.change(search, { target: { value: "INV" } })

    const suggestion = await screen.findByRole("button", { name: "INV-001" })
    expect(fireEvent.mouseDown(suggestion)).toBe(false)
    fireEvent.click(suggestion)

    expect((search as HTMLInputElement).value).toBe("INV-001")
  })

  it("opens the invoice list filtered to overdue outstanding invoices", async () => {
    window.history.replaceState({}, "", "/invoices?attention=overdue")
    listInvoicesMock.mockResolvedValue([
      { id: "overdue", job: "job-1", invoice_number: "INV-OVERDUE", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "ISSUED", due_date: "2020-01-01", notes: "" },
      { id: "paid", job: "job-1", invoice_number: "INV-PAID", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "PAID", due_date: "2020-01-01", notes: "" },
      { id: "current", job: "job-1", invoice_number: "INV-CURRENT", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "ISSUED", due_date: "2999-01-01", notes: "" },
    ])

    render(<InvoicesPage />)

    expect(await screen.findByText("Showing overdue invoices with an outstanding balance.")).toBeTruthy()
    expect((await screen.findAllByText("INV-OVERDUE")).length).toBeGreaterThan(0)
    expect(screen.queryByText("INV-PAID")).toBeNull()
    expect(screen.queryByText("INV-CURRENT")).toBeNull()
    expect(screen.getByText("1 of 3")).toBeTruthy()
  })

  it("filters uncollected invoices and considers recorded payments", async () => {
    window.history.replaceState({}, "", "/invoices?attention=uncollected")
    listInvoicesMock.mockResolvedValue([
      { id: "open", job: "job-1", invoice_number: "INV-OPEN", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "ISSUED", due_date: "2999-01-01", notes: "" },
      { id: "settled", job: "job-1", invoice_number: "INV-SETTLED", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "ISSUED", due_date: "2999-01-01", notes: "" },
      { id: "draft", job: "job-1", invoice_number: "INV-DRAFT", currency: "NGN", grand_total: "1000", invoice_amount: "1000", status: "DRAFT", due_date: "2999-01-01", notes: "" },
      { id: "issued-without-receipts", job: "job-1", invoice_number: "INV-ISSUED-UNPAID", currency: "NGN", grand_total: "1500", invoice_amount: "1500", status: "DRAFT", issued_date: "2025-01-01", due_date: "2999-01-01", notes: "" },
      { id: "unissued-draft", job: "job-1", invoice_number: "INV-UNISSUED", currency: "NGN", grand_total: "1500", invoice_amount: "1500", status: "DRAFT", issued_date: null, due_date: null, notes: "" },
    ])
    listReceiptsMock.mockResolvedValue([
      { id: "receipt-1", invoice: "settled", amount: "1000", currency: "NGN" },
    ])

    render(<InvoicesPage />)

    expect(await screen.findByText("Showing issued invoices with an outstanding balance.")).toBeTruthy()
    expect((await screen.findAllByText("INV-OPEN")).length).toBeGreaterThan(0)
    expect((await screen.findAllByText("INV-ISSUED-UNPAID")).length).toBeGreaterThan(0)
    expect(screen.queryByText("INV-SETTLED")).toBeNull()
    expect(screen.queryByText("INV-DRAFT")).toBeNull()
    expect(screen.queryByText("INV-UNISSUED")).toBeNull()
    expect(screen.getByText("2 of 5")).toBeTruthy()
  })
})
