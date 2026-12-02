import React, { useState, useEffect, useMemo } from "react";
import { X, UserX, Search, User, Phone, CreditCard, Clock, Info, Building2 } from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL;
const BASE    = `${API_URL}/api/biometric`;

const getToken = () => { try { return JSON.parse(localStorage.getItem("auth"))?.token || null; } catch { return null; } };
const authHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` });

// Same palette as LogsTab so badges look identical across the page
const PT_LABEL = { STUDENT: "Student", TEACHER: "Teacher", STAFF: "Staff", ADMIN: "School Admin", FINANCE: "Finance Admin", OTHER: "Other" };
const PT_COLOR = {
  STUDENT: { bg: "#EEF2FF", text: "#4338CA", border: "#C7D2FE" },
  TEACHER: { bg: "#F0FDF4", text: "#166534", border: "#86EFAC" },
  STAFF:   { bg: "#FFF7ED", text: "#9A3412", border: "#FED7AA" },
  ADMIN:   { bg: "#FDF4FF", text: "#7E22CE", border: "#E9D5FF" },
  FINANCE: { bg: "#FFF1F2", text: "#9F1239", border: "#FECDD3" },
};

// Fixed tabs (always shown) + any other type that has absentees is appended
const FIXED_TABS = [
  { key: "ALL",     label: "All" },
  { key: "TEACHER", label: "Teachers" },
  { key: "STAFF",   label: "Staff" },
  { key: "STUDENT", label: "Students" },
];
const EXTRA_TAB_LABEL = { ADMIN: "Admin", FINANCE: "Finance", OTHER: "Others" };

const fmtTime = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const fmtLastSeen = (d) =>
  d
    ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true })
    : null;

function Badge({ type }) {
  const c = PT_COLOR[type] || { bg: "#F3F4F6", text: "#374151", border: "#E5E7EB" };
  return <span style={{ background: c.bg, color: c.text, border: `1px solid ${c.border}`, padding: "2px 9px", borderRadius: 99, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>{PT_LABEL[type] || type}</span>;
}

function Spinner({ size = 20, color = "#4F46E5" }) {
  return <span style={{ display: "inline-block", width: size, height: size, border: `2px solid ${color}30`, borderTop: `2px solid ${color}`, borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />;
}

export default function AbsentUsersModal({ open, onClose, schoolId }) {
  const [rows,    setRows]    = useState([]);
  const [meta,    setMeta]    = useState(null);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");
  const [tab,     setTab]     = useState("ALL");
  const [q,       setQ]       = useState("");

  useEffect(() => {
    if (!open) return;
    setTab("ALL"); setQ(""); setError(""); setLoading(true);
    const qs = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : "";
    fetch(`${BASE}/absent-users${qs}`, { headers: authHeaders() })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw new Error(j.message || "Failed to load absent users");
        setRows(j.data || []);
        setMeta(j.meta || null);
      })
      .catch((e) => { setRows([]); setMeta(null); setError(e.message); })
      .finally(() => setLoading(false));
  }, [open, schoolId]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const counts = useMemo(() => rows.reduce((a, r) => { a[r.personType] = (a[r.personType] || 0) + 1; return a; }, {}), [rows]);

  const tabs = useMemo(() => {
    const fixedKeys = new Set(FIXED_TABS.map((t) => t.key));
    const extra = Object.keys(counts)
      .filter((k) => !fixedKeys.has(k))
      .sort()
      .map((k) => ({ key: k, label: EXTRA_TAB_LABEL[k] || PT_LABEL[k] || k }));
    return [...FIXED_TABS, ...extra];
  }, [counts]);

  const showSchool = useMemo(() => new Set(rows.map((r) => r.schoolId)).size > 1, [rows]);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows
      .filter((r) => tab === "ALL" || r.personType === tab)
      .filter((r) => !s
        || (r.personName || "").toLowerCase().includes(s)
        || (r.personCode || "").toLowerCase().includes(s)
        || (r.details || "").toLowerCase().includes(s)
        || (r.cardIds || []).some((c) => String(c).toLowerCase().includes(s)));
  }, [rows, tab, q]);

  if (!open) return null;

  const status   = meta?.status;
  const isPending = status === "PENDING";
  const title    = isPending ? "Not Punched Yet" : "Today's Absent";
  const dateLbl  = meta?.date
    ? new Date(meta.date + "T12:00:00+05:30").toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric" })
    : "";

  const thS = { padding: "10px 13px", textAlign: "left", fontWeight: 700, color: "#6B7280", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, borderBottom: "2px solid #F3F4F6", whiteSpace: "nowrap", background: "#F9FAFB", position: "sticky", top: 0, zIndex: 1 };
  const tdS = { padding: "11px 13px", borderBottom: "1px solid #F3F4F6", verticalAlign: "middle" };
  const headers = ["#", "Person", "Type", "Details", "Card ID", "Contact", "Last Punch", ...(showSchool ? ["School"] : [])];

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(17,24,39,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} .abs-modal-tabs::-webkit-scrollbar{height:4px} .abs-modal-tabs::-webkit-scrollbar:vertical{display:none;width:0} .abs-modal-tabs::-webkit-scrollbar-thumb{background:#D1D5DB;border-radius:4px} @media(max-width:640px){.abs-modal-tabs button{padding:9px 12px!important;font-size:12px!important}}`}</style>
      <div role="dialog" aria-modal="true"
        style={{ background: "#fff", borderRadius: 14, width: "min(1100px, 100%)", maxHeight: "90vh", display: "flex", flexDirection: "column", boxShadow: "0 20px 50px rgba(0,0,0,0.25)", fontFamily: "system-ui,-apple-system,sans-serif", color: "#111827", overflow: "hidden" }}>

        {/* Header */}
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #E5E7EB", display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: "#FEF2F2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <UserX size={20} color="#DC2626" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
              {title} <span style={{ color: "#DC2626" }}>{loading ? "" : `(${rows.length})`}</span>
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: 12, color: "#6B7280" }}>
              {dateLbl}
              {meta?.absentTime ? ` · no punch by ${fmtTime(meta.absentTime)}` : ""}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close"
            style={{ border: "none", background: "#F3F4F6", borderRadius: 8, width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <X size={16} color="#374151" />
          </button>
        </div>

        {/* Status banner */}
        {!loading && !error && status && status !== "ACTIVE" && (
          <div style={{ margin: "12px 20px 0", padding: "10px 14px", background: "#EEF2FF", border: "1px solid #C7D2FE", borderRadius: 10, fontSize: 12, color: "#3730A3", display: "flex", gap: 8 }}>
            <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} color="#4F46E5" />
            <span>
              {isPending && <>Absent time {meta?.absentTime ? <b>{fmtTime(meta.absentTime)}</b> : ""} has not passed yet. These users have <b>not punched yet</b> and will be counted absent if they don't punch by then.</>}
              {status === "HOLIDAY" && <>School is closed today{meta?.reason ? ` (${meta.reason})` : ""}. Nobody is marked absent.</>}
              {status === "NOT_CONFIGURED" && <>Absent time is not configured, so nobody is marked absent.</>}
            </span>
          </div>
        )}

        {/* Tabs + search */}
        <div style={{ padding: "12px 20px 0", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap", borderBottom: "1px solid #E5E7EB" }}>
          <div className="abs-modal-tabs" style={{ display: "flex", flex: "1 1 auto", minWidth: 0, overflowX: "auto", overflowY: "hidden", scrollbarWidth: "thin" }}>
            {tabs.map((t) => {
              const active = tab === t.key;
              const n = t.key === "ALL" ? rows.length : (counts[t.key] || 0);
              return (
                <button key={t.key} onClick={() => setTab(t.key)}
                  style={{ padding: "10px 16px", border: "none", borderBottom: active ? "2px solid #4F46E5" : "2px solid transparent", background: "transparent", color: active ? "#4F46E5" : "#6B7280", fontWeight: active ? 700 : 500, fontSize: 14, cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0, display: "flex", alignItems: "center", gap: 6 }}>
                  {t.label}
                  <span style={{ background: active ? "#EEF2FF" : "#F3F4F6", color: active ? "#4338CA" : "#6B7280", padding: "1px 8px", borderRadius: 99, fontSize: 11, fontWeight: 700 }}>{loading ? "…" : n}</span>
                </button>
              );
            })}
          </div>
          <div style={{ position: "relative", minWidth: 220, marginBottom: 8 }}>
            <Search size={14} color="#9CA3AF" style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)" }} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, code, class, card…"
              style={{ width: "100%", padding: "8px 10px 8px 30px", border: "1.5px solid #E5E7EB", borderRadius: 8, fontSize: 12, outline: "none", boxSizing: "border-box", background: "#FAFAFA" }} />
          </div>
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflow: "auto", padding: "0 20px 16px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 760 }}>
            <thead><tr>{headers.map((h) => <th key={h} style={thS}>{h}</th>)}</tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={headers.length} style={{ textAlign: "center", padding: "40px 0" }}><Spinner /></td></tr>
              ) : error ? (
                <tr><td colSpan={headers.length} style={{ textAlign: "center", padding: "32px 0", color: "#EF4444" }}>{error}</td></tr>
              ) : visible.length === 0 ? (
                <tr><td colSpan={headers.length} style={{ textAlign: "center", padding: "40px 0", color: "#9CA3AF" }}>
                  {rows.length === 0 ? "No absent users." : "No users in this category."}
                </td></tr>
              ) : visible.map((r, i) => (
                <tr key={`${r.schoolId}|${r.personKey}`} style={{ background: i % 2 === 0 ? "#fff" : "#FAFAFA" }}>
                  <td style={{ ...tdS, color: "#9CA3AF", width: 36 }}>{i + 1}</td>
                  <td style={tdS}>
                    <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 5 }}><User size={12} color="#6B7280" />{r.personName || "Unknown"}</div>
                    {r.personCode && <div style={{ fontSize: 11, color: "#9CA3AF", marginLeft: 17 }}>{r.personCode}</div>}
                  </td>
                  <td style={tdS}><Badge type={r.personType} /></td>
                  <td style={{ ...tdS, fontSize: 12, color: "#374151" }}>{r.details || <span style={{ color: "#D1D5DB" }}>—</span>}</td>
                  <td style={tdS}>
                    {r.cardIds?.length
                      ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: "monospace", fontSize: 12 }}><CreditCard size={11} color="#9CA3AF" />{r.cardIds.join(", ")}</span>
                      : <span style={{ color: "#D1D5DB" }}>—</span>}
                  </td>
                  <td style={tdS}>
                    {r.phone
                      ? <a href={`tel:${r.phone}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "#4F46E5", textDecoration: "none" }}><Phone size={11} />{r.phone}</a>
                      : <span style={{ color: "#D1D5DB" }}>—</span>}
                  </td>
                  <td style={{ ...tdS, whiteSpace: "nowrap" }}>
                    {r.lastPunch
                      ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "#6B7280" }}><Clock size={11} />{fmtLastSeen(r.lastPunch)}</span>
                      : <span style={{ fontSize: 12, color: "#D1D5DB" }}>Never punched</span>}
                  </td>
                  {showSchool && (
                    <td style={{ ...tdS, fontSize: 12 }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Building2 size={11} color="#9CA3AF" />{r.schoolName || "—"}</span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}