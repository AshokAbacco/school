import React, { useState, useEffect, useCallback } from "react";
import { Monitor, Users, Hand, AlertTriangle, UserX, Clock, Save, Building2, Eye, MessageCircle } from "lucide-react";
import DevicesTab  from "./DevicesTab";
import MappingsTab from "./MappingsTab";
import LogsTab     from "./LogsTab";
import AbsentUsersModal from "./AbsentUsersModal";

const API_URL = import.meta.env.VITE_API_URL;
const BASE    = `${API_URL}/api/biometric`;

const getToken = () => {
  try { return JSON.parse(localStorage.getItem("auth"))?.token || null; }
  catch { return null; }
};
const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${getToken()}`,
});

const getAuth = () => {
  try { return JSON.parse(localStorage.getItem("auth")) || {}; }
  catch { return {}; }
};

// "13:05" → "1:05 PM"
const fmtTime = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

const STATS_REFRESH_MS = 60 * 1000; // keeps "Today's Absent" current past the cut-off

const TABS = [
  { key: "devices",  label: "Devices" },
  { key: "mappings", label: "Enrollment Mapping" },
  { key: "logs",     label: "Punch Logs" },
];

const STAT_CARDS = [
  { key: "totalDevices",    label: "Total Devices",    Icon: Monitor,      color: "#4F46E5", bg: "#EEF2FF" },
  { key: "mappedUsers",     label: "Mapped Users",     Icon: Users,        color: "#059669", bg: "#ECFDF5" },
  { key: "todayPunches",    label: "Today's Punches",  Icon: Hand,         color: "#D97706", bg: "#FFFBEB" },
  { key: "todayAbsent",     label: "Today's Absent",   Icon: UserX,        color: "#DC2626", bg: "#FEF2F2" },
  // { key: "unmappedPunches", label: "Unmapped Punches", Icon: AlertTriangle, color: "#DC2626", bg: "#FEF2F2" },
];

export default function BiometricManagement() {
  const [activeTab,    setActiveTab]    = useState("devices");
  const [stats,        setStats]        = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [absentOpen,   setAbsentOpen]   = useState(false);

  // ── School scope (SUPER_ADMIN: any school / all; others: locked to own) ──
  const auth         = getAuth();
  const isSuperAdmin = auth.role === "SUPER_ADMIN";
  const ownSchoolId  = auth.user?.schoolId || auth.user?.school?.id || "";
  const [schools,  setSchools]  = useState([]);
  const [schoolId, setSchoolId] = useState(isSuperAdmin ? "" : ownSchoolId);

  // ── Absent-time setting ──
  const [setting,     setSetting]     = useState(null);
  const [absentInput, setAbsentInput] = useState("");
  const [saving,      setSaving]      = useState(false);
  const [settingMsg,  setSettingMsg]  = useState(null); // { type: "ok"|"err", text }

  // ── Attendance WhatsApp on/off ──
  const [waUntil,  setWaUntil]  = useState("");   // optional auto-resume date when disabling
  const [waSaving, setWaSaving] = useState(false);
  const [waMsg,    setWaMsg]    = useState(null); // { type: "ok"|"err", text }

  useEffect(() => {
    fetch(`${BASE}/schools`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((j) => {
        const list = j.data || [];
        setSchools(isSuperAdmin || !ownSchoolId ? list : list.filter((s) => s.id === ownSchoolId));
      })
      .catch(() => setSchools([]));
  }, [isSuperAdmin, ownSchoolId]);

  const loadStats = useCallback((silent = false) => {
    if (!silent) setStatsLoading(true);
    const qs = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : "";
    return fetch(`${BASE}/stats${qs}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((j) => setStats(j.data || null))
      .catch(() => { if (!silent) setStats(null); })
      .finally(() => { if (!silent) setStatsLoading(false); });
  }, [schoolId]);

  useEffect(() => {
    loadStats();
    const t = setInterval(() => loadStats(true), STATS_REFRESH_MS);
    return () => clearInterval(t);
  }, [loadStats]);

  useEffect(() => {
    setSettingMsg(null); setWaMsg(null); setWaUntil("");
    if (!schoolId) { setSetting(null); setAbsentInput(""); return; }
    fetch(`${BASE}/settings?schoolId=${encodeURIComponent(schoolId)}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((j) => {
        if (!j.success) setSettingMsg({ type: "err", text: j.message || "Could not load absent time setting" });
        setSetting(j.data || null);
        setAbsentInput(j.data?.absentTime || j.data?.effectiveAbsentTime || "");
      })
      .catch(() => setSetting(null));
  }, [schoolId]);

  const saveAbsentTime = async () => {
    if (!schoolId || !absentInput) return;
    setSaving(true); setSettingMsg(null);
    try {
      const r = await fetch(`${BASE}/settings`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ schoolId, absentTime: absentInput }),
      });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.message || "Failed to save");
      setSetting((s) => ({ ...(s || {}), absentTime: absentInput, isConfigured: true, effectiveAbsentTime: absentInput, effectiveSource: "CONFIGURED" }));
      setSettingMsg({ type: "ok", text: `Saved. Users (students, teachers, staff, admin) without a punch by ${fmtTime(absentInput)} will be counted absent.` });
      loadStats(true);
    } catch (e) {
      setSettingMsg({ type: "err", text: e.message });
    } finally {
      setSaving(false);
    }
  };

  // Enable / disable attendance WhatsApp notifications for the selected school
  const saveWhatsApp = async (enabled) => {
    if (!schoolId) return;
    if (!enabled && !window.confirm(
      `Stop attendance WhatsApp messages to parents${waUntil ? ` until ${waUntil}` : " until you turn them back on"}?\n\nAttendance will still be marked; only the WhatsApp messages stop.`
    )) return;
    setWaSaving(true); setWaMsg(null);
    try {
      const r = await fetch(`${BASE}/settings/whatsapp`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ schoolId, enabled, pausedUntil: enabled ? null : (waUntil || null) }),
      });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.message || "Failed to save");
      setSetting((s) => ({ ...(s || {}), ...j.data }));
      setWaUntil("");
      setWaMsg({ type: "ok", text: j.message });
    } catch (e) {
      setWaMsg({ type: "err", text: e.message });
    } finally {
      setWaSaving(false);
    }
  };

  const waActive = setting?.attendanceWhatsAppActive !== false; // default: on
  const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const tomorrowIST = new Date(Date.now() + 5.5 * 3600 * 1000 + 86400000).toISOString().slice(0, 10);

  // Value + caption for the "Today's Absent" card
  const absentCard = (() => {
    const a = stats?.absentSummary;
    if (!a) return { value: stats?.todayAbsent ?? 0, caption: "" };
    switch (a.status) {
      case "PENDING":
        return { value: "—", caption: a.absentTime ? `${a.mappedStudents} people · counted after ${fmtTime(a.absentTime)}` : "Before absent time" };
      case "HOLIDAY":
        return { value: 0, caption: a.reason ? `Closed today · ${a.reason}` : "Closed today" };
      case "ERROR":
        return { value: "—", caption: "Could not calculate (check server)" };
      case "NOT_CONFIGURED":
        return { value: "—", caption: "Absent time not set" };
      default:
        return {
          value: stats.todayAbsent ?? 0,
          caption: a.absentTime
            ? `${a.mappedStudents} − ${stats.todayPresent ?? 0} punched · by ${fmtTime(a.absentTime)}`
            : `${a.schoolsCounted} school(s) counted${a.schoolsPending ? ` · ${a.schoolsPending} pending` : ""}`,
        };
    }
  })();

  // e.g. "Students 2 · Teachers 1 · Staff 0" (absent per type, once counted)
  const TYPE_LABEL = { STUDENT: "Students", TEACHER: "Teachers", STAFF: "Staff", ADMIN: "Admin", FINANCE: "Finance" };
  const absentBreakdown = (() => {
    const bt = stats?.absentSummary?.byType;
    if (!bt || stats?.absentSummary?.status !== "ACTIVE") return "";
    return Object.entries(bt)
      .filter(([, v]) => v.absent !== null)
      .map(([t, v]) => `${TYPE_LABEL[t] || t} ${v.absent}`)
      .join(" · ");
  })();

  // Small "people" captions so the cards add up: absent = people mapped − people punched
  const peopleMapped  = stats?.absentSummary?.mappedStudents;
  const peoplePunched = stats?.todayPresent;
  const cardCaption = (key) => {
    if (key === "mappedUsers" && peopleMapped != null)
      return `${peopleMapped} people${peopleMapped !== stats?.mappedUsers ? " (some have 2 cards)" : ""}`;
    if (key === "todayPunches" && peoplePunched != null)
      return `by ${peoplePunched} people (in + out)`;
    return "";
  };

  const inputStyle = { height: 36, border: "1px solid #D1D5DB", borderRadius: 8, padding: "0 10px", fontSize: 13, background: "#fff", color: "#111827" };

  return (
    <div style={{ padding: "16px", fontFamily: "system-ui,-apple-system,sans-serif", color: "#111827", maxWidth: "100%", boxSizing: "border-box" }}>
      <style>{`
        .bm-settings {
          background: #fff; border: 1px solid #E5E7EB; border-radius: 12px;
          padding: 16px 20px; margin-bottom: 12px;
          display: grid; grid-template-columns: minmax(220px, 1fr) minmax(260px, 1fr) minmax(320px, 1.3fr);
          gap: 16px 0; align-items: start;
        }
        .bm-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 0 20px; border-left: 1px solid #F1F5F9; }
        .bm-field:first-child { padding-left: 0; border-left: none; }
        .bm-field:last-child { padding-right: 0; }
        .bm-label { font-size: 10px; font-weight: 700; color: #6B7280; text-transform: uppercase; letter-spacing: 0.4px; display: flex; align-items: center; gap: 4px; height: 14px; }
        .bm-row { display: flex; gap: 8px; align-items: center; min-height: 36px; }
        .bm-help { font-size: 12px; color: #6B7280; line-height: 1.4; }
        .bm-btn { height: 36px; padding: 0 14px; border: none; border-radius: 8px; color: #fff; font-weight: 700; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
        @media (max-width: 1100px) {
          .bm-settings { grid-template-columns: 1fr 1fr; }
          .bm-field:nth-child(3) { grid-column: 1 / -1; padding-left: 0; border-left: none; border-top: 1px solid #F1F5F9; padding-top: 14px; }
        }
        @media (max-width: 700px) {
          .bm-settings { grid-template-columns: 1fr; padding: 14px; }
          .bm-field { padding: 0 !important; border-left: none !important; }
          .bm-field + .bm-field { border-top: 1px solid #F1F5F9; padding-top: 14px !important; }
        }
        @media (max-width: 640px) {
          .bm-stats-grid { grid-template-columns: repeat(2,1fr) !important; }
          .bm-tab-bar button { padding: 10px 14px !important; font-size: 13px !important; }
          .bm-tab-content { padding: 14px !important; }
        }
        @media (max-width: 400px) {
          .bm-stats-grid { grid-template-columns: 1fr 1fr !important; }
          .bm-stat-value { font-size: 20px !important; }
        }
      `}</style>

      {/* Page title */}
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: "clamp(18px,3vw,22px)", fontWeight: 800 }}>Biometric Management</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: "#6B7280" }}>
          Manage devices, card assignments, and punch logs across all schools.
        </p>
      </div>

      {/* School scope + absent-time setting + WhatsApp toggle */}
      <div className="bm-settings">
        {/* 1. School */}
        <div className="bm-field">
          <label className="bm-label"><Building2 size={12} /> School</label>
          <div className="bm-row">
            <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} disabled={!isSuperAdmin && !!ownSchoolId} style={{ ...inputStyle, width: "100%" }}>
              {isSuperAdmin && <option value="">All Schools</option>}
              {!isSuperAdmin && !ownSchoolId && <option value="">Select school</option>}
              {schools.map((s) => <option key={s.id} value={s.id}>{s.name}{s.code ? ` (${s.code})` : ""}</option>)}
            </select>
          </div>
          <span className="bm-help">{isSuperAdmin ? "Settings below apply to the selected school." : "Your school"}</span>
        </div>

        {/* 2. Absent time */}
        <div className="bm-field">
          <label className="bm-label"><Clock size={12} /> Mark users absent if no punch by</label>
          <div className="bm-row">
            <input type="time" value={absentInput} onChange={(e) => { setAbsentInput(e.target.value); setSettingMsg(null); }} disabled={!schoolId || saving} style={{ ...inputStyle, flex: "1 1 130px", minWidth: 0, maxWidth: 220 }} />
            <button onClick={saveAbsentTime} disabled={!schoolId || !absentInput || saving || absentInput === setting?.absentTime}
              className="bm-btn" style={{ background: "#4F46E5", opacity: (!schoolId || !absentInput || saving || absentInput === setting?.absentTime) ? 0.5 : 1 }}>
              <Save size={14} /> {saving ? "Saving…" : "Save"}
            </button>
          </div>
          <span className="bm-help">
            {!schoolId
              ? "Select a school to set its absent time."
              : setting?.isConfigured
                ? `Current: ${fmtTime(setting.absentTime)}${setting.schoolStartTime ? ` · school starts ${fmtTime(setting.schoolStartTime)}` : ""}`
                : setting?.effectiveAbsentTime
                  ? `Not set — using default ${fmtTime(setting.effectiveAbsentTime)}${setting.schoolStartTime ? ` (school start ${fmtTime(setting.schoolStartTime)} + 3 hrs)` : " (school start + 3 hrs)"}`
                  : "Not set — no absent marking until configured."}
          </span>
          {settingMsg && (
            <span className="bm-help" style={{ color: settingMsg.type === "ok" ? "#059669" : "#DC2626" }}>{settingMsg.text}</span>
          )}
        </div>

        {/* 3. Attendance WhatsApp on/off */}
        <div className="bm-field">
          <label className="bm-label"><MessageCircle size={12} /> Attendance WhatsApp to parents</label>
          <div className="bm-row">
            <span style={{
              height: 36, padding: "0 12px", borderRadius: 8, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, flexShrink: 0, boxSizing: "border-box",
              background: !schoolId ? "#F3F4F6" : waActive ? "#ECFDF5" : "#FEF2F2",
              color: !schoolId ? "#9CA3AF" : waActive ? "#059669" : "#DC2626",
              border: `1px solid ${!schoolId ? "#E5E7EB" : waActive ? "#A7F3D0" : "#FECACA"}`,
            }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: !schoolId ? "#9CA3AF" : waActive ? "#10B981" : "#EF4444" }} />
              {!schoolId ? "—" : waActive ? "Enabled" : "Disabled"}
            </span>

            {schoolId && waActive && (
              <>
                <input type="date" value={waUntil} min={tomorrowIST} onChange={(e) => { setWaUntil(e.target.value); setWaMsg(null); }}
                  disabled={waSaving} title="Optional: turn notifications back on automatically from this date"
                  style={{ ...inputStyle, flex: "1 1 140px", minWidth: 0, maxWidth: 200 }} />
                <button onClick={() => saveWhatsApp(false)} disabled={waSaving}
                  className="bm-btn" style={{ background: "#DC2626", opacity: waSaving ? 0.5 : 1 }}>
                  {waSaving ? "Saving…" : waUntil ? "Disable until date" : "Disable"}
                </button>
              </>
            )}

            {schoolId && !waActive && (
              <button onClick={() => saveWhatsApp(true)} disabled={waSaving}
                className="bm-btn" style={{ background: "#059669", opacity: waSaving ? 0.5 : 1 }}>
                {waSaving ? "Saving…" : "Enable"}
              </button>
            )}
          </div>
          <span className="bm-help">
            {!schoolId
              ? "Select a school to manage WhatsApp notifications."
              : waActive
                ? "Present/Absent messages are sent. Pick a date (optional) to pause until then."
                : setting?.attendanceWhatsAppPausedUntil && setting.attendanceWhatsAppPausedUntil > todayIST
                  ? `Paused — resumes automatically on ${setting.attendanceWhatsAppPausedUntil}. Attendance is still marked.`
                  : "Paused until turned back on. Attendance is still marked."}
          </span>
          {waMsg && (
            <span className="bm-help" style={{ color: waMsg.type === "ok" ? "#059669" : "#DC2626" }}>{waMsg.text}</span>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div className="bm-stats-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 20 }}>
        {STAT_CARDS.map(({ key, label, Icon, color, bg }) => (
          <div key={key} style={{ position: "relative", background: "#fff", border: "1px solid #E5E7EB", borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            {key === "todayAbsent" && !statsLoading && ["ACTIVE", "PENDING"].includes(stats?.absentSummary?.status) && (
              <button onClick={() => setAbsentOpen(true)} title="View absent users"
                style={{ position: "absolute", top: 10, right: 10, display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 10px", borderRadius: 7, border: "1px solid #FECACA", background: "#FEF2F2", color: "#DC2626", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
                <Eye size={13} /> View
              </button>
            )}
            <div style={{ width: 40, height: 40, borderRadius: 10, background: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Icon size={20} color={color} />
            </div>
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 10, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</p>
              <p className="bm-stat-value" style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 800, color, lineHeight: 1 }}>
                {statsLoading
                  ? <span style={{ color: "#D1D5DB" }}>—</span>
                  : key === "todayAbsent" ? absentCard.value : (stats?.[key] ?? 0)}
              </p>
              {key !== "todayAbsent" && !statsLoading && cardCaption(key) && (
                <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6B7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={cardCaption(key)}>
                  {cardCaption(key)}
                </p>
              )}
              {key === "todayAbsent" && !statsLoading && absentCard.caption && (
                <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6B7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={absentCard.caption}>
                  {absentCard.caption}
                </p>
              )}
              {key === "todayAbsent" && !statsLoading && absentBreakdown && (
                <p style={{ margin: "2px 0 0", fontSize: 11, color: "#9CA3AF", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={absentBreakdown}>
                  {absentBreakdown}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 12, overflow: "hidden" }}>
        <div className="bm-tab-bar" style={{ display: "flex", borderBottom: "1px solid #E5E7EB", background: "#F9FAFB", overflowX: "auto" }}>
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button key={t.key} onClick={() => setActiveTab(t.key)} style={{ padding: "12px 22px", border: "none", borderBottom: active ? "2px solid #4F46E5" : "2px solid transparent", background: "transparent", color: active ? "#4F46E5" : "#6B7280", fontWeight: active ? 700 : 500, fontSize: 14, cursor: "pointer", whiteSpace: "nowrap", marginBottom: -1, flexShrink: 0 }}>
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="bm-tab-content" style={{ padding: "20px 24px" }}>
          {activeTab === "devices"  && <DevicesTab  />}
          {activeTab === "mappings" && <MappingsTab isSuperAdmin={true} />}
          {activeTab === "logs"     && <LogsTab     />}
        </div>
      </div>

      <AbsentUsersModal open={absentOpen} onClose={() => setAbsentOpen(false)} schoolId={schoolId} />
    </div>
  );
}