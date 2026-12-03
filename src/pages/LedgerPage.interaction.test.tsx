import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import LedgerPage from "./LedgerPage"

const { listJobsMock, listLedgerMock } = vi.hoisted(() => ({
  listJobsMock: vi.fn(),
  listLedgerMock: vi.fn(),
}))

vi.mock("../api/jobs", () => ({
  listJobs: listJobsMock,
}))

vi.mock("../api/ledger", () => ({
  listLedger: listLedgerMock,
}))

describe("LedgerPage search", () => {
  afterEach(() => {
    cleanup()
    sessionStorage.clear()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    listJobsMock.mockResolvedValue([
      { id: "job-1", file_number: "FILE-001", zone: "DUTY", bl_awb: "BL-LEDGER-001" },
      { id: "job-2", file_number: "FILE-002", zone: "FREE", bl_awb: "BL-LEDGER-002" },
    ])
    listLedgerMock.mockResolvedValue([
      {
        id: "entry-1",
        entry_type: "RECEIPT",
        direction: "CREDIT",
        source_id: "receipt-1",
        job_id: "job-1",
        invoice_id: "invoice-1",
        description: "Customer payment",
        amount: "250",
        currency: "NGN",
        event_date: "2026-03-01",
        created_at: "2026-03-01T10:00:00Z",
      },
    ])
  })

  it("searches by BL/AWB and loads the matching job ledger", async () => {
    render(<LedgerPage />)

    await waitFor(() => expect(listJobsMock).toHaveBeenCalled())

    fireEvent.change(screen.getByRole("searchbox", { name: "Search ledger jobs by file number or BL/AWB" }), {
      target: { value: "BL-LEDGER-001" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Search" }))

    await waitFor(() => expect(listLedgerMock).toHaveBeenCalledWith({ job_id: "job-1" }))
    expect(screen.getByText("FILE-001 • DUTY • BL/AWB: BL-LEDGER-001")).toBeTruthy()
    expect(screen.queryByText("No matching jobs.")).toBeNull()
  })
})
