import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ExpensesPage from "./ExpensesPage"

const { listJobsMock, listExpensesMock } = vi.hoisted(() => ({
  listJobsMock: vi.fn(),
  listExpensesMock: vi.fn(),
}))

vi.mock("../api/jobs", () => ({
  listJobs: listJobsMock,
}))

vi.mock("../api/expenses", () => ({
  createExpense: vi.fn(),
  deleteExpense: vi.fn(),
  listExpenses: listExpensesMock,
  updateExpense: vi.fn(),
}))

vi.mock("../api/invoices", () => ({
  listInvoices: vi.fn(),
  refreshInvoiceTotals: vi.fn(),
}))

vi.mock("../state/auth", () => ({
  useAuth: () => ({
    can: () => true,
    roleLabel: "Admin",
  }),
}))

describe("ExpensesPage attention filter", () => {
  afterEach(() => {
    cleanup()
    window.history.replaceState({}, "", "/")
  })

  beforeEach(() => {
    vi.clearAllMocks()
    listJobsMock.mockResolvedValue([])
    listExpensesMock.mockResolvedValue([
      { id: "submitted", job: "job-1", category: "Awaiting approval", description: "", amount: "100", currency: "NGN", expense_date: "2026-03-01", status: "SUBMITTED" },
      { id: "draft", job: "job-1", category: "Draft expense", description: "", amount: "200", currency: "NGN", expense_date: "2026-03-02", status: "DRAFT" },
    ])
  })

  it("opens the list with submitted expenses only", async () => {
    window.history.replaceState({}, "", "/expenses?attention=approvals")

    render(<ExpensesPage />)

    await waitFor(() => expect(listExpensesMock).toHaveBeenCalled())

    expect(screen.getByText("Showing submitted expenses awaiting approval.")).toBeTruthy()
    expect(screen.getByText("1 of 2")).toBeTruthy()
    expect(screen.getAllByText("Awaiting approval").length).toBeGreaterThan(0)
    expect(screen.queryByText("Draft expense")).toBeNull()
  })
})
