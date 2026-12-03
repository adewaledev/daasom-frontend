import { useEffect, useMemo, useState } from "react"
import type { Job } from "../api/jobs"
import { listJobs } from "../api/jobs"
import type { Expense } from "../api/expenses"
import { listExpenses } from "../api/expenses"
import type { Receipt } from "../api/receipts"
import { listReceipts } from "../api/receipts"
import type { Invoice, InvoiceStatus } from "../api/invoices"
import {
  createInvoice,
  deleteInvoice,
  issueInvoice,
  listInvoices,
  markInvoicePaid,
  markInvoicePartial,
  refreshInvoiceTotals,
  updateInvoice,
  voidInvoice,
} from "../api/invoices"
import ActionBar from "../components/ActionBar"
import AlertBanner from "../components/AlertBanner"
import EmptyState from "../components/EmptyState"
import ListHeader from "../components/ListHeader"
import PageHeader from "../components/PageHeader"
import PaginationControls from "../components/PaginationControls"
import SearchPanel from "../components/SearchPanel"
import SurfaceCard from "../components/SurfaceCard"
import { useAuth } from "../state/auth"

type InvoiceForm = {
  job: string
  invoice_number: string
  currency: string
  issued_date: string
  due_date: string
  notes: string
  invoice_amount: string
}

type InvoiceAttentionFilter = "all" | "overdue" | "uncollected"

function initialInvoiceAttentionFilter(): InvoiceAttentionFilter {
  const attention = new URLSearchParams(window.location.search).get("attention")
  return attention === "overdue" || attention === "uncollected" ? attention : "all"
}

function amountNumber(value: unknown): number {
  const amount = Number(String(value ?? "").replace(/,/g, "").trim())
  return Number.isFinite(amount) ? amount : 0
}

const emptyForm: InvoiceForm = {
  job: "",
  invoice_number: "",
  currency: "NGN",
  issued_date: "",
  due_date: "",
  notes: "",
  invoice_amount: "",
}

function extractErrorMessage(err: any): string {
  const status = err?.response?.status
  const data = err?.response?.data

  if (!status) return "Network error. Backend may be unavailable."
  if (typeof data === "string") return data
  if (data?.detail) return String(data.detail)

  if (data && typeof data === "object") {
    const parts: string[] = []
    for (const [k, v] of Object.entries(data)) {
      if (Array.isArray(v)) parts.push(`${k}: ${v.join(", ")}`)
      else parts.push(`${k}: ${String(v)}`)
    }
    if (parts.length) return parts.join(" | ")
  }

  return `Request failed (HTTP ${status}).`
}

function statusBadge(status: InvoiceStatus) {
  const base = "inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border"
  if (status === "PAID") return `${base} bg-green-50 text-green-700 border-green-200`
  if (status === "PARTIALLY_PAID") return `${base} bg-amber-50 text-amber-700 border-amber-200`
  if (status === "ISSUED") return `${base} bg-blue-50 text-blue-700 border-blue-200`
  if (status === "VOID") return `${base} bg-white text-slate-600 border-slate-200`
  return `${base} bg-white text-slate-700 border-slate-200` // DRAFT
}

function canEditInvoiceFields(status: InvoiceStatus) {
  // Keep simple: allow edits only in DRAFT
  return status === "DRAFT"
}

function generateInvoiceNumber(fileNumber: string) {
  const normalizedFileNumber = fileNumber.trim()
  if (!normalizedFileNumber) return ""

  const randomSuffix = Math.floor(Math.random() * 10000)
    .toString()
    .padStart(4, "0")

  return `${normalizedFileNumber}${randomSuffix}`
}

function formatAmountWithCommas(value: string): string {
  const normalized = String(value ?? "").replace(/,/g, "").trim()
  if (!normalized) return ""

  const isNegative = normalized.startsWith("-")
  const unsigned = isNegative ? normalized.slice(1) : normalized
  const hasDecimal = unsigned.includes(".")
  const [integerPartRaw, ...decimalParts] = unsigned.split(".")

  const integerDigits = integerPartRaw.replace(/\D/g, "")
  const decimalDigits = decimalParts.join("").replace(/\D/g, "")

  if (!integerDigits && !decimalDigits) return ""

  const formattedInteger = (integerDigits || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  const sign = isNegative ? "-" : ""

  if (!hasDecimal) return `${sign}${formattedInteger}`
  return `${sign}${formattedInteger}.${decimalDigits}`
}

function toAmountNumber(value: unknown): number {
  const n = Number(String(value ?? "").replace(/,/g, "").trim())
  return Number.isFinite(n) ? n : 0
}

function normalizeAmountForSubmit(value: string): string {
  return String(value ?? "").replace(/,/g, "").trim()
}

function pickInvoiceAmount(invoice: Pick<Invoice, "invoice_amount">): string {
  const invoiceAmount = String(invoice.invoice_amount ?? "").trim()
  if (toAmountNumber(invoiceAmount) > 0) return invoiceAmount
  return invoiceAmount || ""
}

function includesQuery(parts: Array<string | undefined | null>, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return parts.some((part) => String(part ?? "").toLowerCase().includes(q))
}

export default function InvoicesPage() {
  const { can, roleLabel } = useAuth()
  const [jobs, setJobs] = useState<Job[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [search, setSearch] = useState("")
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [attentionFilter, setAttentionFilter] = useState<InvoiceAttentionFilter>(initialInvoiceAttentionFilter)
  const [showInvoiceList, setShowInvoiceList] = useState(() => initialInvoiceAttentionFilter() !== "all")
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyActionId, setBusyActionId] = useState<string | null>(null)

  const [error, setError] = useState("")
  const [info, setInfo] = useState("")

  const [editing, setEditing] = useState<Invoice | null>(null)
  const [form, setForm] = useState<InvoiceForm>(emptyForm)
  const [showForm, setShowForm] = useState(false)
  const [jobSearch, setJobSearch] = useState("")

  const title = useMemo(() => (editing ? "Edit Invoice" : "Create Invoice"), [editing])
  const canWriteInvoices = can("invoices.write")

  const jobMap = useMemo(() => {
    const m = new Map<string, Job>()
    for (const j of jobs) m.set(String(j.id), j)
    return m
  }, [jobs])

  const expenseTotalsByJob = useMemo(() => {
    const totals = new Map<string, number>()
    for (const expense of expenses) {
      const jobId = String(expense.job)
      const amount = toAmountNumber(expense.amount)
      totals.set(jobId, (totals.get(jobId) ?? 0) + amount)
    }
    return totals
  }, [expenses])

  const receiptTotalsByInvoice = useMemo(() => {
    const totals = new Map<string, number>()
    for (const receipt of receipts) {
      const invoiceId = String(receipt.invoice)
      totals.set(invoiceId, (totals.get(invoiceId) ?? 0) + amountNumber(receipt.amount))
    }
    return totals
  }, [receipts])

  function getExpenseTotalForInvoice(invoice: Invoice): string {
    const jobId = String(invoice.job)
    const computed = expenseTotalsByJob.get(jobId)
    if (computed !== undefined) return computed.toFixed(2)
    return String(invoice.expenses_total ?? "0")
  }

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase()
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    return invoices.filter((x) => {
      if (attentionFilter === "overdue") {
        const dueDate = x.due_date ? new Date(x.due_date) : null
        const outstanding = amountNumber(x.invoice_amount ?? x.grand_total) -
          (receiptTotalsByInvoice.get(String(x.id)) ?? 0)
        if (
          x.status === "PAID" ||
          x.status === "VOID" ||
          !dueDate ||
          !Number.isFinite(dueDate.getTime()) ||
          dueDate.getTime() >= today.getTime() ||
          outstanding <= 0
        ) return false
      } else if (attentionFilter === "uncollected") {
        const outstanding = amountNumber(x.invoice_amount ?? x.grand_total) -
          (receiptTotalsByInvoice.get(String(x.id)) ?? 0)
        if (
          (x.status !== "ISSUED" && x.status !== "PARTIALLY_PAID") ||
          outstanding <= 0
        ) return false
      }

      if (!q) return true
      const j = jobMap.get(String(x.job))
      return includesQuery(
        [
          x.invoice_number,
          x.status,
          x.currency,
          formatAmountWithCommas(pickInvoiceAmount(x)),
          x.notes,
          j?.file_number,
          j?.zone,
          j?.bl_awb,
        ],
        q,
      )
    })
  }, [attentionFilter, invoices, jobMap, receiptTotalsByInvoice, search])

  const searchSuggestions = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []

    const suggestions: string[] = []
    const seen = new Set<string>()

    for (const x of invoices) {
      const j = jobMap.get(String(x.job))
      const candidates = [
        x.invoice_number,
        x.status,
        x.currency,
        formatAmountWithCommas(pickInvoiceAmount(x)),
        x.notes,
        j?.file_number,
        j?.bl_awb,
        j ? `${j.file_number} — ${j.zone}` : null,
      ]

      for (const candidate of candidates) {
        const value = String(candidate ?? "").trim()
        if (!value) continue
        if (!value.toLowerCase().includes(q)) continue

        const key = value.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        suggestions.push(value)

        if (suggestions.length >= 10) return suggestions
      }
    }

    return suggestions
  }, [invoices, jobMap, search])

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredInvoices.length / itemsPerPage))
  }, [filteredInvoices.length, itemsPerPage])

  const paginatedInvoices = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage
    return filteredInvoices.slice(start, start + itemsPerPage)
  }, [filteredInvoices, currentPage, itemsPerPage])

  useEffect(() => {
    setCurrentPage(1)
  }, [search])

  useEffect(() => {
    setCurrentPage(1)
  }, [attentionFilter])

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages)
  }, [currentPage, totalPages])

  async function refreshAll() {
    setError("")
    setInfo("")
    setLoading(true)
    try {
      const [j, inv, ex, rec] = await Promise.all([listJobs(), listInvoices(), listExpenses(), listReceipts()])
      setJobs(j)
      setInvoices(inv)
      setExpenses(ex)
      setReceipts(rec)
    } catch (err: any) {
      setError(extractErrorMessage(err) || "Failed to load invoices.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refreshAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function jobLabel(jobId: string) {
    const j = jobMap.get(String(jobId))
    return j ? `${j.file_number} • ${j.zone}` : `Job ${String(jobId)}`
  }

  function jobOptionLabel(job: Job) {
    return `${job.file_number} — ${job.zone}${job.bl_awb ? ` — BL/AWB: ${job.bl_awb}` : ""}`
  }

  const filteredJobOptions = useMemo(() => {
    const q = jobSearch.trim().toLowerCase()
    if (!q) return jobs
    return jobs.filter((j) => {
      const file = String(j.file_number ?? "").toLowerCase()
      const zone = String(j.zone ?? "").toLowerCase()
      const blAwb = String(j.bl_awb ?? "").toLowerCase()
      const label = jobOptionLabel(j).toLowerCase()
      return file.includes(q) || zone.includes(q) || blAwb.includes(q) || label.includes(q)
    })
  }, [jobs, jobSearch])

  function startEdit(x: Invoice) {
    const selectedJob = jobMap.get(String(x.job))
    setShowForm(true)
    setEditing(x)
    setJobSearch(selectedJob ? jobOptionLabel(selectedJob) : "")
    setForm({
      job: String(x.job),
      invoice_number: x.invoice_number ?? "",
      currency: x.currency ?? "NGN",
      issued_date: x.issued_date ?? "",
      due_date: x.due_date ?? "",
      notes: x.notes ?? "",
      invoice_amount: formatAmountWithCommas(pickInvoiceAmount(x)),
    })
  }

  function cancelEdit() {
    setEditing(null)
    setForm(emptyForm)
    setShowForm(false)
  }

  function startCreate() {
    setEditing(null)
    setForm(emptyForm)
    setJobSearch("")
    setShowForm(true)
  }

  function clearAttentionFilter() {
    setAttentionFilter("all")
    const url = new URL(window.location.href)
    url.searchParams.delete("attention")
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`)
  }

  function handleJobChange(jobId: string) {
    const selectedJob = jobMap.get(jobId)

    setForm((currentForm) => ({
      ...currentForm,
      job: jobId,
      invoice_number: selectedJob ? generateInvoiceNumber(selectedJob.file_number) : "",
    }))
  }

  function handleJobSearchChange(value: string) {
    setJobSearch(value)

    const exactMatch = jobs.find((j) => {
      const label = jobOptionLabel(j).toLowerCase()
      const fileOnly = String(j.file_number ?? "").toLowerCase()
      const blAwbOnly = String(j.bl_awb ?? "").toLowerCase()
      const v = value.trim().toLowerCase()
      return label === v || fileOnly === v || blAwbOnly === v
    })

    if (exactMatch) {
      handleJobChange(String(exactMatch.id))
      return
    }

    setForm((f) => ({
      ...f,
      job: "",
      invoice_number: editing ? f.invoice_number : "",
    }))
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canWriteInvoices) {
      setError(`${roleLabel} role has view-only access to invoices.`)
      return
    }
    setError("")
    setInfo("")
    setSaving(true)

    try {
      if (!form.job.trim()) {
        setError("Job is required.")
        return
      }
      if (!form.invoice_number.trim()) {
        setError("Invoice number is required.")
        return
      }
      const normalizedInvoiceAmount = normalizeAmountForSubmit(form.invoice_amount)
      const normalizedInvoiceAmountNumber = toAmountNumber(normalizedInvoiceAmount)
      if (!normalizedInvoiceAmount || normalizedInvoiceAmountNumber <= 0) {
        setError("Invoice amount is required.")
        return
      }

      const payload: Partial<Invoice> = {
        job: form.job.trim(),
        invoice_number: form.invoice_number.trim(),
        currency: (form.currency || "NGN").trim(),
        invoice_amount: normalizedInvoiceAmountNumber.toFixed(2),
      }

      if (form.issued_date.trim()) payload.issued_date = form.issued_date.trim()
      if (form.due_date.trim()) payload.due_date = form.due_date.trim()
      if (form.notes.trim()) payload.notes = form.notes.trim()

      if (editing) {
        // Only allow editing invoice fields in DRAFT to avoid weird state drift
        if (!canEditInvoiceFields(editing.status)) {
          setError("Only DRAFT invoices can be edited.")
          return
        }
        await updateInvoice(editing.id, payload)
        setInfo("Invoice updated.")
      } else {
        await createInvoice(payload)
        setInfo("Invoice created.")
      }

      cancelEdit()
      await refreshAll()
      window.setTimeout(() => setInfo(""), 1500)
    } catch (err: any) {
      setError(extractErrorMessage(err) || "Failed to save invoice.")
    } finally {
      setSaving(false)
    }
  }

  async function onDelete(x: Invoice) {
    if (!canWriteInvoices) {
      setError(`${roleLabel} role has view-only access to invoices.`)
      return
    }
    const ok = window.confirm("Delete this invoice? This cannot be undone.")
    if (!ok) return

    setError("")
    setInfo("")
    try {
      await deleteInvoice(x.id)
      setInfo("Invoice deleted.")
      await refreshAll()
      window.setTimeout(() => setInfo(""), 1500)
    } catch (err: any) {
      setError(extractErrorMessage(err) || "Failed to delete invoice.")
    }
  }

  async function runAction(id: string, action: () => Promise<any>, label: string) {
    if (!canWriteInvoices) {
      setError(`${roleLabel} role has view-only access to invoices.`)
      return
    }
    setError("")
    setInfo("")
    setBusyActionId(id)
    try {
      await action()
      setInfo(label)
      await refreshAll()
      window.setTimeout(() => setInfo(""), 1500)
    } catch (err: any) {
      setError(extractErrorMessage(err) || "Action failed.")
    } finally {
      setBusyActionId(null)
    }
  }

  return (
    <div className="invoices-page space-y-6 text-slate-800">
      <PageHeader
        title="Invoices"
        description="One invoice per job. Use actions to issue, mark paid/partial, refresh totals, or void."
      />

      {attentionFilter !== "all" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            Showing {attentionFilter === "overdue" ? "overdue invoices with an outstanding balance" : "issued invoices with an outstanding balance"}.
          </span>
          <button type="button" onClick={clearAttentionFilter} className="font-semibold underline underline-offset-2">
            Clear filter
          </button>
        </div>
      ) : null}

      <SearchPanel>
        <div className="relative w-full md:max-w-xl">
          <input
            aria-label="Search invoices"
            className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setShowSuggestions(true)
            }}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
            placeholder="Search invoices by invoice number, BL/AWB, or details..."
          />

          {search ? (
            <button
              type="button"
              onClick={() => {
                setSearch("")
                setShowSuggestions(false)
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-700 transition"
              aria-label="Clear invoice search"
            >
              ×
            </button>
          ) : null}

          {showSuggestions && searchSuggestions.length > 0 ? (
            <div className="invoices-suggestions absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
              {searchSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setSearch(suggestion)
                    setShowSuggestions(false)
                  }}
                  className="w-full px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 transition"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <ActionBar>
          {canWriteInvoices ? (
            <button
              type="button"
              onClick={showForm ? cancelEdit : startCreate}
              className="px-3 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 transition"
            >
              {showForm ? "Hide Form" : "Create Invoice"}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setShowInvoiceList((v) => !v)}
            className="px-3 py-2 rounded-lg text-sm font-semibold bg-white border border-slate-200 hover:bg-slate-100 transition"
          >
            {showInvoiceList ? "Hide Invoice List" : "Show Invoice List"}
          </button>

          <button
            type="button"
            onClick={refreshAll}
            className="px-3 py-2 rounded-lg text-sm font-semibold bg-white border border-slate-200 hover:bg-slate-100 transition"
          >
            Refresh
          </button>
        </ActionBar>
      </SearchPanel>

      {/* Alerts */}
      {error ? (
        <AlertBanner tone="error" message={error} className="rounded-lg" />
      ) : null}

      {info ? (
        <AlertBanner tone="info" message={info} className="rounded-lg" />
      ) : null}

      {!canWriteInvoices ? (
        <AlertBanner
          tone="neutral"
          message={`Signed in as ${roleLabel}. Invoices are view-only for this role.`}
          className="rounded-lg bg-white"
        />
      ) : null}

      {/* Form */}
      {showForm && canWriteInvoices ? (
        <SurfaceCard>
          <ListHeader
            title={title}
            action={editing ? (
              <button
                type="button"
                onClick={cancelEdit}
                className="text-sm font-semibold text-slate-700 hover:text-slate-900 transition"
              >
                Cancel
              </button>
            ) : null}
          />

          <form onSubmit={onSubmit} className="p-5 space-y-4">
            {editing && !canEditInvoiceFields(editing.status) ? (
              <div className="text-sm bg-amber-50 text-amber-700 border border-amber-200 px-3 py-2 rounded-lg">
                This invoice is <span className="font-semibold">{editing.status}</span>. Only DRAFT invoices can be edited.
              </div>
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-slate-700 mb-1">Job</label>
                <input
                  list="invoice-job-options"
                  className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                  value={jobSearch}
                  onChange={(e) => handleJobSearchChange(e.target.value)}
                  placeholder="Search and select job..."
                  disabled={!!editing} // can't change job on edit (OneToOne)
                />
                <datalist id="invoice-job-options">
                  {filteredJobOptions.map((j) => (
                    <option key={j.id} value={jobOptionLabel(j)} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Currency</label>
                <input
                  className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={form.currency}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Invoice Number</label>
                <input
                  className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={form.invoice_number}
                  onChange={(e) => setForm((f) => ({ ...f, invoice_number: e.target.value }))}
                  required
                  disabled={!!editing && !canEditInvoiceFields(editing.status)}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Issued Date</label>
                <input
                  className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  type="date"
                  value={form.issued_date}
                  onChange={(e) => setForm((f) => ({ ...f, issued_date: e.target.value }))}
                  disabled={!!editing && !canEditInvoiceFields(editing.status)}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Due Date</label>
                <input
                  className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  type="date"
                  value={form.due_date}
                  onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
                  disabled={!!editing && !canEditInvoiceFields(editing.status)}
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Notes</label>
              <textarea
                className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[88px]"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                disabled={!!editing && !canEditInvoiceFields(editing.status)}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Invoice Amount</label>
                <input
                  className="w-full bg-white text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={form.invoice_amount}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      invoice_amount: formatAmountWithCommas(e.target.value),
                    }))
                  }
                  inputMode="decimal"
                  placeholder="e.g. 500,000"
                  required
                  disabled={!!editing && !canEditInvoiceFields(editing.status)}
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={saving || (!!editing && !canEditInvoiceFields(editing.status))}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-blue-700 transition disabled:opacity-60"
              >
                {saving ? "Saving..." : editing ? "Update Invoice" : "Create Invoice"}
              </button>

              {editing ? (
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="px-4 py-2 rounded-lg font-semibold bg-white border border-slate-200 hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        </SurfaceCard>
      ) : null}

      {/* List */}
      <SurfaceCard className="overflow-hidden">
        <ListHeader
          title="Invoices List"
          meta={showInvoiceList ? `${filteredInvoices.length} of ${invoices.length}` : `Hidden • ${invoices.length} total`}
        />

        {!showInvoiceList ? (
          <EmptyState message={'Invoice list is hidden. Click "Show Invoice List" to view entries.'} />
        ) : loading ? (
          <EmptyState message="Loading invoices..." />
        ) : invoices.length === 0 ? (
          <EmptyState message="No invoices yet." />
        ) : filteredInvoices.length === 0 ? (
          <EmptyState message={attentionFilter !== "all" ? "No invoices match this attention filter." : "No invoices match your search."} />
        ) : (
          <>
            <div className="space-y-2 p-3 sm:hidden">
              {paginatedInvoices.map((x) => {
                const isBusy = busyActionId === x.id
                return (
                  <div key={x.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{x.invoice_number}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{jobLabel(String(x.job))}</div>
                        <div className="text-xs text-slate-600 mt-1">{x.currency} {formatAmountWithCommas(pickInvoiceAmount(x)) || "—"}</div>
                      </div>
                      <span className={statusBadge(x.status)}>{x.status}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold">
                      {canWriteInvoices ? (
                        <>
                          <button type="button" onClick={() => startEdit(x)} className="text-blue-700 hover:text-blue-800">Edit</button>
                          <button type="button" onClick={() => onDelete(x)} className="text-slate-600 hover:text-red-700">Delete</button>
                        </>
                      ) : <span className="text-slate-600">View only</span>}
                      {isBusy ? <span className="text-xs text-slate-600">Working…</span> : null}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="hidden sm:block overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
              <table className="min-w-[720px] w-full text-xs sm:text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr className="border-b border-slate-200">
                    <th className="px-4 py-3 text-left font-semibold text-slate-900">Invoice</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-900">Job</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-900">Amount</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-900">Status</th>
                    <th className="px-4 py-3 text-right font-semibold text-slate-900">Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {paginatedInvoices.map((x) => {
                    const isBusy = busyActionId === x.id

                    return (
                      <tr key={x.id} className="border-b border-slate-100 hover:bg-white transition">
                        <td className="px-4 py-3 text-slate-900 font-semibold">{x.invoice_number}</td>
                        <td className="px-4 py-3 text-slate-700">{jobLabel(String(x.job))}</td>
                        <td className="px-4 py-3 text-slate-700">
                          <div className="text-sm font-semibold text-slate-900">
                            {x.currency} {formatAmountWithCommas(pickInvoiceAmount(x)) || "—"}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            Total Expenses: {formatAmountWithCommas(getExpenseTotalForInvoice(x))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={statusBadge(x.status)}>{x.status}</span>
                        </td>

                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-3">
                            {canWriteInvoices ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEdit(x)}
                                  className="text-blue-700 hover:text-blue-800 font-semibold"
                                >
                                  Edit
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onDelete(x)}
                                  className="text-slate-600 hover:text-red-700 font-semibold"
                                >
                                  Delete
                                </button>

                                <div className="hidden md:inline-flex items-center gap-2 ml-2">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runAction(x.id, () => refreshInvoiceTotals(x.id), "Totals refreshed.")}
                                    className="px-2 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60"
                                  >
                                    Refresh
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runAction(x.id, () => issueInvoice(x.id), "Invoice issued.")}
                                    className="px-2 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60"
                                  >
                                    Issue
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runAction(x.id, () => markInvoicePartial(x.id), "Marked partially paid.")}
                                    className="px-2 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60"
                                  >
                                    Partial
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runAction(x.id, () => markInvoicePaid(x.id), "Marked paid.")}
                                    className="px-2 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60"
                                  >
                                    Paid
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runAction(x.id, () => voidInvoice(x.id), "Invoice voided.")}
                                    className="px-2 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60"
                                  >
                                    Void
                                  </button>
                                </div>
                              </>
                            ) : <span className="text-slate-600">View only</span>}
                          </div>

                          {isBusy ? <div className="text-xs text-slate-600 mt-2">Working…</div> : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <PaginationControls
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={filteredInvoices.length}
              itemsPerPage={itemsPerPage}
              onPrevious={() => setCurrentPage((page) => Math.max(1, page - 1))}
              onNext={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
            />
          </>
        )}
      </SurfaceCard>
    </div>
  )
}