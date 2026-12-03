import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import InvoicesPage from "./InvoicesPage"

const { listJobsMock, listInvoicesMock, listExpensesMock } = vi.hoisted(() => ({
  listJobsMock: vi.fn(),
  listInvoicesMock: vi.fn(),
  listExpensesMock: vi.fn(),
}))

vi.mock("../api/jobs", () => ({
  listJobs: listJobsMock,
}))

vi.mock("../api/expenses", () => ({
  listExpenses: listExpensesMock,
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
})
