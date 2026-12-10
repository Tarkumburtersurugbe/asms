import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, MessageSquare, Package, Plus, RefreshCw, Send, ShieldCheck, ShoppingBag, Users, X } from "lucide-react";
import { apiRequest } from "./auth";
import type {
  AllocationRecord,
  Beneficiary,
  CollectionRecord,
  Cooperative,
  DuplicateCandidate,
  Farmer,
  FarmRecord,
  FieldOfficer,
  FieldVisit,
  InventoryItem,
  InventoryMovement,
  MarketplaceInquiry,
  MarketplaceListing,
  NotificationDelivery,
  Supplier,
  VerificationStatus,
  WardMeta,
} from "./data";

// ─── 1. COMPLETE FARMER PROFILE DRAWER / MODAL ────────────────────────────────
type FarmerDetailPayload = {
  farmer: Farmer;
  verifications: {
    id: string;
    verificationType: string;
    status: string;
    note?: string;
    evidenceRef?: string;
    cooperativeConfirmation?: string;
    officerEmail?: string;
    createdAt: string;
  }[];
  farms: FarmRecord[];
  applications: { reference: string; programme: string; stage: string; submitted: string; decision_reason?: string }[];
  beneficiaries: { id: string; programme: string; entitlement: string; distribution: string; approved: string }[];
  allocations: { id: string; item_name: string; allocated_quantity: number; unit: string; status: string; distribution_point: string }[];
  collections: CollectionRecord[];
  fieldVisits: FieldVisit[];
  duplicates: DuplicateCandidate[];
};

export function FarmerDetailModal({
  farmerId,
  wards,
  cooperatives,
  isAdmin,
  onClose,
  onUpdated,
  onToast,
}: {
  farmerId: string;
  wards: WardMeta[];
  cooperatives: Cooperative[];
  isAdmin: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<FarmerDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    ward: "Lessel",
    community: "",
    farmLocation: "",
    farmSize: "1",
    farmingType: "Crop farming",
    crops: "",
    registrationSource: "self-registration",
    cooperativeId: "",
    isTestRecord: false,
  });
  const [verForm, setVerForm] = useState({
    verification: "Verified" as VerificationStatus,
    verificationType: "Officer field verification",
    evidenceRef: "",
    cooperativeConfirmation: "",
    note: "",
  });

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<FarmerDetailPayload>(`/api/admin/farmers/${encodeURIComponent(farmerId)}/detail`);
      setDetail(res);
      setForm({
        name: res.farmer.name,
        phone: res.farmer.phone,
        ward: res.farmer.ward || "Lessel",
        community: res.farmer.community,
        farmLocation: res.farmer.farmLocation || res.farmer.community,
        farmSize: String(res.farmer.farmSize || 1),
        farmingType: res.farmer.farmingType || "Crop farming",
        crops: (res.farmer.crops || []).join(", "),
        registrationSource: res.farmer.registrationSource || "self-registration",
        cooperativeId: res.farmer.cooperativeId || "",
        isTestRecord: Boolean(res.farmer.isTestRecord),
      });
      setVerForm((v) => ({ ...v, verification: res.farmer.verification }));
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load farmer profile.");
    } finally {
      setLoading(false);
    }
  }, [farmerId, onToast]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/admin/farmers/${encodeURIComponent(farmerId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...form,
          farmSize: Number(form.farmSize),
          cooperativeId: form.cooperativeId || null,
        }),
      });
      onToast("Farmer profile updated.");
      setEditing(false);
      await Promise.all([loadDetail(), onUpdated()]);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to update farmer profile.");
    }
  };

  const submitVerification = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/admin/farmers/${encodeURIComponent(farmerId)}/verification`, {
        method: "PATCH",
        body: JSON.stringify(verForm),
      });
      onToast(`Verification recorded as ${verForm.verification}.`);
      await Promise.all([loadDetail(), onUpdated()]);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to record verification.");
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <div className="modal-icon"><Users size={18} /></div>
            <h2>{detail ? `${detail.farmer.name} · ${detail.farmer.id}` : `Farmer Profile · ${farmerId}`}</h2>
            <p>{detail ? `${detail.farmer.ward} Ward · ${detail.farmer.community} · Joined ${detail.farmer.joined}` : "Loading full record..."}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>

        {loading || !detail ? (
          <div className="empty-state">Loading full farmer dossier...</div>
        ) : (
          <div className="dossier-stack">
            <div className="dossier-summary-grid">
              <div><small>Verification Status</small><strong>{detail.farmer.verification}</strong></div>
              <div><small>Registration Source</small><strong>{detail.farmer.registrationSource || "self-registration"}</strong></div>
              <div><small>Cooperative</small><strong>{detail.farmer.cooperativeName || "Independent"}</strong></div>
              <div><small>Record Classification</small><strong>{detail.farmer.isTestRecord ? "Test / Demo (Excluded)" : "Official Registry"}</strong></div>
            </div>

            <div className="dossier-actions-row">
              <button type="button" className="button button-secondary" onClick={() => setEditing((v) => !v)}>
                {editing ? "Close Profile Editor" : "Edit Farmer Details"}
              </button>
              {detail.farmer.updatedAt && (
                <span className="sub">Last updated {new Date(detail.farmer.updatedAt).toLocaleString("en-NG")} by {detail.farmer.updatedBy || "system"}</span>
              )}
            </div>

            {editing && (
              <form className="modal-form dossier-box" onSubmit={saveEdit}>
                <h3>Update Farmer Profile</h3>
                <div className="modal-row">
                  <label>Full Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                  <label>Phone<input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
                </div>
                <div className="modal-row">
                  <label>Ward
                    <select value={form.ward} onChange={(e) => setForm({ ...form, ward: e.target.value })}>
                      {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
                    </select>
                  </label>
                  <label>Community<input required value={form.community} onChange={(e) => setForm({ ...form, community: e.target.value })} /></label>
                </div>
                <div className="modal-row">
                  <label>Registration Source
                    <select value={form.registrationSource} onChange={(e) => setForm({ ...form, registrationSource: e.target.value })}>
                      <option value="self-registration">self-registration</option>
                      <option value="assisted">assisted</option>
                      <option value="field_officer">field_officer</option>
                      <option value="cooperative_referral">cooperative_referral</option>
                    </select>
                  </label>
                  <label>Cooperative
                    <select value={form.cooperativeId} onChange={(e) => setForm({ ...form, cooperativeId: e.target.value })}>
                      <option value="">None / Independent</option>
                      {cooperatives.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.ward})</option>)}
                    </select>
                  </label>
                </div>
                <div className="modal-row">
                  <label>Primary Farm Size (ha)<input type="number" step="0.1" min="0.1" value={form.farmSize} onChange={(e) => setForm({ ...form, farmSize: e.target.value })} /></label>
                  <label>Crops<input value={form.crops} onChange={(e) => setForm({ ...form, crops: e.target.value })} /></label>
                </div>
                {isAdmin && (
                  <label className="checkbox-row">
                    <input type="checkbox" checked={form.isTestRecord} onChange={(e) => setForm({ ...form, isTestRecord: e.target.checked })} />
                    <span>Mark as test/demo record (excludes from official dashboard statistics)</span>
                  </label>
                )}
                <div className="modal-actions">
                  <button type="submit" className="button button-primary">Save Changes</button>
                </div>
              </form>
            )}

            <form className="modal-form dossier-box" onSubmit={submitVerification}>
              <h3>Record Verification Decision</h3>
              <div className="modal-row">
                <label>New Status
                  <select value={verForm.verification} onChange={(e) => setVerForm({ ...verForm, verification: e.target.value as VerificationStatus })}>
                    <option value="Not verified">Not verified</option>
                    <option value="Pending verification">Pending verification</option>
                    <option value="Partially verified">Partially verified</option>
                    <option value="Verified">Verified</option>
                    <option value="Rejected">Rejected</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                </label>
                <label>Verification Method
                  <select value={verForm.verificationType} onChange={(e) => setVerForm({ ...verForm, verificationType: e.target.value })}>
                    <option>Officer field verification</option>
                    <option>Cooperative / community confirmation</option>
                    <option>Manual officer review</option>
                    <option>Compliance suspension / audit</option>
                  </select>
                </label>
              </div>
              <div className="modal-row">
                <label>Evidence Reference (optional)<input value={verForm.evidenceRef} onChange={(e) => setVerForm({ ...verForm, evidenceRef: e.target.value })} placeholder="Field form #, GPS tag, or ward register ref" /></label>
                <label>Cooperative / Community Attestation<input value={verForm.cooperativeConfirmation} onChange={(e) => setVerForm({ ...verForm, cooperativeConfirmation: e.target.value })} placeholder="Leader or ward head confirming farmer" /></label>
              </div>
              <label>Review Reason / Notes<input value={verForm.note} onChange={(e) => setVerForm({ ...verForm, note: e.target.value })} placeholder="Document verification basis or rejection/suspension reason" /></label>
              <div className="modal-actions">
                <button type="submit" className="button button-primary">Record Verification Outcome</button>
              </div>
            </form>

            <div className="dossier-columns">
              <div className="dossier-box">
                <h3>Verification History ({detail.verifications.length})</h3>
                {detail.verifications.length === 0 ? <p className="sub">No verification events logged yet.</p> : (
                  <ul className="dossier-list">
                    {detail.verifications.map((v) => (
                      <li key={v.id}>
                        <strong>{v.status} · {v.verificationType}</strong>
                        <small>{v.createdAt} · {v.officerEmail || "Officer"}</small>
                        {v.cooperativeConfirmation && <small>Attestation: {v.cooperativeConfirmation}</small>}
                        {v.evidenceRef && <small>Evidence: {v.evidenceRef}</small>}
                        {v.note && <small>Note: {v.note}</small>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="dossier-box">
                <h3>Farm Parcels ({detail.farms.length})</h3>
                {detail.farms.length === 0 ? <p className="sub">No farm parcels recorded.</p> : (
                  <ul className="dossier-list">
                    {detail.farms.map((f) => (
                      <li key={f.id}>
                        <strong>{f.name} ({f.sizeHectares} ha)</strong>
                        <small>{f.ward} · {f.community} · {f.farmingType}</small>
                        <small>Crops: {(f.crops || []).join(", ")} · {f.season}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="dossier-columns">
              <div className="dossier-box">
                <h3>Applications &amp; Allocations ({detail.applications.length} / {detail.allocations.length})</h3>
                {detail.applications.length === 0 && detail.allocations.length === 0 ? <p className="sub">No subsidy applications or allocations yet.</p> : (
                  <ul className="dossier-list">
                    {detail.applications.map((a) => (
                      <li key={a.reference}>
                        <strong>{a.reference} · {a.programme}</strong>
                        <small>Stage: {a.stage} · {a.submitted}{a.decision_reason ? ` · ${a.decision_reason}` : ""}</small>
                      </li>
                    ))}
                    {detail.allocations.map((al) => (
                      <li key={al.id}>
                        <strong>Allocation {al.id}: {al.allocated_quantity} {al.unit} {al.item_name}</strong>
                        <small>Status: {al.status} · Point: {al.distribution_point}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="dossier-box">
                <h3>Physical Collections &amp; Field Visits ({detail.collections.length} / {detail.fieldVisits.length})</h3>
                {detail.collections.length === 0 && detail.fieldVisits.length === 0 ? <p className="sub">No collection receipts or field visits logged yet.</p> : (
                  <ul className="dossier-list">
                    {detail.collections.map((c) => (
                      <li key={c.id}>
                        <strong>Receipt {c.receipt_reference} ({c.status})</strong>
                        <small>{c.collected_quantity} {c.unit} · {c.confirmation_method}</small>
                      </li>
                    ))}
                    {detail.fieldVisits.map((fv) => (
                      <li key={fv.id}>
                        <strong>{fv.visit_type} · {fv.visited_at}</strong>
                        <small>{fv.outcome} ({fv.officer_name || "Field Officer"})</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 2. DUPLICATE REVIEW QUEUE ────────────────────────────────────────────────
export function DuplicateQueuePanel({
  isAdmin,
  onResolved,
  onToast,
}: {
  isAdmin: boolean;
  onResolved: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ duplicates: DuplicateCandidate[] }>("/api/admin/duplicates");
      setDuplicates(res.duplicates);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load duplicate queue.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (id: string, status: "Confirmed Separate" | "Merged" | "Dismissed") => {
    try {
      await apiRequest(`/api/admin/duplicates/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      onToast(`Duplicate candidate marked: ${status}.`);
      await Promise.all([load(), onResolved()]);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Action failed.");
    }
  };

  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <div className="panel-header">
        <div>
          <h2>Potential Duplicate Profiles Queue ({duplicates.filter((d) => d.status === "Pending Review").length} pending)</h2>
          <p>Flagged automatically on matching phone digits or similar name in ward — human review required before merging</p>
        </div>
        <button type="button" className="text-button" onClick={() => void load()}><RefreshCw size={12} /> Refresh</button>
      </div>
      <div className="table-scroll">
        {loading ? (
          <div className="empty-state">Checking duplicate queue...</div>
        ) : duplicates.length === 0 ? (
          <div className="empty-state">No potential duplicate farmer profiles flagged.</div>
        ) : (
          <table>
            <thead>
              <tr><th>PROFILE A</th><th>PROFILE B</th><th>MATCH REASON</th><th>STATUS</th><th>HUMAN REVIEW</th></tr>
            </thead>
            <tbody>
              {duplicates.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.farmerName}</strong><div className="sub">{d.farmerId} · {d.farmerPhone} · {d.farmerWard || d.farmerCommunity}</div></td>
                  <td><strong>{d.matchedName}</strong><div className="sub">{d.matchedFarmerId} · {d.matchedPhone} · {d.matchedWard || d.matchedCommunity}</div></td>
                  <td>{d.matchReason}<div className="sub">Confidence: {d.confidence}</div></td>
                  <td>{d.status}{d.reviewedBy ? <div className="sub">By {d.reviewedBy}</div> : null}</td>
                  <td>
                    {d.status === "Pending Review" ? (
                      <div className="row-actions">
                        <button type="button" className="action-chip" onClick={() => void resolve(d.id, "Confirmed Separate")}>Separate People</button>
                        <button type="button" className="action-chip" onClick={() => void resolve(d.id, "Dismissed")}>Dismiss</button>
                        {isAdmin && (
                          <button type="button" className="action-chip danger" onClick={() => void resolve(d.id, "Merged")}>Merge (Suspend B)</button>
                        )}
                      </div>
                    ) : "Reviewed"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

// ─── 3. COOPERATIVES, FIELD OFFICERS & FIELD VISITS ───────────────────────────
export function CooperativesAndOfficersPanel({
  farmers,
  wards,
  isAdmin,
  onToast,
}: {
  farmers: Farmer[];
  wards: WardMeta[];
  isAdmin: boolean;
  onToast: (msg: string) => void;
}) {
  const [cooperatives, setCooperatives] = useState<Cooperative[]>([]);
  const [officers, setOfficers] = useState<FieldOfficer[]>([]);
  const [visits, setVisits] = useState<FieldVisit[]>([]);
  const [coopForm, setCoopForm] = useState({ name: "", ward: "Lessel", community: "", leaderName: "", leaderPhone: "", memberCount: "10" });
  const [officerForm, setOfficerForm] = useState({ name: "", email: "", phone: "", ward: "Lessel" });
  const [visitForm, setVisitForm] = useState({ officerId: "", farmerId: farmers[0]?.id || "", visitType: "Verification inspection", outcome: "", followUpAction: "" });
  const [busyCoop, setBusyCoop] = useState(false);
  const [busyOfficer, setBusyOfficer] = useState(false);
  const [busyVisit, setBusyVisit] = useState(false);
  const [coopError, setCoopError] = useState("");
  const [officerError, setOfficerError] = useState("");
  const [visitError, setVisitError] = useState("");

  const loadAll = useCallback(async () => {
    try {
      const [c, o, v] = await Promise.all([
        apiRequest<{ cooperatives: Cooperative[] }>("/api/admin/cooperatives"),
        apiRequest<{ officers: FieldOfficer[] }>("/api/admin/field-officers"),
        apiRequest<{ visits: FieldVisit[] }>("/api/admin/field-visits"),
      ]);
      setCooperatives(c.cooperatives);
      setOfficers(o.officers);
      setVisits(v.visits);
      if (!visitForm.officerId && o.officers[0]?.id) {
        setVisitForm((prev) => ({ ...prev, officerId: o.officers[0].id }));
      }
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load cooperatives and field officers.");
    }
  }, [onToast, visitForm.officerId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const createCoop = async (e: FormEvent) => {
    e.preventDefault();
    if (busyCoop) return;
    setCoopError("");
    setBusyCoop(true);
    try {
      await apiRequest("/api/admin/cooperatives", {
        method: "POST",
        body: JSON.stringify({ ...coopForm, memberCount: Number(coopForm.memberCount) }),
      });
      onToast("Cooperative registered.");
      setCoopForm({ name: "", ward: "Lessel", community: "", leaderName: "", leaderPhone: "", memberCount: "10" });
      await loadAll();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to register cooperative.";
      setCoopError(msg);
      onToast(msg);
    } finally {
      setBusyCoop(false);
    }
  };

  const createOfficer = async (e: FormEvent) => {
    e.preventDefault();
    if (busyOfficer) return;
    setOfficerError("");
    setBusyOfficer(true);
    try {
      await apiRequest("/api/admin/field-officers", {
        method: "POST",
        body: JSON.stringify({
          name: officerForm.name,
          email: officerForm.email,
          phone: officerForm.phone,
          assignedWards: [officerForm.ward],
        }),
      });
      onToast("Field officer profile and ward assignment saved.");
      setOfficerForm({ name: "", email: "", phone: "", ward: "Lessel" });
      await loadAll();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to save field officer.";
      setOfficerError(msg);
      onToast(msg);
    } finally {
      setBusyOfficer(false);
    }
  };

  const createVisit = async (e: FormEvent) => {
    e.preventDefault();
    if (busyVisit) return;
    setVisitError("");
    setBusyVisit(true);
    try {
      await apiRequest("/api/admin/field-visits", {
        method: "POST",
        body: JSON.stringify(visitForm),
      });
      onToast("Field visit outcome recorded.");
      setVisitForm((prev) => ({ ...prev, outcome: "", followUpAction: "" }));
      await loadAll();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to log field visit.";
      setVisitError(msg);
      onToast(msg);
    } finally {
      setBusyVisit(false);
    }
  };

  return (
    <div className="ext-stack">
      <div className="analytics-grid">
        <section className="panel">
          <div className="panel-header"><div><h2>Registered Cooperatives ({cooperatives.length})</h2><p>Farmer groups and authorised leaders across Ushongo wards</p></div></div>
          <form className="inline-panel-form" onSubmit={createCoop}>
            <input required value={coopForm.name} onChange={(e) => setCoopForm({ ...coopForm, name: e.target.value })} placeholder="Cooperative name" />
            <select value={coopForm.ward} onChange={(e) => setCoopForm({ ...coopForm, ward: e.target.value })}>
              {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
            </select>
            <input required value={coopForm.community} onChange={(e) => setCoopForm({ ...coopForm, community: e.target.value })} placeholder="Community" />
            <input required value={coopForm.leaderName} onChange={(e) => setCoopForm({ ...coopForm, leaderName: e.target.value })} placeholder="Leader name" />
            <input value={coopForm.leaderPhone} onChange={(e) => setCoopForm({ ...coopForm, leaderPhone: e.target.value })} placeholder="Leader phone" />
            <button type="submit" className="button button-primary" disabled={busyCoop}><Plus size={13} /> {busyCoop ? "Saving..." : "Register Coop"}</button>
          </form>
          {coopError && <div className="auth-error" role="alert" style={{ margin: "10px 18px 0" }}>{coopError}</div>}
          <div className="table-scroll">
            <table>
              <thead><tr><th>CODE</th><th>COOPERATIVE</th><th>WARD</th><th>LEADER</th><th>MEMBERS</th><th>STATUS</th></tr></thead>
              <tbody>
                {cooperatives.length === 0 ? <tr><td colSpan={6}><div className="empty-state">No cooperatives registered yet.</div></td></tr> : cooperatives.map((c) => (
                  <tr key={c.id}>
                    <td className="tabular-nums">{c.code}</td>
                    <td><strong>{c.name}</strong><div className="sub">{c.community}</div></td>
                    <td>{c.ward}</td>
                    <td>{c.leaderName}<div className="sub">{c.leaderPhone || "—"}</div></td>
                    <td className="tabular-nums">{c.memberCount}</td>
                    <td>{c.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header"><div><h2>Field Officers &amp; Ward Assignments ({officers.length})</h2><p>Ward-scoped officer profiles restricting access outside assigned wards</p></div></div>
          {isAdmin && (
            <form className="inline-panel-form" onSubmit={createOfficer}>
              <input required value={officerForm.name} onChange={(e) => setOfficerForm({ ...officerForm, name: e.target.value })} placeholder="Officer full name" />
              <input type="email" required value={officerForm.email} onChange={(e) => setOfficerForm({ ...officerForm, email: e.target.value })} placeholder="Staff login email" />
              <input value={officerForm.phone} onChange={(e) => setOfficerForm({ ...officerForm, phone: e.target.value })} placeholder="Phone" />
              <select value={officerForm.ward} onChange={(e) => setOfficerForm({ ...officerForm, ward: e.target.value })}>
                {wards.map((w) => <option key={w.code} value={w.name}>Assigned: {w.name}</option>)}
              </select>
              <button type="submit" className="button button-primary" disabled={busyOfficer}><Plus size={13} /> {busyOfficer ? "Saving..." : "Assign Officer"}</button>
            </form>
          )}
          {officerError && <div className="auth-error" role="alert" style={{ margin: "10px 18px 0" }}>{officerError}</div>}
          <div className="table-scroll">
            <table>
              <thead><tr><th>OFFICER</th><th>ASSIGNED WARDS</th><th>STATUS</th></tr></thead>
              <tbody>
                {officers.length === 0 ? <tr><td colSpan={3}><div className="empty-state">No ward-scoped field officers configured yet.</div></td></tr> : officers.map((o) => (
                  <tr key={o.id}>
                    <td><strong>{o.name}</strong><div className="sub">{o.email} {o.phone ? `· ${o.phone}` : ""}</div></td>
                    <td>{o.assignedWards.join(", ") || "All Wards"}</td>
                    <td>{o.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-header"><div><h2>Field Inspection Visits ({visits.length})</h2><p>Record verification inspections, farm checks, and follow-up actions</p></div></div>
        <form className="inline-panel-form" onSubmit={createVisit}>
          <select required value={visitForm.officerId} onChange={(e) => setVisitForm({ ...visitForm, officerId: e.target.value })}>
            <option value="">Select Field Officer</option>
            {officers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <select required value={visitForm.farmerId} onChange={(e) => setVisitForm({ ...visitForm, farmerId: e.target.value })}>
            <option value="">Select Farmer</option>
            {farmers.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.ward || f.community})</option>)}
          </select>
          <input required value={visitForm.outcome} onChange={(e) => setVisitForm({ ...visitForm, outcome: e.target.value })} placeholder="Visit outcome" />
          <input value={visitForm.followUpAction} onChange={(e) => setVisitForm({ ...visitForm, followUpAction: e.target.value })} placeholder="Follow-up action (optional)" />
          <button type="submit" className="button button-primary" disabled={busyVisit || !officers.length || !farmers.length}><Plus size={13} /> {busyVisit ? "Saving..." : "Record Visit"}</button>
        </form>
        {visitError && <div className="auth-error" role="alert" style={{ margin: "10px 18px 0" }}>{visitError}</div>}
        <div className="table-scroll">
          <table>
            <thead><tr><th>DATE</th><th>OFFICER</th><th>FARMER &amp; WARD</th><th>TYPE</th><th>OUTCOME &amp; FOLLOW-UP</th></tr></thead>
            <tbody>
              {visits.length === 0 ? <tr><td colSpan={5}><div className="empty-state">No field visits recorded yet.</div></td></tr> : visits.map((v) => (
                <tr key={v.id}>
                  <td className="tabular-nums">{v.visited_at}</td>
                  <td>{v.officer_name || v.officer_id}</td>
                  <td><strong>{v.farmer_name || v.farmer_id}</strong><div className="sub">{v.farmer_ward || ""}</div></td>
                  <td>{v.visit_type}</td>
                  <td>{v.outcome}{v.follow_up_action ? <div className="sub">Follow-up: {v.follow_up_action}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ─── 4. INVENTORY & SUPPLIERS ─────────────────────────────────────────────────
export function InventoryAndSuppliersPanel({
  wards,
  isAdmin,
  onToast,
}: {
  wards: WardMeta[];
  isAdmin: boolean;
  onToast: (msg: string) => void;
}) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [supForm, setSupForm] = useState({ name: "", contactName: "", phone: "", ward: "Lessel", categories: "Fertilizer, Seeds" });
  const [invForm, setInvForm] = useState({ name: "", category: "Fertilizer", unit: "50kg bags", warehouseLocation: "Lessel Central Store", quantityReceived: "100", reorderLevel: "25", supplierId: "" });
  const [movTarget, setMovTarget] = useState<InventoryItem | null>(null);
  const [movForm, setMovForm] = useState({ movementType: "Stock Received", quantity: "10", sourceOrDestination: "", reason: "" });
  const [busySupplier, setBusySupplier] = useState(false);
  const [busyInventory, setBusyInventory] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [s, inv] = await Promise.all([
        apiRequest<{ suppliers: Supplier[] }>("/api/admin/suppliers"),
        apiRequest<{ items: InventoryItem[]; movements: InventoryMovement[] }>("/api/admin/inventory"),
      ]);
      setSuppliers(s.suppliers);
      setItems(inv.items);
      setMovements(inv.movements);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load inventory and suppliers.");
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const addSupplier = async (e: FormEvent) => {
    e.preventDefault();
    if (busySupplier) return;
    setBusySupplier(true);
    try {
      await apiRequest("/api/admin/suppliers", { method: "POST", body: JSON.stringify(supForm) });
      onToast("Supplier registered for verification.");
      setSupForm({ name: "", contactName: "", phone: "", ward: "Lessel", categories: "Fertilizer, Seeds" });
      await loadAll();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to create supplier.");
    } finally {
      setBusySupplier(false);
    }
  };

  const verifySupplier = async (id: string, verificationStatus: "Verified" | "Suspended") => {
    try {
      await apiRequest(`/api/admin/suppliers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ verificationStatus }) });
      onToast(`Supplier marked ${verificationStatus}.`);
      await loadAll();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to update supplier.");
    }
  };

  const addInventory = async (e: FormEvent) => {
    e.preventDefault();
    if (busyInventory) return;
    setBusyInventory(true);
    try {
      await apiRequest("/api/admin/inventory", {
        method: "POST",
        body: JSON.stringify({
          ...invForm,
          quantityReceived: Number(invForm.quantityReceived),
          reorderLevel: Number(invForm.reorderLevel),
        }),
      });
      onToast("Inventory item added and opening stock movement logged.");
      setInvForm((p) => ({ ...p, name: "" }));
      await loadAll();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to create inventory item.");
    } finally {
      setBusyInventory(false);
    }
  };

  const submitMovement = async (e: FormEvent) => {
    e.preventDefault();
    if (!movTarget) return;
    try {
      await apiRequest(`/api/admin/inventory/${encodeURIComponent(movTarget.id)}/movements`, {
        method: "POST",
        body: JSON.stringify({ ...movForm, quantity: Number(movForm.quantity) }),
      });
      onToast(`Recorded ${movForm.movementType} for ${movTarget.name}.`);
      setMovTarget(null);
      await loadAll();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to record movement.");
    }
  };

  return (
    <div className="ext-stack">
      <section className="panel">
        <div className="panel-header"><div><h2>Input Stock &amp; Warehouse Balances ({items.length})</h2><p>Prevents issuing or allocating beyond available balance without an audited admin override</p></div></div>
        <form className="inline-panel-form" onSubmit={addInventory}>
          <input required value={invForm.name} onChange={(e) => setInvForm({ ...invForm, name: e.target.value })} placeholder="Input item (e.g. NPK 15-15-15)" />
          <select value={invForm.category} onChange={(e) => setInvForm({ ...invForm, category: e.target.value })}>
            <option>Fertilizer</option><option>Improved seeds</option><option>Equipment</option><option>Agro-chemicals</option>
          </select>
          <input required value={invForm.unit} onChange={(e) => setInvForm({ ...invForm, unit: e.target.value })} placeholder="Unit (bags/kg)" />
          <input required value={invForm.warehouseLocation} onChange={(e) => setInvForm({ ...invForm, warehouseLocation: e.target.value })} placeholder="Warehouse" />
          <input type="number" min="0" value={invForm.quantityReceived} onChange={(e) => setInvForm({ ...invForm, quantityReceived: e.target.value })} placeholder="Qty" />
          <select value={invForm.supplierId} onChange={(e) => setInvForm({ ...invForm, supplierId: e.target.value })}>
            <option value="">Supplier (optional)</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="submit" className="button button-primary" disabled={busyInventory}><Plus size={13} /> {busyInventory ? "Saving..." : "Add Stock"}</button>
        </form>
        <div className="table-scroll">
          <table>
            <thead><tr><th>SKU / ITEM</th><th>WAREHOUSE</th><th>RECEIVED</th><th>ALLOCATED</th><th>ISSUED</th><th>BALANCE</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
            <tbody>
              {items.length === 0 ? <tr><td colSpan={8}><div className="empty-state">No inventory items recorded yet.</div></td></tr> : items.map((i) => (
                <tr key={i.id}>
                  <td><strong>{i.name}</strong><div className="sub">{i.sku} · {i.category}{i.supplierName ? ` · ${i.supplierName}` : ""}</div></td>
                  <td>{i.warehouseLocation}</td>
                  <td className="tabular-nums">{i.quantityReceived} {i.unit}</td>
                  <td className="tabular-nums">{i.quantityAllocated} {i.unit}</td>
                  <td className="tabular-nums">{i.quantityIssued} {i.unit}</td>
                  <td className="tabular-nums"><strong>{i.currentBalance} {i.unit}</strong></td>
                  <td>{i.lowStock ? <span className="warn-inline"><AlertTriangle size={12} /> Low stock</span> : "Nominal"}</td>
                  <td><button type="button" className="text-button" onClick={() => setMovTarget(i)}><Package size={13} /> Record Movement</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="analytics-grid">
        <section className="panel">
          <div className="panel-header"><div><h2>Approved Suppliers ({suppliers.length})</h2><p>Input vendors and agro-dealers delivering to Ushongo stores</p></div></div>
          <form className="inline-panel-form" onSubmit={addSupplier}>
            <input required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} placeholder="Supplier / Company name" />
            <input required value={supForm.contactName} onChange={(e) => setSupForm({ ...supForm, contactName: e.target.value })} placeholder="Contact person" />
            <input required value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} placeholder="Phone" />
            <select value={supForm.ward} onChange={(e) => setSupForm({ ...supForm, ward: e.target.value })}>
              {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
            </select>
            <button type="submit" className="button button-primary" disabled={busySupplier}><Plus size={13} /> {busySupplier ? "Saving..." : "Add Supplier"}</button>
          </form>
          <div className="table-scroll">
            <table>
              <thead><tr><th>SUPPLIER</th><th>WARD</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {suppliers.length === 0 ? <tr><td colSpan={4}><div className="empty-state">No suppliers registered yet.</div></td></tr> : suppliers.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong><div className="sub">{s.contactName} · {s.phone}</div></td>
                    <td>{s.ward}</td>
                    <td>{s.verificationStatus}</td>
                    <td>
                      {isAdmin && (
                        <div className="row-actions">
                          {s.verificationStatus !== "Verified" && <button type="button" className="action-chip" onClick={() => void verifySupplier(s.id, "Verified")}>Verify</button>}
                          {s.verificationStatus !== "Suspended" && <button type="button" className="action-chip danger" onClick={() => void verifySupplier(s.id, "Suspended")}>Suspend</button>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header"><div><h2>Stock Movement Ledger ({movements.length})</h2><p>Traceable stock receipts, allocations, issuances, and adjustments</p></div></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>DATE</th><th>ITEM &amp; TYPE</th><th>QTY</th><th>SOURCE / DEST</th><th>BY</th></tr></thead>
              <tbody>
                {movements.length === 0 ? <tr><td colSpan={5}><div className="empty-state">No stock movements logged yet.</div></td></tr> : movements.map((m) => (
                  <tr key={m.id}>
                    <td className="tabular-nums">{m.createdAt}</td>
                    <td><strong>{m.itemName}</strong><div className="sub">{m.movementType}</div></td>
                    <td className="tabular-nums">{m.quantity} {m.unit}</td>
                    <td>{m.sourceOrDestination}{m.reason ? <div className="sub">{m.reason}</div> : null}</td>
                    <td>{m.recordedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {movTarget && (
        <div className="modal-backdrop" onClick={() => setMovTarget(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div><div className="modal-icon"><Package size={18} /></div><h2>Record Stock Movement · {movTarget.name}</h2><p>Current Balance: {movTarget.currentBalance} {movTarget.unit}</p></div>
              <button type="button" className="icon-button" onClick={() => setMovTarget(null)}>×</button>
            </div>
            <form className="modal-form" onSubmit={submitMovement}>
              <div className="modal-row">
                <label>Movement Type
                  <select value={movForm.movementType} onChange={(e) => setMovForm({ ...movForm, movementType: e.target.value })}>
                    <option value="Stock Received">Stock Received</option>
                    <option value="Issued / Distributed">Issued / Distributed</option>
                    <option value="Returned">Returned</option>
                    {isAdmin && <option value="Adjustment">Adjustment (Admin only)</option>}
                  </select>
                </label>
                <label>Quantity ({movTarget.unit})<input type="number" step="0.1" min="0.1" required value={movForm.quantity} onChange={(e) => setMovForm({ ...movForm, quantity: e.target.value })} /></label>
              </div>
              <label>Source or Destination<input required value={movForm.sourceOrDestination} onChange={(e) => setMovForm({ ...movForm, sourceOrDestination: e.target.value })} placeholder="e.g. Supplier delivery / Lessel Distribution Point" /></label>
              <label>Reason / Reference<input value={movForm.reason} onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })} placeholder="Waybill number or adjustment note" /></label>
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setMovTarget(null)}>Cancel</button>
                <button type="submit" className="button button-primary">Save Movement</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 5. ALLOCATIONS & PHYSICAL COLLECTIONS ────────────────────────────────────
export function AllocationsPanel({
  beneficiaries,
  isAdmin,
  onToast,
  onSynced,
}: {
  beneficiaries: Beneficiary[];
  isAdmin: boolean;
  onToast: (msg: string) => void;
  onSynced: () => Promise<void>;
}) {
  const [allocations, setAllocations] = useState<AllocationRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [allocForm, setAllocForm] = useState({
    beneficiaryId: beneficiaries[0]?.id || "",
    inventoryId: "",
    itemName: "NPK Fertilizer",
    allocatedQuantity: "2",
    unit: "50kg bags",
    distributionPoint: "Lessel Collection Centre",
    supplierOrOfficer: "Ushongo Agric Store",
    overrideReason: "",
  });
  const [collectTarget, setCollectTarget] = useState<AllocationRecord | null>(null);
  const [collectForm, setCollectForm] = useState({
    collectedQuantity: "0",
    confirmationMethod: "Officer Sign-off",
    status: "Collected",
    notes: "",
  });

  const load = useCallback(async () => {
    try {
      const [al, inv] = await Promise.all([
        apiRequest<{ allocations: AllocationRecord[] }>("/api/admin/allocations"),
        apiRequest<{ items: InventoryItem[] }>("/api/admin/inventory"),
      ]);
      setAllocations(al.allocations);
      setInventory(inv.items);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load allocations.");
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const createAllocation = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/admin/allocations", {
        method: "POST",
        body: JSON.stringify({
          ...allocForm,
          inventoryId: allocForm.inventoryId || null,
          allocatedQuantity: Number(allocForm.allocatedQuantity),
        }),
      });
      onToast("Allocation created (status: Pending physical collection).");
      await Promise.all([load(), onSynced()]);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Could not create allocation.");
    }
  };

  const submitCollection = async (e: FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    try {
      const res = await apiRequest<{ receiptReference: string }>(`/api/admin/allocations/${encodeURIComponent(collectTarget.id)}/collections`, {
        method: "POST",
        body: JSON.stringify({
          ...collectForm,
          collectedQuantity: Number(collectForm.collectedQuantity),
        }),
      });
      onToast(`Collection logged · Receipt ${res.receiptReference}.`);
      setCollectTarget(null);
      await Promise.all([load(), onSynced()]);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to record collection.");
    }
  };

  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-header">
        <div>
          <h2>Individual Allocations &amp; Physical Collection Receipts ({allocations.length})</h2>
          <p>Approving a beneficiary or creating an allocation never marks an input collected until physical handover is recorded</p>
        </div>
        <button type="button" className="text-button" onClick={() => void load()}><RefreshCw size={12} /> Refresh</button>
      </div>

      <form className="inline-panel-form" onSubmit={createAllocation}>
        <select required value={allocForm.beneficiaryId} onChange={(e) => setAllocForm({ ...allocForm, beneficiaryId: e.target.value })}>
          <option value="">Select Approved Beneficiary</option>
          {beneficiaries.map((b) => <option key={b.id} value={b.id}>{b.farmer} ({b.programme})</option>)}
        </select>
        <select
          value={allocForm.inventoryId}
          onChange={(e) => {
            const item = inventory.find((i) => i.id === e.target.value);
            setAllocForm({
              ...allocForm,
              inventoryId: e.target.value,
              itemName: item?.name || allocForm.itemName,
              unit: item?.unit || allocForm.unit,
            });
          }}
        >
          <option value="">Manual item (no stock link)</option>
          {inventory.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.currentBalance} {i.unit} avail)</option>)}
        </select>
        {!allocForm.inventoryId && (
          <input required value={allocForm.itemName} onChange={(e) => setAllocForm({ ...allocForm, itemName: e.target.value })} placeholder="Input item" />
        )}
        <input type="number" step="0.1" min="0.1" required value={allocForm.allocatedQuantity} onChange={(e) => setAllocForm({ ...allocForm, allocatedQuantity: e.target.value })} placeholder="Qty" />
        <input required value={allocForm.distributionPoint} onChange={(e) => setAllocForm({ ...allocForm, distributionPoint: e.target.value })} placeholder="Distribution point" />
        <input required value={allocForm.supplierOrOfficer} onChange={(e) => setAllocForm({ ...allocForm, supplierOrOfficer: e.target.value })} placeholder="Officer / Supplier" />
        {isAdmin && (
          <input value={allocForm.overrideReason} onChange={(e) => setAllocForm({ ...allocForm, overrideReason: e.target.value })} placeholder="Stock override reason (optional)" />
        )}
        <button type="submit" className="button button-primary" disabled={beneficiaries.length === 0}><Plus size={13} /> Allocate Input</button>
      </form>

      <div className="table-scroll">
        <table>
          <thead><tr><th>ALLOCATION</th><th>BENEFICIARY &amp; WARD</th><th>ITEM &amp; QTY</th><th>POINT &amp; HANDLER</th><th>STATUS</th><th>RECEIPTS / ACTION</th></tr></thead>
          <tbody>
            {allocations.length === 0 ? <tr><td colSpan={6}><div className="empty-state">No allocations recorded yet.</div></td></tr> : allocations.map((a) => (
              <tr key={a.id}>
                <td><strong>{a.id}</strong><div className="sub">{a.programme}</div></td>
                <td><strong>{a.farmerName}</strong><div className="sub">{a.farmerId} · {a.ward || a.community || ""}</div></td>
                <td className="tabular-nums">{a.allocatedQuantity} {a.unit}<div className="sub">{a.itemName}</div></td>
                <td>{a.distributionPoint}<div className="sub">{a.supplierOrOfficer}</div></td>
                <td><strong>{a.status}</strong></td>
                <td>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="action-chip"
                      onClick={() => {
                        setCollectTarget(a);
                        setCollectForm({
                          collectedQuantity: String(a.allocatedQuantity),
                          confirmationMethod: "Officer Sign-off",
                          status: "Collected",
                          notes: "",
                        });
                      }}
                    >
                      <ClipboardCheck size={12} /> Record Collection
                    </button>
                  </div>
                  {a.collections.map((c) => (
                    <div key={c.id} className="sub">{c.receipt_reference} · {c.collected_quantity} {c.unit} ({c.status})</div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {collectTarget && (
        <div className="modal-backdrop" onClick={() => setCollectTarget(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div><div className="modal-icon"><CheckCircle2 size={18} /></div><h2>Record Physical Collection · {collectTarget.id}</h2><p>{collectTarget.farmerName} · Allocated: {collectTarget.allocatedQuantity} {collectTarget.unit}</p></div>
              <button type="button" className="icon-button" onClick={() => setCollectTarget(null)}>×</button>
            </div>
            <form className="modal-form" onSubmit={submitCollection}>
              <div className="modal-row">
                <label>Collection State
                  <select value={collectForm.status} onChange={(e) => setCollectForm({ ...collectForm, status: e.target.value })}>
                    <option value="Collected">Collected (Full)</option>
                    <option value="Partial">Partial Collection</option>
                    <option value="Disputed">Disputed</option>
                    <option value="Corrected">Corrected</option>
                  </select>
                </label>
                <label>Quantity Collected ({collectTarget.unit})<input type="number" step="0.1" min="0" required value={collectForm.collectedQuantity} onChange={(e) => setCollectForm({ ...collectForm, collectedQuantity: e.target.value })} /></label>
              </div>
              <label>Confirmation Method
                <select value={collectForm.confirmationMethod} onChange={(e) => setCollectForm({ ...collectForm, confirmationMethod: e.target.value })}>
                  <option value="Officer Sign-off">Officer Sign-off</option>
                  <option value="Paper Receipt">Paper Receipt</option>
                  <option value="Cooperative Representative">Cooperative Representative</option>
                  <option value="Farmer Portal">Farmer Portal</option>
                </select>
              </label>
              <label>Notes / Correction Reason<input value={collectForm.notes} onChange={(e) => setCollectForm({ ...collectForm, notes: e.target.value })} placeholder="Receipt book reference or dispute note" /></label>
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setCollectTarget(null)}>Cancel</button>
                <button type="submit" className="button button-primary">Generate Receipt &amp; Save</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

// ─── 6. MARKETPLACE MODERATION PANEL ──────────────────────────────────────────
export function MarketplaceModerationPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [inquiries, setInquiries] = useState<MarketplaceInquiry[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ listings: MarketplaceListing[]; inquiries: MarketplaceInquiry[] }>("/api/admin/marketplace");
      setListings(res.listings);
      setInquiries(res.inquiries);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load marketplace moderation queue.");
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const moderate = async (id: string, moderationStatus: "Approved" | "Rejected" | "Flagged") => {
    try {
      await apiRequest(`/api/admin/marketplace/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ moderationStatus }),
      });
      onToast(`Marketplace listing ${moderationStatus}.`);
      await load();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Moderation update failed.");
    }
  };

  return (
    <div className="ext-stack">
      <section className="panel">
        <div className="panel-header">
          <div><h2><ShoppingBag size={14} /> Produce Listings Moderation ({listings.length})</h2><p>Public buyers only see Approved listings with non-PII seller display details</p></div>
          <button type="button" className="text-button" onClick={() => void load()}><RefreshCw size={12} /> Refresh</button>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>LISTING</th><th>FARMER / PUBLIC LABEL</th><th>WARD &amp; CATEGORY</th><th>PRICE &amp; QTY</th><th>STATUS</th><th>MODERATE</th></tr></thead>
            <tbody>
              {listings.length === 0 ? <tr><td colSpan={6}><div className="empty-state">No farmer produce listings submitted yet.</div></td></tr> : listings.map((l) => (
                <tr key={l.id}>
                  <td><strong>{l.title}</strong><div className="sub">{l.description}</div></td>
                  <td>{l.farmer_name || l.farmer_id}<div className="sub">Public: {l.seller_display_name}</div></td>
                  <td>{l.ward} · {l.community}<div className="sub">{l.category}</div></td>
                  <td className="tabular-nums">₦{Number(l.price_ngn || 0).toLocaleString()} / {l.unit}<div className="sub">{l.quantity_available} {l.unit}</div></td>
                  <td>{l.moderation_status}</td>
                  <td>
                    <div className="row-actions">
                      {l.moderation_status !== "Approved" && <button type="button" className="action-chip" onClick={() => void moderate(l.id, "Approved")}>Approve</button>}
                      {l.moderation_status !== "Flagged" && <button type="button" className="action-chip" onClick={() => void moderate(l.id, "Flagged")}>Flag</button>}
                      {l.moderation_status !== "Rejected" && <button type="button" className="action-chip danger" onClick={() => void moderate(l.id, "Rejected")}>Reject</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2>Public Buyer Inquiries ({inquiries.length})</h2><p>Coordinated by staff without publishing farmer phone numbers publicly</p></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>INQUIRY</th><th>LISTING</th><th>BUYER</th><th>QUANTITY</th><th>MESSAGE</th></tr></thead>
            <tbody>
              {inquiries.length === 0 ? <tr><td colSpan={5}><div className="empty-state">No buyer inquiries logged yet.</div></td></tr> : inquiries.map((q) => (
                <tr key={q.id}>
                  <td><strong>{q.id}</strong><div className="sub">{q.status}</div></td>
                  <td>{q.listing_title}</td>
                  <td>{q.buyer_name}<div className="sub">{q.buyer_contact}</div></td>
                  <td>{q.requested_quantity}</td>
                  <td>{q.message || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ─── 7. ADMIN/STAFF SMS BROADCAST COMPOSER & CHANNEL DELIVERY LOG ────────────
type SmsSendResult = {
  targetMode: string;
  targetedCount: number;
  sentCount: number;
  simulatedCount: number;
  failedCount: number;
  skippedCount: number;
  providerConfigured: boolean;
  smsProvider?: string | null;
  smsPreview: string;
};

function previewAdminSmsBody(templateType: string, subject: string, shortNote: string) {
  const cleanSubject = subject.replace(/\s+/g, " ").trim() || "Important agricultural update";
  const cleanNote = shortNote.replace(/\s+/g, " ").trim();
  const noteSuffix = cleanNote ? ` ${cleanNote.replace(/[.!?]+$/, "")}.` : "";
  if (templateType === "programme_alert") {
    return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Visit your ward office or Farmer Portal for details.`;
  }
  if (templateType === "verification_update") {
    return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Contact your ward field officer or check the Farmer Portal.`;
  }
  if (templateType === "distribution_update") {
    return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Bring your Farmer ID to your ward collection hub.`;
  }
  return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Contact your ward agricultural officer or open the Farmer Portal.`;
}

export function ChannelNotificationManagement({
  farmers = [],
  wards = [],
  isAdmin = true,
  onToast,
}: {
  farmers?: Farmer[];
  wards?: WardMeta[];
  isAdmin?: boolean;
  onToast: (msg: string) => void;
}) {
  const [deliveries, setDeliveries] = useState<NotificationDelivery[]>([]);
  const [providerStatus, setProviderStatus] = useState<{
    emailConfigured: boolean;
    smsConfigured: boolean;
    smsProvider?: string | null;
  } | null>(null);

  const realFarmers = useMemo(
    () => farmers.filter((f) => !f.isTestRecord && f.verification !== "Suspended"),
    [farmers],
  );
  const offlineFarmers = useMemo(
    () => realFarmers.filter((f) => !f.email || !f.email.trim()),
    [realFarmers],
  );
  const smsReachableCount = useMemo(
    () => realFarmers.filter((f) => String(f.phone || "").replace(/\D/g, "").length >= 10).length,
    [realFarmers],
  );
  const wardOptions = useMemo(() => {
    const names = wards.length > 0
      ? wards.map((w) => w.name)
      : Array.from(new Set(realFarmers.map((f) => f.ward).filter((w): w is string => Boolean(w)))).sort();
    return names;
  }, [wards, realFarmers]);

  const [targetMode, setTargetMode] = useState<"farmer" | "no_email" | "ward" | "verified" | "all" | "test_phone">("farmer");
  const [farmerSearch, setFarmerSearch] = useState("");
  const [selectedFarmerId, setSelectedFarmerId] = useState("");
  const [selectedWard, setSelectedWard] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [templateType, setTemplateType] = useState<"general_notice" | "programme_alert" | "verification_update" | "distribution_update">("general_notice");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [alsoInApp, setAlsoInApp] = useState(true);
  const [sending, setSending] = useState(false);
  const [smsError, setSmsError] = useState("");
  const [lastResult, setLastResult] = useState<SmsSendResult | null>(null);

  const filteredFarmers = useMemo(() => {
    const q = farmerSearch.trim().toLowerCase();
    if (!q) return realFarmers;
    return realFarmers.filter((f) => `${f.name} ${f.id} ${f.ward ?? ""} ${f.community} ${f.phone}`.toLowerCase().includes(q));
  }, [realFarmers, farmerSearch]);

  useEffect(() => {
    if (!selectedFarmerId && filteredFarmers.length > 0) {
      setSelectedFarmerId(filteredFarmers[0].id);
    }
  }, [filteredFarmers, selectedFarmerId]);

  useEffect(() => {
    if (!selectedWard && wardOptions.length > 0) {
      setSelectedWard(wardOptions[0]);
    }
  }, [wardOptions, selectedWard]);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        providerStatus: { emailConfigured: boolean; smsConfigured: boolean; smsProvider?: string | null };
        deliveries: NotificationDelivery[];
      }>("/api/admin/notification-deliveries");
      setProviderStatus(res.providerStatus);
      setDeliveries(res.deliveries);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load notification deliveries.");
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const smsPreviewText = previewAdminSmsBody(templateType, subject, message);

  const targetSummaryCount = useMemo(() => {
    if (targetMode === "test_phone") return testPhone.replace(/\D/g, "").length >= 10 ? 1 : 0;
    if (targetMode === "farmer") return selectedFarmerId ? 1 : 0;
    if (targetMode === "no_email") return offlineFarmers.length;
    if (targetMode === "ward") return realFarmers.filter((f) => (f.ward || "").toLowerCase() === selectedWard.toLowerCase()).length;
    if (targetMode === "verified") return realFarmers.filter((f) => f.verification === "Verified").length;
    return realFarmers.length;
  }, [targetMode, testPhone, selectedFarmerId, offlineFarmers.length, selectedWard, realFarmers]);

  const sendSms = async (event: FormEvent) => {
    event.preventDefault();
    setSmsError("");
    setLastResult(null);
    setSending(true);
    try {
      const res = await apiRequest<SmsSendResult & { ok: boolean }>("/api/admin/notifications/send-sms", {
        method: "POST",
        body: JSON.stringify({
          targetMode,
          farmerId: targetMode === "farmer" ? selectedFarmerId : undefined,
          ward: targetMode === "ward" ? selectedWard : undefined,
          testPhone: targetMode === "test_phone" ? testPhone : undefined,
          templateType,
          subject,
          message,
          alsoInApp,
        }),
      });
      setLastResult(res);
      const outcomeMsg = res.providerConfigured
        ? `SMS sent via ${res.smsProvider || "GSM gateway"} to ${res.targetedCount} recipient(s): ${res.sentCount} accepted, ${res.failedCount} failed, ${res.skippedCount} skipped.`
        : `SMS logged in simulated mode for ${res.targetedCount} recipient(s). Configure Termii, Africa's Talking, or Twilio on the server to reach GSM phones directly.`;
      onToast(outcomeMsg);
      setSubject("");
      setMessage("");
      await load();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Unable to dispatch farmer SMS.";
      setSmsError(msg);
      onToast(msg);
    } finally {
      setSending(false);
    }
  };

  const retry = async (id: string) => {
    try {
      const res = await apiRequest<{ delivery: { status: string } }>(`/api/admin/notification-deliveries/${encodeURIComponent(id)}/retry`, { method: "POST" });
      onToast(`Retry result: ${res.delivery.status}.`);
      await load();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Retry failed.");
    }
  };

  return (
    <div className="ext-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2><MessageSquare size={14} /> Basic-Phone &amp; Offline Farmer SMS Outreach</h2>
            <p>
              Farmers without smartphones or internet receive automated GSM SMS on verification, application decisions, allocation scheduling, and pickup receipts, plus manual ward alerts below.
              {" "}Active GSM Gateway:{" "}
              <strong>
                {providerStatus?.smsConfigured
                  ? `${providerStatus.smsProvider} (Live GSM Ready)`
                  : "Simulated Mode — set TERMII_API_KEY, AFRICASTALKING_API_KEY, or TWILIO_* env vars on the server"}
              </strong>
            </p>
          </div>
          <span className="muted-meta tabular-nums">
            {smsReachableCount}/{realFarmers.length} phone-reachable · {offlineFarmers.length} offline (no email)
          </span>
        </div>

        <form className="sms-composer-form" onSubmit={sendSms}>
          <div className="sms-composer-grid">
            <label>
              Recipient Group
              <select
                value={targetMode}
                onChange={(e) => setTargetMode(e.target.value as "farmer" | "no_email" | "ward" | "verified" | "all" | "test_phone")}
              >
                <option value="farmer">Single Farmer</option>
                <option value="no_email">Farmers Without Email / Internet ({offlineFarmers.length})</option>
                <option value="ward">Specific Ushongo Ward</option>
                {isAdmin && <option value="verified">All Verified Farmers ({realFarmers.filter((f) => f.verification === "Verified").length})</option>}
                {isAdmin && <option value="all">All Active Real Farmers ({realFarmers.length})</option>}
                {isAdmin && <option value="test_phone">Test SMS to Any Nigerian Phone</option>}
              </select>
            </label>

            <label>
              Message Template
              <select
                value={templateType}
                onChange={(e) => setTemplateType(e.target.value as "general_notice" | "programme_alert" | "verification_update" | "distribution_update")}
              >
                <option value="general_notice">General Agricultural Notice</option>
                <option value="programme_alert">Programme &amp; Subsidy Window</option>
                <option value="verification_update">Profile Verification Reminder</option>
                <option value="distribution_update">Input Collection &amp; Pickup</option>
              </select>
            </label>

            {targetMode === "farmer" && (
              <>
                <label>
                  Filter Farmer by Name, ID, or Phone
                  <input
                    value={farmerSearch}
                    onChange={(e) => setFarmerSearch(e.target.value)}
                    placeholder="Search ASMS-USH-..., name, or ward..."
                  />
                </label>
                <label>
                  Select Farmer ({filteredFarmers.length})
                  <select
                    required
                    value={selectedFarmerId}
                    onChange={(e) => setSelectedFarmerId(e.target.value)}
                  >
                    {filteredFarmers.length === 0 ? (
                      <option value="">No active farmers match search</option>
                    ) : (
                      filteredFarmers.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} · {f.id} · {f.ward || f.community} ({f.phone || "No phone"})
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </>
            )}

            {targetMode === "ward" && (
              <label>
                Target Ward
                <select required value={selectedWard} onChange={(e) => setSelectedWard(e.target.value)}>
                  {wardOptions.map((w) => (
                    <option key={w} value={w}>{w} Ward</option>
                  ))}
                </select>
              </label>
            )}

            {targetMode === "test_phone" && (
              <label>
                Nigerian Phone Number to Test (e.g. basic feature phone)
                <input
                  required
                  type="tel"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="08031234567 or +2348031234567"
                />
              </label>
            )}
          </div>

          <div className="sms-composer-grid" style={{ marginTop: 12 }}>
            <label>
              Headline / Subject (3–80 chars)
              <input
                required
                minLength={3}
                maxLength={80}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. NPK Fertiliser Pickup Window Opens Monday"
              />
            </label>
            <label>
              Short Non-PII Details (optional, max 160 chars)
              <input
                maxLength={160}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="e.g. Report to Lessel Store Hub with your Farmer ID between 9am and 3pm"
              />
            </label>
          </div>

          <div className="sms-preview-box">
            <div className="sms-preview-head">
              <span>Outbound Basic-Phone SMS Preview (Privacy-Safe · Works Without Internet)</span>
              <span className="tabular-nums">{smsPreviewText.length} chars</span>
            </div>
            <p>{smsPreviewText}</p>
            <small>Never include NIN, BVN, bank numbers, passwords, or private subsidy cash values in SMS text.</small>
          </div>

          <div className="sms-composer-actions">
            {targetMode !== "test_phone" ? (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={alsoInApp}
                  onChange={(e) => setAlsoInApp(e.target.checked)}
                />
                Also post inside Farmer Portal notifications (for smartphone users)
              </label>
            ) : <span />}
            <button
              type="submit"
              className="button button-primary"
              disabled={sending || targetSummaryCount === 0}
            >
              <Send size={14} /> {sending ? "Sending SMS..." : `Send SMS (${targetSummaryCount})`}
            </button>
          </div>

          {smsError && <div className="auth-error" role="alert" style={{ marginTop: 10 }}>{smsError}</div>}
          {lastResult && (
            <div className="gw-alert-success" role="status" style={{ marginTop: 10 }}>
              <CheckCircle2 size={16} />
              <span>
                Processed {lastResult.targetedCount} recipient(s):{" "}
                {lastResult.providerConfigured
                  ? `${lastResult.sentCount} accepted by ${lastResult.smsProvider || "GSM gateway"}, ${lastResult.failedCount} failed, ${lastResult.skippedCount} skipped without valid phone.`
                  : `${lastResult.simulatedCount} logged in simulated mode (configure TERMII_API_KEY, AFRICASTALKING_API_KEY, or TWILIO_* env vars for live carrier SMS), ${lastResult.skippedCount} skipped without valid phone.`}
              </span>
            </div>
          )}
        </form>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2><ShieldCheck size={14} /> SMS &amp; Email Channel Delivery Log ({deliveries.length})</h2>
            <p>
              Email (SMTP): {providerStatus?.emailConfigured ? "Configured" : "Not configured (simulated)"} ·{" "}
              SMS Gateway: {providerStatus?.smsConfigured ? `${providerStatus.smsProvider} Configured` : "Not configured (simulated)"}
            </p>
          </div>
          <button type="button" className="text-button" onClick={() => void load()}><RefreshCw size={12} /> Refresh</button>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>CHANNEL</th><th>FARMER / RECIPIENT</th><th>MESSAGE / SUBJECT</th><th>STATUS</th><th>ATTEMPTS</th><th>ACTION</th></tr></thead>
            <tbody>
              {deliveries.length === 0 ? <tr><td colSpan={6}><div className="empty-state">No SMS or email dispatch attempts recorded yet.</div></td></tr> : deliveries.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.channel.toUpperCase()}</strong><div className="sub">{d.createdAt}</div></td>
                  <td>{d.farmerName || d.farmerId || "—"}<div className="sub">{d.recipient || "—"}</div></td>
                  <td>
                    {d.subject}
                    {d.channel === "sms" && d.body ? <div className="sub">{d.body}</div> : null}
                    {d.errorMessage ? <div className="sub">{d.errorMessage}</div> : null}
                  </td>
                  <td>{d.status}</td>
                  <td className="tabular-nums">{d.attempts}</td>
                  <td>
                    {(d.status === "failed" || d.status === "simulated") && (
                      <button type="button" className="action-chip" onClick={() => void retry(d.id)}>Retry</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
