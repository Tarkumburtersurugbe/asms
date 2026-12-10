import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, Plus, RefreshCw, Sprout } from "lucide-react";
import { apiRequest } from "./auth";
import type { FarmRecord, Farmer, WardMeta } from "./data";

export function FarmMapPanel({
  farmers,
  wards,
  onToast,
}: {
  farmers: Farmer[];
  wards: WardMeta[];
  onToast: (msg: string) => void;
}) {
  const [farms, setFarms] = useState<FarmRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"split" | "map" | "list">("split");
  const [wardFilter, setWardFilter] = useState("All");
  const [cropFilter, setCropFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [showAddFarm, setShowAddFarm] = useState(false);
  const [showAddCropFor, setShowAddCropFor] = useState<FarmRecord | null>(null);

  const [farmForm, setFarmForm] = useState({
    farmerId: farmers[0]?.id || "",
    name: "",
    ward: "Lessel",
    community: "",
    sizeHectares: "1.5",
    farmingType: "Crop farming",
    crops: "Maize, Cassava",
    season: "2026 Wet Season",
    latitude: "",
    longitude: "",
    landOwnership: "Family / Community land",
  });
  const [cropForm, setCropForm] = useState({
    recordType: "Crop" as "Crop" | "Livestock",
    itemName: "",
    season: "2026 Wet Season",
    quantityValue: "1",
    unit: "hectares",
    expectedYield: "",
  });

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const loadFarms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ farms: FarmRecord[] }>("/api/admin/farms");
      setFarms(res.farms);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to load farm parcels.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadFarms();
  }, [loadFarms]);

  useEffect(() => {
    if (!farmForm.farmerId && farmers[0]?.id) {
      setFarmForm((prev) => ({ ...prev, farmerId: farmers[0].id }));
    }
  }, [farmers, farmForm.farmerId]);

  const uniqueCrops = useMemo(() => {
    const set = new Set<string>();
    for (const f of farms) {
      for (const c of f.crops || []) set.add(c);
    }
    return ["All", ...Array.from(set).sort()];
  }, [farms]);

  const filteredFarms = useMemo(() => {
    return farms.filter((f) => {
      if (wardFilter !== "All" && f.ward !== wardFilter) return false;
      if (statusFilter !== "All" && f.verificationStatus !== statusFilter) return false;
      if (cropFilter !== "All" && !(f.crops || []).some((c) => c.toLowerCase() === cropFilter.toLowerCase())) return false;
      return true;
    });
  }, [farms, wardFilter, statusFilter, cropFilter]);

  useEffect(() => {
    if (viewMode === "list" || !mapContainerRef.current) return;
    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current).setView([7.088, 9.268], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18,
      }).addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const w of wards) {
      L.circleMarker([w.lat, w.lng], {
        radius: 6,
        color: "#153c2b",
        fillColor: "#5b8c51",
        fillOpacity: 0.35,
        weight: 1,
      })
        .bindTooltip(`${w.name} Ward`)
        .addTo(layer);
    }

    for (const f of filteredFarms) {
      if (typeof f.latitude !== "number" || typeof f.longitude !== "number") continue;
      const color = f.verificationStatus === "Verified" ? "#237b4b" : f.verificationStatus === "Rejected" || f.verificationStatus === "Suspended" ? "#b91c1c" : "#b45309";
      L.circleMarker([f.latitude, f.longitude], {
        radius: 8,
        color: "#ffffff",
        fillColor: color,
        fillOpacity: 0.9,
        weight: 2,
      })
        .bindPopup(
          `<strong>${f.name}</strong><br/>Farmer: ${f.farmerName || f.farmerId}<br/>${f.ward} · ${f.community}<br/>Size: ${f.sizeHectares} ha (${f.verificationStatus})`,
        )
        .addTo(layer);
    }

    return () => {
      // Keep map alive across filter changes; destroy only when switching away from map mode
    };
  }, [filteredFarms, wards, viewMode]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  const submitAddFarm = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/admin/farms", {
        method: "POST",
        body: JSON.stringify({
          ...farmForm,
          sizeHectares: Number(farmForm.sizeHectares),
        }),
      });
      onToast("Farm parcel added to farmer record.");
      setShowAddFarm(false);
      setFarmForm((p) => ({ ...p, name: "", community: "", latitude: "", longitude: "" }));
      await loadFarms();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Could not create farm parcel.");
    }
  };

  const submitAddCropRecord = async (e: FormEvent) => {
    e.preventDefault();
    if (!showAddCropFor) return;
    try {
      await apiRequest(`/api/admin/farms/${encodeURIComponent(showAddCropFor.id)}/crops`, {
        method: "POST",
        body: JSON.stringify({
          ...cropForm,
          quantityValue: Number(cropForm.quantityValue),
        }),
      });
      onToast(`${cropForm.recordType} record added to ${showAddCropFor.name}.`);
      setShowAddCropFor(null);
      setCropForm((p) => ({ ...p, itemName: "", expectedYield: "" }));
      await loadFarms();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Failed to save crop/livestock record.");
    }
  };

  return (
    <div className="ext-stack">
      <section className="panel">
        <div className="list-toolbar">
          <div>
            <h2>Geospatial Farm Registry &amp; Ward Map</h2>
            <p>Authorised staff view · OpenStreetMap ward pins &amp; multi-parcel crop/livestock logs ({filteredFarms.length} parcel(s))</p>
          </div>
          <div className="ext-toolbar-actions">
            <select value={wardFilter} onChange={(e) => setWardFilter(e.target.value)}>
              <option value="All">All Wards</option>
              {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
            </select>
            <select value={cropFilter} onChange={(e) => setCropFilter(e.target.value)}>
              {uniqueCrops.map((c) => <option key={c} value={c}>{c === "All" ? "All Crops" : c}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="All">All Statuses</option>
              <option value="Verified">Verified</option>
              <option value="Pending verification">Pending verification</option>
              <option value="Not verified">Not verified</option>
              <option value="Suspended">Suspended</option>
            </select>
            <div className="seg-group">
              <button type="button" className={viewMode === "split" ? "seg-btn active" : "seg-btn"} onClick={() => setViewMode("split")}>Split</button>
              <button type="button" className={viewMode === "map" ? "seg-btn active" : "seg-btn"} onClick={() => setViewMode("map")}>Map</button>
              <button type="button" className={viewMode === "list" ? "seg-btn active" : "seg-btn"} onClick={() => setViewMode("list")}>List</button>
            </div>
            <button type="button" className="button button-secondary" onClick={() => void loadFarms()}><RefreshCw size={13} /> Refresh</button>
            <button type="button" className="button button-primary" onClick={() => setShowAddFarm(true)} disabled={farmers.length === 0}><Plus size={14} /> Add Farm Parcel</button>
          </div>
        </div>

        <div className={`map-split-layout mode-${viewMode}`}>
          {viewMode !== "list" && (
            <div className="map-pane">
              <div ref={mapContainerRef} className="leaflet-canvas" />
              <div className="map-caption">
                <MapPin size={13} />
                <span>Green = Verified parcel · Amber = Pending/Unverified · Red = Rejected/Suspended. Precise coordinates are restricted to authorised staff.</span>
              </div>
            </div>
          )}

          {viewMode !== "map" && (
            <div className="table-scroll">
              {loading ? (
                <div className="empty-state">Loading farm records...</div>
              ) : filteredFarms.length === 0 ? (
                <div className="empty-state">No farm parcels match the selected filters yet.</div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>FARM PARCEL</th>
                      <th>FARMER</th>
                      <th>WARD / COMMUNITY</th>
                      <th>SIZE (HA)</th>
                      <th>CROPS &amp; SEASON</th>
                      <th>STATUS</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredFarms.map((f) => (
                      <tr key={f.id}>
                        <td><strong>{f.name}</strong><div className="sub">{f.id} · {f.farmingType}</div></td>
                        <td><strong>{f.farmerName || f.farmerId}</strong><div className="sub">{f.farmerId}</div></td>
                        <td>{f.ward}<div className="sub">{f.community}</div></td>
                        <td className="tabular-nums">{f.sizeHectares} ha</td>
                        <td>{(f.crops || []).join(", ") || "—"}<div className="sub">{f.season} · {(f.records || []).length} log(s)</div></td>
                        <td>{f.verificationStatus}</td>
                        <td>
                          <button type="button" className="text-button" onClick={() => setShowAddCropFor(f)}>
                            <Sprout size={13} /> Add Crop/Livestock
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </section>

      {showAddFarm && (
        <div className="modal-backdrop" onClick={() => setShowAddFarm(false)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div><div className="modal-icon"><MapPin size={18} /></div><h2>Add Farm Parcel</h2></div>
              <button type="button" className="icon-button" onClick={() => setShowAddFarm(false)}>×</button>
            </div>
            <form className="modal-form" onSubmit={submitAddFarm}>
              <label>Farmer
                <select value={farmForm.farmerId} onChange={(e) => setFarmForm({ ...farmForm, farmerId: e.target.value })}>
                  {farmers.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.id})</option>)}
                </select>
              </label>
              <label>Parcel Name / Reference<input required value={farmForm.name} onChange={(e) => setFarmForm({ ...farmForm, name: e.target.value })} placeholder="e.g. Riverbank Yam Plot 2" /></label>
              <div className="modal-row">
                <label>Ward
                  <select value={farmForm.ward} onChange={(e) => setFarmForm({ ...farmForm, ward: e.target.value })}>
                    {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
                  </select>
                </label>
                <label>Community<input required value={farmForm.community} onChange={(e) => setFarmForm({ ...farmForm, community: e.target.value })} placeholder="Community name" /></label>
              </div>
              <div className="modal-row">
                <label>Size (hectares)<input type="number" step="0.1" min="0.1" required value={farmForm.sizeHectares} onChange={(e) => setFarmForm({ ...farmForm, sizeHectares: e.target.value })} /></label>
                <label>Farming Type
                  <select value={farmForm.farmingType} onChange={(e) => setFarmForm({ ...farmForm, farmingType: e.target.value })}>
                    <option>Crop farming</option>
                    <option>Livestock farming</option>
                    <option>Mixed farming</option>
                    <option>Aquaculture</option>
                  </select>
                </label>
              </div>
              <div className="modal-row">
                <label>Crops / Livestock<input required value={farmForm.crops} onChange={(e) => setFarmForm({ ...farmForm, crops: e.target.value })} placeholder="Yam, Maize, Soybeans" /></label>
                <label>Season<input value={farmForm.season} onChange={(e) => setFarmForm({ ...farmForm, season: e.target.value })} /></label>
              </div>
              <div className="modal-row">
                <label>Latitude (optional)<input type="number" step="0.0001" value={farmForm.latitude} onChange={(e) => setFarmForm({ ...farmForm, latitude: e.target.value })} placeholder="Auto ward centroid" /></label>
                <label>Longitude (optional)<input type="number" step="0.0001" value={farmForm.longitude} onChange={(e) => setFarmForm({ ...farmForm, longitude: e.target.value })} placeholder="Auto ward centroid" /></label>
              </div>
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setShowAddFarm(false)}>Cancel</button>
                <button type="submit" className="button button-primary">Save Farm Parcel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddCropFor && (
        <div className="modal-backdrop" onClick={() => setShowAddCropFor(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div><div className="modal-icon"><Sprout size={18} /></div><h2>Add Seasonal Crop / Livestock</h2><p>{showAddCropFor.name}</p></div>
              <button type="button" className="icon-button" onClick={() => setShowAddCropFor(null)}>×</button>
            </div>
            <form className="modal-form" onSubmit={submitAddCropRecord}>
              <div className="modal-row">
                <label>Record Type
                  <select value={cropForm.recordType} onChange={(e) => setCropForm({ ...cropForm, recordType: e.target.value as "Crop" | "Livestock" })}>
                    <option value="Crop">Crop</option>
                    <option value="Livestock">Livestock</option>
                  </select>
                </label>
                <label>Season<input value={cropForm.season} onChange={(e) => setCropForm({ ...cropForm, season: e.target.value })} /></label>
              </div>
              <label>Crop or Livestock Name<input required value={cropForm.itemName} onChange={(e) => setCropForm({ ...cropForm, itemName: e.target.value })} placeholder="e.g. White Yam or Goats" /></label>
              <div className="modal-row">
                <label>Area / Count<input type="number" step="0.1" min="0" value={cropForm.quantityValue} onChange={(e) => setCropForm({ ...cropForm, quantityValue: e.target.value })} /></label>
                <label>Unit<input value={cropForm.unit} onChange={(e) => setCropForm({ ...cropForm, unit: e.target.value })} placeholder="hectares / head" /></label>
              </div>
              <label>Expected Yield / Output (optional)<input value={cropForm.expectedYield} onChange={(e) => setCropForm({ ...cropForm, expectedYield: e.target.value })} placeholder="e.g. 12 tonnes" /></label>
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setShowAddCropFor(null)}>Cancel</button>
                <button type="submit" className="button button-primary">Save Record</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
