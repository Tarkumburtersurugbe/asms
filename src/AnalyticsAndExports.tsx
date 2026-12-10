import { useCallback, useEffect, useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import writeXlsxFile, { type Row } from "write-excel-file/browser";
import { readSheet } from "read-excel-file/browser";
import { Download, FileSpreadsheet, FileText, RefreshCw, Upload } from "lucide-react";
import { apiRequest } from "./auth";
import { PasswordInput } from "./PasswordInput";
import type { AllocationRecord, AnalyticsData, Application, Beneficiary, DistributionBatch, Farmer, InventoryItem, Programme, Supplier, WardMeta } from "./data";

function parseCsvText(text: string): Record<string, string>[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return lines.slice(1).map((line) => {
    const vals = parseLine(line);
    const get = (...keys: string[]) => {
      const idx = headers.findIndex((h) => keys.includes(h));
      return idx >= 0 ? (vals[idx] ?? "") : "";
    };
    return {
      name: get("name", "fullname", "farmername"),
      phone: get("phone", "phonenumber", "mobile"),
      email: get("email", "emailaddress"),
      ward: get("ward"),
      community: get("community", "village"),
      farmSize: get("farmsize", "size", "hectares", "sizehectares"),
      farmingType: get("farmingtype", "type"),
      crops: get("crops", "crop"),
      registrationSource: get("source", "registrationsource") || "assisted",
    };
  });
}

export function AnalyticsPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      setAnalytics(await apiRequest<AnalyticsData>("/api/admin/analytics"));
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to compute database analytics.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  if (loading || !analytics) {
    return <section className="panel"><div className="empty-state">Computing live database analytics...</div></section>;
  }

  const maxWardFarmers = Math.max(1, ...analytics.wardCoverage.map((w) => w.farmers));
  const maxCropCount = Math.max(1, ...analytics.cropDistribution.map((c) => c.count));

  return (
    <div className="ext-stack">
      <div className="demo-notice" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <span>
          Live database computation · Last refreshed: <strong>{new Date(analytics.refreshedAt).toLocaleString("en-NG")}</strong>
          {analytics.testRecordsExcluded > 0 ? ` · ${analytics.testRecordsExcluded} test record(s) excluded from official totals` : ""}
          {analytics.incompleteRecords > 0 ? ` · ${analytics.incompleteRecords} profile(s) pending verification or ward metadata` : ""}
        </span>
        <button type="button" className="text-button" onClick={() => void loadAnalytics()}><RefreshCw size={12} /> Refresh</button>
      </div>

      <div className="analytics-grid">
        <section className="panel">
          <div className="panel-header">
            <div><h2>Ward Coverage &amp; Mapped Hectares</h2><p>Official farmers and verified share by Ushongo LGA ward</p></div>
          </div>
          <div className="chart-body">
            {analytics.wardCoverage.length === 0 ? (
              <div className="empty-state">No official farmer records recorded yet.</div>
            ) : (
              analytics.wardCoverage.map((w) => (
                <div key={w.ward} className="bar-row">
                  <div className="bar-label">
                    <strong>{w.ward}</strong>
                    <span className="tabular-nums">{w.farmers} farmers ({w.verified} verified) · {w.hectares} ha</span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${Math.round((w.farmers / maxWardFarmers) * 100)}%` }} />
                    <div className="bar-fill-verified" style={{ width: `${Math.round((w.verified / maxWardFarmers) * 100)}%` }} />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div><h2>Crop Distribution &amp; Verification Breakdown</h2><p>Calculated directly from recorded farms and farmer profiles</p></div>
          </div>
          <div className="chart-body">
            {analytics.cropDistribution.length === 0 ? (
              <div className="empty-state">No crop records yet.</div>
            ) : (
              analytics.cropDistribution.map((c) => (
                <div key={c.crop} className="bar-row">
                  <div className="bar-label">
                    <strong style={{ textTransform: "capitalize" }}>{c.crop}</strong>
                    <span className="tabular-nums">{c.count} farm(s)</span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill alt" style={{ width: `${Math.round((c.count / maxCropCount) * 100)}%` }} />
                  </div>
                </div>
              ))
            )}
            <div className="verif-summary-strip">
              {analytics.verificationCounts.map((v) => (
                <div key={v.status} className="verif-chip">
                  <span>{v.status}</span>
                  <strong className="tabular-nums">{v.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <div className="analytics-grid">
        <section className="panel">
          <div className="panel-header">
            <div><h2>Programme Allocation vs. Physical Collection</h2><p>Approval counts and allocated vs. physically collected quantities</p></div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>PROGRAMME</th><th>APPLICATIONS</th><th>APPROVED</th><th>ALLOCATED QTY</th><th>COLLECTED QTY</th></tr>
              </thead>
              <tbody>
                {analytics.programmeDelivery.map((p) => (
                  <tr key={p.programme}>
                    <td><strong>{p.programme}</strong></td>
                    <td className="tabular-nums">{p.applications}</td>
                    <td className="tabular-nums">{p.approved}</td>
                    <td className="tabular-nums">{p.allocatedQty}</td>
                    <td className="tabular-nums">{p.collectedQty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div><h2>Stock &amp; Registration Summary</h2><p>Warehouse inventory reconciliation and intake trend</p></div>
          </div>
          <div className="chart-body">
            <div className="verif-summary-strip" style={{ marginTop: 0 }}>
              <div className="verif-chip"><span>Stock Received</span><strong className="tabular-nums">{analytics.inventoryTotals.received}</strong></div>
              <div className="verif-chip"><span>Allocated</span><strong className="tabular-nums">{analytics.inventoryTotals.allocated}</strong></div>
              <div className="verif-chip"><span>Issued</span><strong className="tabular-nums">{analytics.inventoryTotals.issued}</strong></div>
              <div className="verif-chip"><span>Available Balance</span><strong className="tabular-nums">{analytics.inventoryTotals.balance}</strong></div>
              <div className="verif-chip"><span>Low-Stock Items</span><strong className="tabular-nums">{analytics.inventoryTotals.lowStockItems}</strong></div>
            </div>
            {analytics.registrationTrends.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <strong style={{ fontSize: 11, color: "#4b5a50" }}>Farmer Registration Trend</strong>
                <div className="verif-summary-strip" style={{ marginTop: 8 }}>
                  {analytics.registrationTrends.map((t) => (
                    <div key={t.period} className="verif-chip"><span>{t.period}</span><strong className="tabular-nums">{t.count}</strong></div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function EnhancedReportsPanel({
  farmers,
  programmes,
  applications,
  beneficiaries,
  batches,
  wards,
  onToast,
  onCsvExport,
}: {
  farmers: Farmer[];
  programmes: Programme[];
  applications: Application[];
  beneficiaries: Beneficiary[];
  batches: DistributionBatch[];
  wards: WardMeta[];
  onToast: (msg: string) => void;
  onCsvExport: (kind: "farmers" | "applications" | "beneficiaries" | "batches" | "budgets" | "audit") => void;
}) {
  const [wardFilter, setWardFilter] = useState("All");
  const [programmeFilter, setProgrammeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [cropFilter, setCropFilter] = useState("");
  const [allocations, setAllocations] = useState<AllocationRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  useEffect(() => {
    void Promise.all([
      apiRequest<{ allocations: AllocationRecord[] }>("/api/admin/allocations").then((r) => setAllocations(r.allocations)).catch(() => {}),
      apiRequest<{ items: InventoryItem[] }>("/api/admin/inventory").then((r) => setInventory(r.items)).catch(() => {}),
      apiRequest<{ suppliers: Supplier[] }>("/api/admin/suppliers").then((r) => setSuppliers(r.suppliers)).catch(() => {}),
    ]);
  }, []);

  const filteredFarmers = farmers.filter((f) => {
    if (f.isTestRecord) return false;
    if (wardFilter !== "All" && (f.ward || "Lessel") !== wardFilter) return false;
    if (statusFilter !== "All" && f.verification !== statusFilter) return false;
    if (cropFilter.trim() && !(f.crops || []).some((c) => c.toLowerCase().includes(cropFilter.trim().toLowerCase()))) return false;
    return true;
  });

  const filteredApps = applications.filter((a) => {
    if (programmeFilter !== "All" && a.programme !== programmeFilter) return false;
    return true;
  });

  const exportFarmersExcel = async () => {
    const headerRow: Row = [
      { value: "Farmer ID", fontWeight: "bold" },
      { value: "Full Name", fontWeight: "bold" },
      { value: "Ward", fontWeight: "bold" },
      { value: "Community", fontWeight: "bold" },
      { value: "Phone", fontWeight: "bold" },
      { value: "Farm Size (ha)", fontWeight: "bold" },
      { value: "Crops", fontWeight: "bold" },
      { value: "Source", fontWeight: "bold" },
      { value: "Verification", fontWeight: "bold" },
      { value: "Joined", fontWeight: "bold" },
    ];
    const dataRows: Row[] = filteredFarmers.map((f) => [
      { value: f.id },
      { value: f.name },
      { value: f.ward || "" },
      { value: f.community },
      { value: f.phone },
      { value: Number(f.farmSize || 0), type: Number },
      { value: (f.crops || []).join(", ") },
      { value: f.registrationSource || "self-registration" },
      { value: f.verification },
      { value: f.joined },
    ]);
    await writeXlsxFile([headerRow, ...dataRows], { sheet: "Farmers" }).toFile(`asms-ushongo-farmers-${wardFilter.toLowerCase()}.xlsx`);
    onToast("Exported filtered farmer registry to Excel (.xlsx).");
  };

  const exportOperationsExcel = async () => {
    const header: Row = [
      { value: "Allocation ID", fontWeight: "bold" },
      { value: "Farmer ID", fontWeight: "bold" },
      { value: "Farmer", fontWeight: "bold" },
      { value: "Programme", fontWeight: "bold" },
      { value: "Item", fontWeight: "bold" },
      { value: "Allocated Qty", fontWeight: "bold" },
      { value: "Unit", fontWeight: "bold" },
      { value: "Status", fontWeight: "bold" },
      { value: "Distribution Point", fontWeight: "bold" },
    ];
    const rows: Row[] = allocations.map((a) => [
      { value: a.id },
      { value: a.farmerId },
      { value: a.farmerName },
      { value: a.programme },
      { value: a.itemName },
      { value: Number(a.allocatedQuantity), type: Number },
      { value: a.unit },
      { value: a.status },
      { value: a.distributionPoint },
    ]);
    await writeXlsxFile([header, ...rows], { sheet: "Allocations" }).toFile("asms-ushongo-allocations-collections.xlsx");
    onToast("Exported allocations and collection status to Excel (.xlsx).");
  };

  const exportPdfReport = () => {
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text("ASMS Ushongo LGA — Official Operations & Registry Report", 14, 16);
    doc.setFontSize(9);
    doc.text(
      `Generated: ${new Date().toLocaleString("en-NG")} · Ward Filter: ${wardFilter} · Programme: ${programmeFilter} · Excludes test records`,
      14,
      23,
    );

    autoTable(doc, {
      startY: 28,
      head: [["Farmer ID", "Full Name", "Ward", "Community", "Hectares", "Crops", "Status", "Joined"]],
      body: filteredFarmers.map((f) => [
        f.id,
        f.name,
        f.ward || "—",
        f.community,
        String(f.farmSize ?? "—"),
        (f.crops || []).join(", "),
        f.verification,
        f.joined,
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [35, 123, 75] },
    });

    const nextY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 80;
    autoTable(doc, {
      startY: nextY + 10,
      head: [["App Ref", "Farmer", "Programme", "Stage", "Submitted"]],
      body: filteredApps.map((a) => [a.reference, a.farmer, a.programme, a.stage, a.submitted]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [21, 60, 43] },
    });

    doc.save(`asms-ushongo-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    onToast("Downloaded PDF report.");
  };

  return (
    <div className="ext-stack">
      <section className="panel">
        <div className="list-toolbar">
          <div>
            <h2>Filtered Monitoring &amp; Official Exports</h2>
            <p>PDF, Excel (.xlsx), and CSV exports computed from database records (test records excluded)</p>
          </div>
          <div className="ext-toolbar-actions">
            <select value={wardFilter} onChange={(e) => setWardFilter(e.target.value)}>
              <option value="All">All Wards</option>
              {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
            </select>
            <select value={programmeFilter} onChange={(e) => setProgrammeFilter(e.target.value)}>
              <option value="All">All Programmes</option>
              {programmes.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="All">All Verification Statuses</option>
              <option value="Verified">Verified</option>
              <option value="Pending verification">Pending verification</option>
              <option value="Not verified">Not verified</option>
              <option value="Rejected">Rejected</option>
              <option value="Suspended">Suspended</option>
            </select>
            <input
              className="inline-filter-input"
              value={cropFilter}
              onChange={(e) => setCropFilter(e.target.value)}
              placeholder="Filter by crop..."
            />
          </div>
        </div>

        <div className="reports-grid" style={{ padding: 18 }}>
          <div className="report-card">
            <h3>Filtered Farmer Registry Report</h3>
            <p>{filteredFarmers.length} official farmer record(s) matching current ward/crop/status filters.</p>
            <div className="export-btn-row">
              <button type="button" className="button button-primary" onClick={exportPdfReport}><FileText size={14} /> Export PDF</button>
              <button type="button" className="button button-secondary" onClick={() => void exportFarmersExcel()}><FileSpreadsheet size={14} /> Excel (.xlsx)</button>
              <button type="button" className="button button-secondary" onClick={() => onCsvExport("farmers")}><Download size={14} /> CSV</button>
            </div>
          </div>

          <div className="report-card">
            <h3>Allocations, Collections &amp; Inventory</h3>
            <p>{allocations.length} allocation(s), {inventory.length} stock item(s), {suppliers.length} supplier(s), {batches.length} batch(es).</p>
            <div className="export-btn-row">
              <button type="button" className="button button-secondary" onClick={() => void exportOperationsExcel()}><FileSpreadsheet size={14} /> Allocations (.xlsx)</button>
              <button type="button" className="button button-secondary" onClick={() => onCsvExport("beneficiaries")}><Download size={14} /> Beneficiaries CSV</button>
              <button type="button" className="button button-secondary" onClick={() => onCsvExport("batches")}><Download size={14} /> Batches CSV</button>
            </div>
          </div>

          <div className="report-card">
            <h3>Applications, Budgets &amp; Audit Trail</h3>
            <p>{filteredApps.length} application(s) and {beneficiaries.length} beneficiary entitlement(s) tracked with immutable audit trail.</p>
            <div className="export-btn-row">
              <button type="button" className="button button-secondary" onClick={() => onCsvExport("applications")}><Download size={14} /> Applications CSV</button>
              <button type="button" className="button button-secondary" onClick={() => onCsvExport("budgets")}><Download size={14} /> Budgets CSV</button>
              <button type="button" className="button button-secondary" onClick={() => onCsvExport("audit")}><Download size={14} /> Audit CSV</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

type PreviewRow = {
  rowNumber: number;
  name: string;
  phone: string;
  email: string;
  ward: string;
  community: string;
  farmSize: number;
  farmingType: string;
  crops: string[];
  registrationSource: string;
  valid: boolean;
  errors: string[];
  warnings: string[];
};

export function FarmerImportModal({
  onClose,
  onImported,
  onToast,
}: {
  onClose: () => void;
  onImported: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [summary, setSummary] = useState<{ totalRows: number; validCount: number; invalidCount: number; warningCount: number } | null>(null);
  const [initialPassword, setInitialPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      let rows: Record<string, string>[] = [];
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const sheet = await readSheet(file);
        if (sheet.length < 2) throw new Error("Spreadsheet must contain a header row and at least one farmer row.");
        const headers = sheet[0].map((h) => String(h ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""));
        rows = sheet.slice(1).map((cells) => {
          const get = (...keys: string[]) => {
            const idx = headers.findIndex((h) => keys.includes(h));
            return idx >= 0 ? String(cells[idx] ?? "").trim() : "";
          };
          return {
            name: get("name", "fullname", "farmername"),
            phone: get("phone", "phonenumber", "mobile"),
            email: get("email", "emailaddress"),
            ward: get("ward"),
            community: get("community", "village"),
            farmSize: get("farmsize", "size", "hectares", "sizehectares"),
            farmingType: get("farmingtype", "type") || "Crop farming",
            crops: get("crops", "crop"),
            registrationSource: get("source", "registrationsource") || "assisted",
          };
        });
      } else {
        rows = parseCsvText(await file.text());
      }
      if (rows.length === 0) throw new Error("No valid rows detected in file.");
      const res = await apiRequest<{
        totalRows: number;
        validCount: number;
        invalidCount: number;
        warningCount: number;
        preview: PreviewRow[];
      }>("/api/admin/farmers/import/preview", {
        method: "POST",
        body: JSON.stringify({ rows }),
      });
      setPreview(res.preview);
      setSummary({
        totalRows: res.totalRows,
        validCount: res.validCount,
        invalidCount: res.invalidCount,
        warningCount: res.warningCount,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse import file.");
    } finally {
      setBusy(false);
    }
  };

  const commitImport = async () => {
    if (!summary || summary.validCount === 0) return;
    if (initialPassword.length < 6 || initialPassword.length > 8) {
      setError("Enter a 6–8 character temporary password for imported farmer accounts.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const validRows = preview.filter((r) => r.valid);
      const res = await apiRequest<{ importedCount: number; skippedCount: number }>("/api/admin/farmers/import/commit", {
        method: "POST",
        body: JSON.stringify({ rows: validRows, initialPassword }),
      });
      onToast(`Imported ${res.importedCount} farmer profile(s) (${res.skippedCount} skipped).`);
      await onImported();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to commit import.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <div className="modal-icon"><Upload size={18} /></div>
            <h2>Controlled CSV / Excel Farmer Import</h2>
            <p>Expected columns: name, phone, ward, community, farmSize, farmingType, crops, email (optional)</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose}>×</button>
        </div>

        <div className="modal-form">
          <label>
            Select .csv or .xlsx file
            <input type="file" accept=".csv,.xlsx" onChange={(e) => void handleFile(e.target.files?.[0] ?? null)} />
          </label>

          {summary && (
            <div className="demo-notice">
              <span>
                Parsed <strong>{summary.totalRows}</strong> row(s): <strong>{summary.validCount}</strong> valid ·{" "}
                <strong>{summary.invalidCount}</strong> invalid · <strong>{summary.warningCount}</strong> potential duplicate warnings
              </span>
            </div>
          )}

          {preview.length > 0 && (
            <>
              <div className="table-scroll" style={{ maxHeight: 260 }}>
                <table>
                  <thead>
                    <tr><th>#</th><th>NAME</th><th>PHONE</th><th>WARD / COMMUNITY</th><th>SIZE</th><th>STATUS</th></tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 50).map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="tabular-nums">{r.rowNumber}</td>
                        <td>{r.name || "—"}</td>
                        <td className="tabular-nums">{r.phone || "—"}</td>
                        <td>{r.ward} · {r.community}</td>
                        <td className="tabular-nums">{r.farmSize} ha</td>
                        <td>
                          {r.valid ? (r.warnings.length ? `Warning: ${r.warnings.join("; ")}` : "Ready") : `Error: ${r.errors.join("; ")}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <label>
                Temporary Farmer Password (6–8 chars, required change on first sign-in)
                <PasswordInput
                  minLength={6}
                  maxLength={8}
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                  placeholder="6 to 8 characters"
                />
              </label>
            </>
          )}

          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="button button-primary"
              disabled={busy || !summary || summary.validCount === 0}
              onClick={() => void commitImport()}
            >
              {busy ? "Importing..." : `Import ${summary?.validCount ?? 0} Valid Row(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
