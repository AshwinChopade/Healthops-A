import React, { useState, useEffect, useRef } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { useNavigate } from "react-router-dom";

// ─── Types ────────────────────────────────────────────────────────────────────
type DoctorPublic = {
  id: number;
  name: string;
  specialization: string;
  phone: string;
  consultationFee: number;
  availability: { id: number; dayOfWeek: number; startTime: string; endTime: string }[];
  holidays: { date: string; reason: string }[];
};

type BookingForm = {
  patientName: string;
  patientPhone: string;
  doctorId: number | null;
  scheduledAt: string;
  reason: string;
  bedType: string; // "" = no admission, else one of BED_OPTIONS keys
};

type BookingResult = {
  appointmentId: number;
  patientCode: string;
  patientName: string;
  patientPhone: string;
  doctorName: string;
  specialization: string;
  scheduledAt: string;
  consultationFee: number;
  bedType: string;
  bedSurcharge: number;
  totalFee: number;
  razorpayPaymentId: string;
  razorpayOrderId: string;
};

declare global {
  interface Window { Razorpay: any; }
}

// ─── Bed type definitions ─────────────────────────────────────────────────────
const BED_OPTIONS = [
  {
    key: "",
    icon: "🚶",
    label: "Outpatient / No Admission",
    description: "Consultation only — no bed required.",
    color: "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800",
    activeColor: "border-blue-400 bg-blue-50",
    tag: "",
    tagColor: "",
    surcharge: 0,
    urgency: "normal",
  },
  {
    key: "GENERAL",
    icon: "🛏️",
    label: "General Ward",
    description: "Shared ward for routine medical care, minor ailments & post-procedure recovery.",
    color: "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900",
    activeColor: "border-emerald-400 bg-emerald-50",
    tag: "Common",
    tagColor: "bg-emerald-100 text-emerald-700",
    surcharge: 200,
    urgency: "normal",
  },
  {
    key: "SEMI_PRIVATE",
    icon: "🏨",
    label: "Semi-Private Room",
    description: "Shared room (2 patients) for moderate conditions requiring closer monitoring.",
    color: "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900",
    activeColor: "border-sky-400 bg-sky-50",
    tag: "Shared",
    tagColor: "bg-sky-100 text-sky-700",
    surcharge: 500,
    urgency: "normal",
  },
  {
    key: "PRIVATE",
    icon: "🏩",
    label: "Private Room",
    description: "Single-occupancy room offering privacy & comfort for recovery.",
    color: "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900",
    activeColor: "border-violet-400 bg-violet-50",
    tag: "Premium",
    tagColor: "bg-violet-100 text-violet-700",
    surcharge: 1000,
    urgency: "normal",
  },
  {
    key: "HDU",
    icon: "🫀",
    label: "High Dependency Unit (HDU)",
    description: "Step-down care between general ward and ICU — for serious but stable patients.",
    color: "border-orange-100 bg-orange-50/40",
    activeColor: "border-orange-400 bg-orange-50",
    tag: "Serious",
    tagColor: "bg-orange-100 text-orange-700",
    surcharge: 2000,
    urgency: "serious",
  },
  {
    key: "ICU",
    icon: "🏥",
    label: "Intensive Care Unit (ICU)",
    description: "24/7 critical care for life-threatening conditions: cancer, trauma, organ failure, etc.",
    color: "border-red-100 bg-red-50/30",
    activeColor: "border-red-500 bg-red-50",
    tag: "Critical",
    tagColor: "bg-red-100 text-red-700",
    surcharge: 3000,
    urgency: "critical",
  },
  {
    key: "NICU",
    icon: "👶",
    label: "Neonatal ICU (NICU)",
    description: "Specialized intensive care for premature or critically ill newborns.",
    color: "border-pink-100 bg-pink-50/30",
    activeColor: "border-pink-500 bg-pink-50",
    tag: "Neonatal",
    tagColor: "bg-pink-100 text-pink-700",
    surcharge: 3500,
    urgency: "critical",
  },
  {
    key: "OPERATION_THEATER",
    icon: "🔬",
    label: "Operation Theater",
    description: "Pre-book for urgent or elective surgery — tumors, appendectomy, cardiac surgery, etc.",
    color: "border-purple-100 bg-purple-50/30",
    activeColor: "border-purple-600 bg-purple-50",
    tag: "Surgery",
    tagColor: "bg-purple-100 text-purple-700",
    surcharge: 5000,
    urgency: "critical",
  },
];

const getBedOption = (key: string) => BED_OPTIONS.find(b => b.key === key) ?? BED_OPTIONS[0];

const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const SPEC_ICONS: Record<string, string> = {
  "Cardiology": "❤️", "Neurology": "🧠", "Orthopedics": "🦴",
  "Pediatrics": "👶", "Gynecology": "👩‍⚕️", "Dermatology": "🔬",
  "General Medicine": "🏥", "ENT": "👂", "Ophthalmology": "👁️",
  "Psychiatry": "🧘", "Oncology": "🎗️", "Radiology": "📡",
};
function getSpecIcon(spec: string) { return SPEC_ICONS[spec] || "👨‍⚕️"; }

// ─── Validation helpers ───────────────────────────────────────────────────────
const PHONE_RE = /^[6-9]\d{9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_RE  = /^[a-zA-Z\s.'\-]{2,}$/;

function cleanPhone(p: string) { return p.replace(/[\s\-()+]/g, ''); }

function isDoctorAvailable(doctor: DoctorPublic, dateStr: string): { ok: boolean; reason?: string } {
  if (!dateStr) return { ok: false };
  const date = new Date(dateStr);
  const dayOfWeek = date.getDay() === 0 ? 7 : date.getDay();
  const hasSlot = doctor.availability.some(a => a.dayOfWeek === dayOfWeek);
  if (!hasSlot) return { ok: false, reason: `Not available on ${DAYS[dayOfWeek]}s` };
  const localDate = dateStr.split("T")[0];
  const onHoliday = doctor.holidays.some(h => h.date === localDate);
  if (onHoliday) {
    const holiday = doctor.holidays.find(h => h.date === localDate);
    return { ok: false, reason: `On leave: ${holiday?.reason || "Holiday"}` };
  }
  return { ok: true };
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise(resolve => {
    if (window.Razorpay) { resolve(true); return; }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

// ─── PDF Receipt Generator ────────────────────────────────────────────────────
function generateReceiptPDF(result: BookingResult): void {
  const loadJsPDF = (): Promise<any> => {
    return new Promise(resolve => {
      if ((window as any).jspdf) { resolve((window as any).jspdf.jsPDF); return; }
      const script = document.createElement("script");
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
      script.onload = () => resolve((window as any).jspdf.jsPDF);
      document.body.appendChild(script);
    });
  };

  loadJsPDF().then(JsPDF => {
    const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    doc.setFillColor(37, 99, 235);
    doc.rect(0, 0, pageW, 50, "F");
    doc.setFillColor(99, 102, 241);
    doc.rect(0, 45, pageW, 8, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(255, 255, 255);
    doc.text("Meera Multispecialty Hospital", pageW / 2, 18, { align: "center" });
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.text("123 Medical Center Drive, Pune, Maharashtra 411001", pageW / 2, 27, { align: "center" });
    doc.text("Tel: +91-20-2567-8900 | support@meerahospital.com", pageW / 2, 34, { align: "center" });
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(255, 255, 255);
    doc.text("APPOINTMENT RECEIPT", pageW / 2, 43, { align: "center" });

    let y = 62;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.roundedRect(14, y - 4, pageW - 28, 12, 2, 2, "FD");
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(30, 41, 59);
    const apptDate = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    const apptTime = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    doc.text(`Receipt #${String(result.appointmentId).padStart(6, "0")}`, 20, y + 3);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated: ${apptDate} at ${apptTime}`, pageW - 20, y + 3, { align: "right" });

    y += 18;

    const drawSection = (title: string, yPos: number): number => {
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(191, 219, 254);
      doc.roundedRect(14, yPos, pageW - 28, 8, 1, 1, "FD");
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(29, 78, 216);
      doc.text(title, 20, yPos + 5.5);
      return yPos + 14;
    };

    const drawRow = (label: string, value: string, yPos: number, highlight = false): number => {
      if (highlight) {
        doc.setFillColor(240, 253, 244);
        doc.rect(14, yPos - 2, pageW - 28, 9, "F");
      }
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(71, 85, 105);
      doc.text(label, 22, yPos + 4);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(15, 23, 42);
      doc.text(value, pageW / 2, yPos + 4);
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(14, yPos + 7.5, pageW - 14, yPos + 7.5);
      return yPos + 10;
    };

    y = drawSection("PATIENT INFORMATION", y);
    y = drawRow("Full Name", result.patientName, y);
    y = drawRow("Patient Code", result.patientCode, y, true);
    y = drawRow("Phone", result.patientPhone, y);

    y += 4;
    y = drawSection("DOCTOR INFORMATION", y);
    y = drawRow("Doctor Name", result.doctorName, y);
    y = drawRow("Specialization", result.specialization || "General Medicine", y);

    y += 4;
    y = drawSection("APPOINTMENT DETAILS", y);
    const schedDate = new Date(result.scheduledAt);
    y = drawRow("Date", schedDate.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), y);
    y = drawRow("Time", schedDate.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }), y);
    y = drawRow("Status", "CONFIRMED & PAID", y, true);
    if (result.bedType) {
      const bedOpt = getBedOption(result.bedType);
      y = drawRow("Ward / Bed Type", bedOpt.label, y);
    }

    y += 4;
    y = drawSection("PAYMENT INFORMATION", y);
    y = drawRow("Consultation Fee", `Rs. ${Number(result.consultationFee).toFixed(2)}`, y);
    if (result.bedSurcharge && result.bedSurcharge > 0) {
      y = drawRow("Ward / Bed Charges", `Rs. ${Number(result.bedSurcharge).toFixed(2)}`, y);
    }
    y = drawRow("Payment Status", "PAID", y, true);
    if (result.razorpayPaymentId) y = drawRow("Payment ID", result.razorpayPaymentId, y);
    if (result.razorpayOrderId)   y = drawRow("Order ID", result.razorpayOrderId, y);
    y = drawRow("Payment Method", "Razorpay (UPI / Card / Net Banking)", y);

    y += 6;
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(14, y, pageW - 28, 16, 3, 3, "F");
    doc.setFontSize(13);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(255, 255, 255);
    doc.text("TOTAL PAID", 25, y + 10);
    doc.text(`Rs. ${Number(result.totalFee || result.consultationFee).toFixed(2)}`, pageW - 20, y + 10, { align: "right" });

    y += 24;
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(252, 211, 77);
    doc.setLineWidth(0.5);
    doc.roundedRect(14, y, pageW - 28, 22, 2, 2, "FD");
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(146, 64, 14);
    doc.text("IMPORTANT INFORMATION", 20, y + 6);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(120, 53, 15);
    doc.text("- Please arrive 15 minutes before your scheduled appointment time.", 20, y + 12);
    doc.text("- Carry this receipt and a valid photo ID for verification.", 20, y + 17);

    const footerY = pageH - 20;
    doc.setFillColor(37, 99, 235);
    doc.rect(0, footerY - 4, pageW, 1, "F");
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    doc.text("Thank you for choosing Meera Multispecialty Hospital.", pageW / 2, footerY + 2, { align: "center" });
    doc.text("For queries: +91-20-2567-8900 | emergency@meerahospital.com", pageW / 2, footerY + 8, { align: "center" });
    doc.text("This is a computer-generated receipt and does not require a signature.", pageW / 2, footerY + 14, { align: "center" });

    doc.save(`HealthOps-Receipt-Appt${result.appointmentId}.pdf`);
  });
}

// ─── Forgot Password Modal ────────────────────────────────────────────────────
function ForgotPasswordModal({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ fullName: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showPass, setShowPass] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) { setError("Please enter your email address."); return; }
    if (!EMAIL_RE.test(email.trim())) { setError("Please enter a valid email address."); return; }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/auth/forgot-password?email=${encodeURIComponent(email.trim())}`);
      if (res.status === 404) { setError("No account found with that email address."); setLoading(false); return; }
      if (!res.ok) throw new Error("Server error");
      const data = await res.json();
      setResult({ fullName: data.fullName, password: data.password });
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function copyPassword() {
    if (result) {
      navigator.clipboard.writeText(result.password).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[400] p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-xl dark:shadow-none dark:shadow-none dark:shadow-none max-w-md w-full border border-gray-100 dark:border-gray-700 overflow-hidden"
        style={{ animation: "slideUp 0.3s cubic-bezier(0.34,1.56,0.64,1)" }}>
        <div className="bg-gradient-to-br from-indigo-600 to-blue-700 p-6 text-white relative">
          <button onClick={onClose}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white dark:bg-gray-900/20 hover:bg-white dark:bg-gray-900/30 flex items-center justify-center text-white text-lg transition-colors">
            ×
          </button>
          <div className="w-14 h-14 bg-white dark:bg-gray-900/20 rounded-2xl flex items-center justify-center text-3xl mb-3">🔑</div>
          <h3 className="text-xl font-black">Forgot Password?</h3>
          <p className="text-blue-100 text-sm mt-1">Enter your email to retrieve your password</p>
        </div>
        <div className="p-6">
          {!result ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Email Address</label>
                <input type="email" className="w-full px-4 py-3 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-gray-50 dark:bg-gray-800"
                  placeholder="your@email.com" value={email}
                  onChange={e => { setEmail(e.target.value); setError(null); }} autoFocus />
              </div>
              {error && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
                  <span>⚠</span> {error}
                </div>
              )}
              <button type="submit" disabled={loading}
                className="w-full py-3 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2">
                {loading ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Looking up…</> : "Find My Password"}
              </button>
              <button type="button" onClick={onClose}
                className="w-full py-2.5 border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 dark:text-gray-500 rounded-xl text-sm hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800">Cancel</button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-xl flex-shrink-0">✅</div>
                <div>
                  <p className="font-bold text-emerald-800 text-sm">Account found!</p>
                  <p className="text-emerald-600 text-xs">Welcome back, {result.fullName}</p>
                </div>
              </div>
              <div className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-4">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Your Password</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 font-mono text-sm text-gray-800 dark:text-gray-100 min-h-[42px] flex items-center">
                    {showPass ? result.password : "•".repeat(Math.min(result.password.length, 12))}
                  </div>
                  <button onClick={() => setShowPass(v => !v)}
                    className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 flex items-center justify-center text-gray-600 dark:text-gray-300">
                    {showPass ? "🙈" : "👁️"}
                  </button>
                  <button onClick={copyPassword}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${copied ? "bg-emerald-100 text-emerald-700" : "bg-blue-50 hover:bg-blue-100 text-blue-700"}`}>
                    {copied ? "✓" : "📋"}
                  </button>
                </div>
                {copied && <p className="text-xs text-emerald-600 font-medium mt-1.5">Copied to clipboard!</p>}
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700">
                💡 Copy your password above, then close this to sign in.
              </div>
              <button onClick={onClose}
                className="w-full py-3 bg-gradient-to-r from-indigo-600 to-blue-600 text-white font-bold rounded-xl text-sm">
                Back to Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Bed Type Selector ────────────────────────────────────────────────────────
function BedTypeSelector({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = getBedOption(value);

  return (
    <div>
      <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">
        Ward / Bed Type
        <span className="ml-2 normal-case text-gray-400 dark:text-gray-500 font-normal">(optional — for admission)</span>
      </label>

      {/* Collapsed trigger */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center gap-3 p-3.5 rounded-xl border-2 text-left transition-all
          ${error ? "border-red-300 bg-red-50" : open ? "border-blue-400 bg-blue-50/50" : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-blue-300"}`}
      >
        <span className="text-2xl flex-shrink-0">{selected.icon}</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{selected.label}</p>
          {selected.surcharge > 0 && (
            <p className="text-xs text-emerald-600 font-medium">+Rs. {selected.surcharge} ward charges</p>
          )}
          {selected.surcharge === 0 && selected.key === "" && (
            <p className="text-xs text-gray-400 dark:text-gray-500">No extra ward charges</p>
          )}
        </div>
        {selected.tag && (
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${selected.tagColor}`}>{selected.tag}</span>
        )}
        <span className="text-gray-400 dark:text-gray-500 text-sm ml-1 flex-shrink-0">{open ? "▲" : "▼"}</span>
      </button>

      {/* Expanded panel */}
      {open && (
        <div className="mt-2 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-xl dark:shadow-none bg-white dark:bg-gray-900 overflow-hidden">
          {/* Header legend */}
          <div className="px-4 py-3 bg-gradient-to-r from-blue-600 to-indigo-700 text-white">
            <p className="text-xs font-bold uppercase tracking-widest opacity-80 mb-0.5">Select Ward / Bed Type</p>
            <p className="text-xs text-blue-100">Choose the type of care and bed required for this admission</p>
          </div>

          {/* Urgency groups */}
          <div className="p-3 space-y-1 max-h-96 overflow-y-auto">
            {/* Normal / Elective */}
            <p className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest px-2 pt-2 pb-1">Outpatient & Standard Admission</p>
            {BED_OPTIONS.filter(b => b.urgency === "normal").map(opt => (
              <BedOptionRow key={opt.key} opt={opt} selected={value === opt.key}
                onSelect={() => { onChange(opt.key); setOpen(false); }} />
            ))}

            <div className="h-px bg-gray-100 dark:bg-gray-700 my-2" />
            <p className="text-[10px] font-black text-orange-500 uppercase tracking-widest px-2 pb-1">🔴 High Dependency & Critical Care</p>
            {BED_OPTIONS.filter(b => b.urgency === "serious" || b.urgency === "critical").map(opt => (
              <BedOptionRow key={opt.key} opt={opt} selected={value === opt.key}
                onSelect={() => { onChange(opt.key); setOpen(false); }} />
            ))}
          </div>

          <div className="px-4 py-3 bg-amber-50 border-t border-amber-100">
            <p className="text-xs text-amber-700">
              ⚠ ICU, NICU & OT bookings are subject to availability confirmation by the hospital.
              Our team will contact you within 2 hours to confirm the reservation.
            </p>
          </div>
        </div>
      )}

      {error && <p className="text-red-500 text-xs mt-1">⚠ {error}</p>}
    </div>
  );
}

function BedOptionRow({
  opt,
  selected,
  onSelect,
}: {
  opt: typeof BED_OPTIONS[0];
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-all
        ${selected ? opt.activeColor + " border-2" : opt.color + " hover:border-gray-300"}`}
    >
      <span className="text-xl flex-shrink-0 w-7 text-center">{opt.icon}</span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{opt.label}</p>
          {opt.tag && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${opt.tagColor}`}>{opt.tag}</span>
          )}
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-0.5 leading-relaxed">{opt.description}</p>
      </div>
      <div className="flex-shrink-0 text-right">
        {opt.surcharge > 0 ? (
          <p className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-100">
            +Rs.{opt.surcharge}
          </p>
        ) : (
          <p className="text-xs text-gray-400 dark:text-gray-500 bg-gray-50 dark:bg-gray-800 px-2 py-1 rounded-lg">Free</p>
        )}
      </div>
      {selected && (
        <div className="w-5 h-5 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs flex-shrink-0">✓</div>
      )}
    </button>
  );
}

// ─── Doctor Card ──────────────────────────────────────────────────────────────
function DoctorCard({ doctor, selected, scheduledAt, onSelect }: {
  doctor: DoctorPublic; selected: boolean; scheduledAt: string; onSelect: () => void;
}) {
  const availability = scheduledAt ? isDoctorAvailable(doctor, scheduledAt) : null;
  const hasAvailability = doctor.availability.length > 0;

  return (
    <div onClick={() => availability?.ok !== false && hasAvailability && onSelect()}
      className={`relative p-4 rounded-2xl border-2 cursor-pointer transition-all duration-200 group
        ${selected ? "border-blue-500 bg-blue-50 shadow-md shadow-blue-100"
          : availability?.ok === false ? "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 opacity-60 cursor-not-allowed"
          : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-blue-300 hover:shadow-md"}`}>
      {selected && (
        <div className="absolute top-3 right-3 w-6 h-6 bg-blue-500 rounded-full flex items-center justify-center text-white text-xs font-bold">✓</div>
      )}
      <div className="flex items-start gap-3">
        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl flex-shrink-0 ${selected ? "bg-blue-100" : "bg-gradient-to-br from-blue-50 to-indigo-100"}`}>
          {getSpecIcon(doctor.specialization)}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-900 dark:text-gray-100 text-sm">Dr. {doctor.name}</p>
          <p className="text-xs text-blue-600 font-semibold mt-0.5">{doctor.specialization || "General"}</p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full font-semibold">
              Rs. {Number(doctor.consultationFee).toFixed(0)} / visit
            </span>
          </div>
          {doctor.availability.length > 0 ? (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {doctor.availability.slice(0, 3).map(a => (
                <span key={a.id} className="text-[10px] bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 px-1.5 py-0.5 rounded-full">
                  {DAY_SHORT[a.dayOfWeek]}
                </span>
              ))}
              {doctor.availability.length > 3 && <span className="text-[10px] text-gray-400 dark:text-gray-500">+{doctor.availability.length - 3}</span>}
            </div>
          ) : <p className="text-xs text-red-400 mt-1">No schedule set</p>}
          {scheduledAt && availability && (
            <div className={`mt-1.5 text-xs font-semibold flex items-center gap-1 ${availability.ok ? "text-emerald-600" : "text-red-500"}`}>
              {availability.ok ? "✓ Available on selected date" : availability.reason}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Doctor Picker Modal ──────────────────────────────────────────────────────
function DoctorPickerModal({ doctors, selectedId, scheduledAt, onSelect, onClose }: {
  doctors: DoctorPublic[]; selectedId: number | null; scheduledAt: string;
  onSelect: (id: number) => void; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filterSpec, setFilterSpec] = useState("all");
  const specializations = ["all", ...Array.from(new Set(doctors.map(d => d.specialization).filter(Boolean)))];
  const filtered = doctors.filter(d => {
    const matchesSearch = d.name.toLowerCase().includes(search.toLowerCase()) || d.specialization.toLowerCase().includes(search.toLowerCase());
    const matchesSpec = filterSpec === "all" || d.specialization === filterSpec;
    return matchesSearch && matchesSpec;
  });
  const sorted = [...filtered].sort((a, b) => {
    if (!scheduledAt) return 0;
    const aOk = isDoctorAvailable(a, scheduledAt).ok ? 1 : 0;
    const bOk = isDoctorAvailable(b, scheduledAt).ok ? 1 : 0;
    return bOk - aOk;
  });

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[300] p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-xl dark:shadow-none dark:shadow-none dark:shadow-none w-full max-w-2xl flex flex-col max-h-[85vh]"
        style={{ animation: "slideUp 0.25s cubic-bezier(0.34,1.56,0.64,1)" }}>
        <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex-shrink-0">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-xl font-black text-gray-900 dark:text-gray-100">Choose Your Doctor</h3>
              <p className="text-sm text-gray-400 dark:text-gray-500 mt-0.5">{scheduledAt ? `Checking for ${new Date(scheduledAt).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}` : "Select a date first to check availability"}</p>
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 flex items-center justify-center text-gray-500 dark:text-gray-400 dark:text-gray-500 text-lg">×</button>
          </div>
          <div className="relative mb-3">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500 text-sm">🔍</span>
            <input className="w-full pl-9 pr-4 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
              placeholder="Search by name or specialization…" value={search} onChange={e => setSearch(e.target.value)} autoFocus />
          </div>
          <div className="flex gap-2 flex-wrap">
            {specializations.map(s => (
              <button key={s} onClick={() => setFilterSpec(s)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${filterSpec === s ? "bg-blue-600 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200"}`}>
                {s === "all" ? "All Specialties" : s}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-y-auto flex-1 p-4">
          {sorted.length === 0
            ? <div className="text-center py-12 text-gray-400 dark:text-gray-500"><p className="text-4xl mb-2">👨‍⚕️</p><p>No doctors found</p></div>
            : <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sorted.map(d => (
                  <DoctorCard key={d.id} doctor={d} selected={selectedId === d.id} scheduledAt={scheduledAt}
                    onSelect={() => { onSelect(d.id); onClose(); }} />
                ))}
              </div>
          }
        </div>
        <div className="px-6 py-4 border-t bg-gray-50 dark:bg-gray-800 rounded-b-3xl flex-shrink-0">
          <p className="text-xs text-gray-400 dark:text-gray-500 text-center">Fees shown are per consultation · ✓ Green = Available on selected date</p>
        </div>
      </div>
    </div>
  );
}

// ─── Payment Confirmation Modal ───────────────────────────────────────────────
function PaymentConfirmModal({ doctor, form, onPay, onCancel, loading }: {
  doctor: DoctorPublic; form: BookingForm;
  onPay: () => void; onCancel: () => void; loading: boolean;
}) {
  const schedDate = new Date(form.scheduledAt);
  const bedOpt = getBedOption(form.bedType);
  const consultFee = Number(doctor.consultationFee);
  const bedSurcharge = bedOpt.surcharge;
  const totalFee = consultFee + bedSurcharge;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[300] p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-xl dark:shadow-none dark:shadow-none dark:shadow-none w-full max-w-md border border-gray-100 dark:border-gray-700"
        style={{ animation: "slideUp 0.3s cubic-bezier(0.34,1.56,0.64,1)" }}>
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 rounded-t-3xl p-6 text-white text-center">
          <div className="w-16 h-16 bg-white dark:bg-gray-900/20 rounded-2xl flex items-center justify-center text-3xl mx-auto mb-3">💳</div>
          <h3 className="text-xl font-black">Confirm & Pay</h3>
          <p className="text-blue-100 text-sm mt-1">Review your appointment details</p>
        </div>
        <div className="p-6 space-y-4">
          <div className="bg-gray-50 dark:bg-gray-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center text-xl flex-shrink-0">{getSpecIcon(doctor.specialization)}</div>
              <div>
                <p className="font-bold text-gray-900 dark:text-gray-100">Dr. {doctor.name}</p>
                <p className="text-xs text-blue-600 font-semibold">{doctor.specialization}</p>
              </div>
            </div>
            <div className="h-px bg-gray-200" />
            {[
              { l: "Patient", v: form.patientName },
              { l: "Phone", v: form.patientPhone },
              { l: "Date", v: schedDate.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) },
              { l: "Time", v: schedDate.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) },
            ].map(row => (
              <div key={row.l} className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">{row.l}</span>
                <span className="font-semibold text-gray-800 dark:text-gray-100 text-right max-w-[55%]">{row.v}</span>
              </div>
            ))}
            {form.reason && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">Reason</span>
                <span className="font-semibold text-gray-800 dark:text-gray-100 text-right max-w-[55%]">{form.reason}</span>
              </div>
            )}
            {form.bedType && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">Ward / Bed</span>
                <span className="flex items-center gap-1.5 font-semibold text-gray-800 dark:text-gray-100">
                  <span>{bedOpt.icon}</span>
                  <span className="text-right max-w-[40%] leading-tight">{bedOpt.label}</span>
                </span>
              </div>
            )}
          </div>

          {/* Fee breakdown */}
          <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-600 dark:text-gray-300">Consultation Fee</span>
              <span className="font-semibold text-gray-800 dark:text-gray-100">Rs. {consultFee.toFixed(0)}</span>
            </div>
            {bedSurcharge > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-300">{bedOpt.icon} {bedOpt.label}</span>
                <span className="font-semibold text-gray-800 dark:text-gray-100">+ Rs. {bedSurcharge.toFixed(0)}</span>
              </div>
            )}
            <div className="h-px bg-emerald-200 my-1" />
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-gray-700">Total Amount</p>
                <p className="text-xs text-gray-400 dark:text-gray-500">Paid securely via Razorpay</p>
              </div>
              <p className="text-2xl font-black text-emerald-700">Rs. {totalFee.toFixed(0)}</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-gray-400 dark:text-gray-500">
            <span>Secured by</span>
            <span className="font-bold text-blue-700 text-sm">Razorpay</span>
            <span>· UPI, Cards, Net Banking</span>
          </div>
          <div className="flex gap-3 pt-1">
            <button onClick={onCancel} disabled={loading}
              className="flex-1 py-3 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800 disabled:opacity-50">Go Back</button>
            <button onClick={onPay} disabled={loading}
              className="flex-1 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 text-white font-black rounded-2xl text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-200">
              {loading ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Processing…</> : `Pay Rs. ${totalFee.toFixed(0)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Booking Success Modal ────────────────────────────────────────────────────
function BookingSuccess({ result, onClose }: { result: BookingResult; onClose: () => void }) {
  const [downloading, setDownloading] = useState(false);
  const bedOpt = getBedOption(result.bedType);
  const handleDownload = () => {
    setDownloading(true);
    try { generateReceiptPDF(result); }
    finally { setTimeout(() => setDownloading(false), 2000); }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[300] p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-xl dark:shadow-none dark:shadow-none dark:shadow-none max-w-md w-full border border-gray-100 dark:border-gray-700 overflow-hidden"
        style={{ animation: "slideUp 0.35s cubic-bezier(0.34,1.56,0.64,1)" }}>
        <div className="bg-gradient-to-br from-emerald-500 to-teal-600 p-8 text-center relative overflow-hidden">
          <div className="absolute inset-0 opacity-10">
            <div className="absolute top-0 left-0 w-32 h-32 bg-white dark:bg-gray-900 rounded-full -translate-x-1/2 -translate-y-1/2" />
            <div className="absolute bottom-0 right-0 w-48 h-48 bg-white dark:bg-gray-900 rounded-full translate-x-1/4 translate-y-1/4" />
          </div>
          <div className="relative">
            <div className="w-20 h-20 bg-white dark:bg-gray-900 rounded-full flex items-center justify-center text-4xl mx-auto mb-4 shadow-lg">🎉</div>
            <h3 className="text-2xl font-black text-white">Appointment Booked!</h3>
            <p className="text-emerald-100 mt-1 text-sm">Payment received · Confirmation ready</p>
          </div>
        </div>
        <div className="p-6 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-blue-50 rounded-2xl p-3 text-center">
              <p className="text-xs text-blue-500 font-semibold uppercase tracking-wide">Appointment</p>
              <p className="text-xl font-black text-blue-700">#{result.appointmentId}</p>
            </div>
            <div className="bg-emerald-50 rounded-2xl p-3 text-center">
              <p className="text-xs text-emerald-500 font-semibold uppercase tracking-wide">Patient Code</p>
              <p className="text-xl font-black text-emerald-700 font-mono">{result.patientCode}</p>
            </div>
          </div>
          <div className="bg-gray-50 dark:bg-gray-800 rounded-2xl p-4 space-y-2.5">
            {[
              { l: "Patient", v: result.patientName },
              { l: "Doctor", v: result.doctorName },
              { l: "Specialization", v: result.specialization },
              { l: "Date & Time", v: new Date(result.scheduledAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) },
            ].map(row => (
              <div key={row.l} className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">{row.l}</span>
                <span className="font-semibold text-gray-900 dark:text-gray-100">{row.v}</span>
              </div>
            ))}
            {result.bedType && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">Ward / Bed</span>
                <span className="font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
                  {bedOpt.icon} {bedOpt.label}
                </span>
              </div>
            )}
            <div className="h-px bg-gray-200" />
            <div className="flex justify-between text-sm">
              <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">Consultation Fee</span>
              <span className="font-semibold text-gray-900 dark:text-gray-100">Rs. {Number(result.consultationFee).toFixed(2)}</span>
            </div>
            {result.bedSurcharge > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">Ward Charges</span>
                <span className="font-semibold text-gray-900 dark:text-gray-100">Rs. {Number(result.bedSurcharge).toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold">
              <span className="text-gray-700">Total Paid</span>
              <span className="text-emerald-700">Rs. {Number(result.totalFee || result.consultationFee).toFixed(2)}</span>
            </div>
            {result.razorpayPaymentId && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">Payment ID</span>
                <span className="font-mono text-xs text-gray-600 dark:text-gray-300">{result.razorpayPaymentId.slice(0, 20)}…</span>
              </div>
            )}
          </div>
          {result.bedType && ["ICU","NICU","OPERATION_THEATER"].includes(result.bedType) && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex gap-2">
              <span className="text-base flex-shrink-0">⚠️</span>
              <span>Your <strong>{bedOpt.label}</strong> request is pending confirmation. Our team will call within 2 hours to confirm availability.</span>
            </div>
          )}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
            Note your Patient Code: <strong>{result.patientCode}</strong> — you will need it for future visits.
          </div>
          <button onClick={handleDownload} disabled={downloading}
            className="w-full py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 text-white font-bold rounded-2xl flex items-center justify-center gap-2 text-sm">
            {downloading ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Generating PDF…</> : "Download Receipt (PDF)"}
          </button>
          <button onClick={onClose} className="w-full py-3 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 rounded-2xl font-semibold text-sm hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800">Done</button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Login Page ──────────────────────────────────────────────────────────
export default function Login({ dark, onToggleDark }: { dark: boolean; onToggleDark: () => void }) {
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr]           = useState<string | null>(null);
  const [loading, setLoading]   = useState(false);
  const [showForgot, setShowForgot] = useState(false);

  const [doctors, setDoctors]               = useState<DoctorPublic[]>([]);
  const [doctorsLoading, setDoctorsLoading] = useState(false);
  const [showDoctorPicker, setShowDoctorPicker] = useState(false);

  const [showPaymentConfirm, setShowPaymentConfirm] = useState(false);
  const [paymentLoading, setPaymentLoading]         = useState(false);
  const [bookingSuccess, setBookingSuccess]         = useState<BookingResult | null>(null);
  const [bookingError, setBookingError]             = useState<string | null>(null);

  const [form, setForm] = useState<BookingForm>({
    patientName: "", patientPhone: "", doctorId: null, scheduledAt: "", reason: "", bedType: "",
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const [contactForm, setContactForm] = useState({ firstName: "", lastName: "", email: "", phone: "", department: "", message: "" });
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactSuccess, setContactSuccess] = useState(false);

  const { login } = useAuth();
  const nav = useNavigate();

  useEffect(() => {
    setDoctorsLoading(true);
    fetch("/api/public/doctors")
      .then(r => r.json())
      .then(data => setDoctors(Array.isArray(data) ? data : []))
      .catch(() => setDoctors([]))
      .finally(() => setDoctorsLoading(false));
  }, []);

  const selectedDoctor = doctors.find(d => d.id === form.doctorId) || null;
  const selectedBedOpt = getBedOption(form.bedType);
  const totalFee = selectedDoctor
    ? Number(selectedDoctor.consultationFee) + selectedBedOpt.surcharge
    : 0;

  // ─── Login submit ────────────────────────────────────────────────────────
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!email.trim()) { setErr("Please enter your email address."); return; }
    if (!EMAIL_RE.test(email.trim())) { setErr("Please enter a valid email address."); return; }
    if (!password) { setErr("Please enter your password."); return; }
    setLoading(true);
    try {
      const { data } = await api.post("/auth/login", { email: email.trim(), password });
      login({ fullName: data.fullName, role: data.role, token: data.token });
      nav("/");
    } catch (e: any) {
      if (e.response?.status === 403) {
        setErr(e.response?.data?.message || "Your account has been disabled. Please contact your administrator.");
      } else if (e.response?.status === 401) {
        setErr(e.response?.data?.message || "Invalid email or password.");
      } else {
        setErr("Login failed. Please try again.");
      }
    } finally { setLoading(false); }
  }

  // ─── Booking validation ──────────────────────────────────────────────────
  function validateBooking(): boolean {
    const errs: Record<string, string> = {};

    if (!form.patientName.trim()) {
      errs.patientName = "Full name is required";
    } else if (form.patientName.trim().length < 2) {
      errs.patientName = "Name must be at least 2 characters";
    } else if (!NAME_RE.test(form.patientName.trim())) {
      errs.patientName = "Name should only contain letters, spaces, dots or hyphens";
    }

    if (!form.patientPhone.trim()) {
      errs.patientPhone = "Mobile number is required";
    } else if (!PHONE_RE.test(cleanPhone(form.patientPhone))) {
      errs.patientPhone = "Enter a valid 10-digit Indian mobile number (e.g. 9876543210)";
    }

    if (!form.doctorId) {
      errs.doctorId = "Please select a doctor";
    }

    if (!form.scheduledAt) {
      errs.scheduledAt = "Please select a date and time";
    } else if (new Date(form.scheduledAt) <= new Date()) {
      errs.scheduledAt = "Appointment must be scheduled in the future";
    } else if (form.doctorId && selectedDoctor) {
      const avCheck = isDoctorAvailable(selectedDoctor, form.scheduledAt);
      if (!avCheck.ok) errs.scheduledAt = avCheck.reason || "Doctor not available on selected date";
    }

    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function handleBookNow(e: React.FormEvent) {
    e.preventDefault();
    setBookingError(null);
    if (!validateBooking()) return;
    setShowPaymentConfirm(true);
  }

  async function handlePay() {
    if (!selectedDoctor) return;
    setPaymentLoading(true);
    setBookingError(null);
    try {
      const loaded = await loadRazorpayScript();
      if (!loaded) { setBookingError("Failed to load payment gateway. Please check your connection."); setPaymentLoading(false); return; }

      const orderRes = await fetch("/api/public/create-payment-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: form.doctorId,
          patientName: form.patientName,
          patientPhone: form.patientPhone,
          bedType: form.bedType || null,
        }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) { setBookingError(orderData.message || "Could not create payment order."); setPaymentLoading(false); return; }

      setPaymentLoading(false);
      setShowPaymentConfirm(false);

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "Meera Multispecialty Hospital",
        description: `Consultation with Dr. ${selectedDoctor.name}`,
        order_id: orderData.orderId,
        prefill: { name: form.patientName, contact: form.patientPhone },
        theme: { color: "#2563EB" },
        handler: async function (response: any) {
          await confirmBooking(response.razorpay_payment_id, response.razorpay_order_id, response.razorpay_signature);
        },
        modal: { ondismiss: () => setBookingError("Payment was cancelled. Please try again.") }
      };
      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err: any) {
      setBookingError(err.message || "Payment failed. Please try again.");
      setPaymentLoading(false);
    }
  }

  async function confirmBooking(paymentId: string, orderId: string, signature: string) {
    try {
      const res = await fetch("/api/public/book-appointment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientName: form.patientName.trim(),
          patientPhone: cleanPhone(form.patientPhone),
          doctorId: form.doctorId,
          scheduledAt: new Date(form.scheduledAt).toISOString(),
          reason: form.reason.trim(),
          bedType: form.bedType || null,
          razorpayPaymentId: paymentId,
          razorpayOrderId: orderId,
          razorpaySignature: signature,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setBookingError(data.message || "Booking failed after payment. Please contact support."); return; }
      setBookingSuccess(data);
      setForm({ patientName: "", patientPhone: "", doctorId: null, scheduledAt: "", reason: "", bedType: "" });
      setFormErrors({});
    } catch { setBookingError("Network error. Please contact support."); }
  }

  // ─── Contact form ────────────────────────────────────────────────────────
  function validateContact(): boolean {
    const errs: Record<string, string> = {};
    if (!contactForm.firstName.trim()) errs.firstName = "First name is required";
    else if (contactForm.firstName.trim().length < 2) errs.firstName = "At least 2 characters required";
    if (!contactForm.lastName.trim()) errs.lastName = "Last name is required";
    if (!contactForm.email.trim()) errs.email = "Email address is required";
    else if (!EMAIL_RE.test(contactForm.email.trim())) errs.email = "Enter a valid email address";
    if (contactForm.phone.trim()) {
      const ph = cleanPhone(contactForm.phone);
      if (!PHONE_RE.test(ph) && !/^\+\d{10,13}$/.test(contactForm.phone.replace(/\s/g, ''))) {
        errs.phone = "Enter a valid phone number";
      }
    }
    if (!contactForm.department) errs.department = "Please select a department";
    if (!contactForm.message.trim()) errs.message = "Message is required";
    else if (contactForm.message.trim().length < 10) errs.message = "Message must be at least 10 characters";
    setContactErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validateContact()) return;
    setContactSubmitting(true);
    setContactErrors({});
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: contactForm.firstName.trim(),
          lastName:  contactForm.lastName.trim(),
          email:     contactForm.email.trim(),
          phone:     contactForm.phone.trim() || null,
          department: contactForm.department,
          message:   contactForm.message.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setContactErrors({ _general: data.message || "Failed to send message. Please try again." });
      } else {
        setContactSuccess(true);
        setContactForm({ firstName: "", lastName: "", email: "", phone: "", department: "", message: "" });
        setTimeout(() => setContactSuccess(false), 6000);
      }
    } catch {
      setContactErrors({ _general: "Network error. Please check your connection and try again." });
    } finally {
      setContactSubmitting(false);
    }
  }

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });

  const inp    = `w-full px-4 py-3 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all bg-white dark:bg-gray-900`;
  const inpErr = `w-full px-4 py-3 border border-red-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-400 transition-all bg-red-50`;
  const cInp   = `w-full px-4 py-3 border border-gray-500 rounded-lg bg-gray-600 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500`;
  const cInpE  = `w-full px-4 py-3 border border-red-400 rounded-lg bg-red-900/30 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-red-400`;

  return (
    <div className="min-h-screen w-full">
      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(24px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>

      {showForgot && <ForgotPasswordModal onClose={() => setShowForgot(false)} />}
      {showDoctorPicker && (
        <DoctorPickerModal doctors={doctors} selectedId={form.doctorId} scheduledAt={form.scheduledAt}
          onSelect={id => setForm(f => ({ ...f, doctorId: id }))} onClose={() => setShowDoctorPicker(false)} />
      )}
      {showPaymentConfirm && selectedDoctor && (
        <PaymentConfirmModal doctor={selectedDoctor} form={form}
          onPay={handlePay} onCancel={() => setShowPaymentConfirm(false)} loading={paymentLoading} />
      )}
      {bookingSuccess && (
        <BookingSuccess result={bookingSuccess} onClose={() => setBookingSuccess(null)} />
      )}

      {/* ── Top Navbar ── */}
      <header className="fixed top-0 left-0 w-full flex justify-between items-center px-10 py-5 z-20 bg-white/90 backdrop-blur-md shadow-sm">
        <h1 className="text-xl md:text-2xl font-black text-gray-800">🏥 Meera Multispecialty Hospital</h1>
        <nav className="space-x-6 text-gray-600 font-medium hidden md:flex items-center">
          <button onClick={() => scrollTo("about")} className="hover:text-blue-600 transition text-sm">About Us</button>
          <button onClick={() => scrollTo("services")} className="hover:text-blue-600 transition text-sm">Services</button>
          <button onClick={() => scrollTo("book-appointment")} className="text-sm bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl font-semibold transition-colors">Book Appointment</button>
          <button onClick={() => scrollTo("contact")} className="hover:text-blue-600 transition text-sm">Contact</button>
          <button
            onClick={onToggleDark}
            className="w-9 h-9 flex items-center justify-center rounded-xl border border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100 transition-colors"
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {dark ? '☀️' : '🌙'}
          </button>
        </nav>
      </header>

      {/* ── Hero + Login ── */}
      <div className="flex flex-col lg:flex-row min-h-screen pt-16">
        <div className="relative lg:w-1/2 bg-cover bg-center min-h-[400px] lg:min-h-screen"
          style={{ backgroundImage: "url('https://www.lakeshoresurgerycenter.com/wp-content/uploads/PAS_7350-1-1200x801.jpg')" }}>
          <div className="absolute inset-0 bg-blue-900 bg-opacity-70 flex flex-col justify-center items-center text-center p-8">
            <h2 className="text-4xl md:text-6xl font-bold text-white mb-6 drop-shadow-lg">Caring for Life</h2>
            <p className="text-blue-100 text-xl max-w-lg leading-relaxed mb-8">Excellence in healthcare, compassion in service.</p>
            <button onClick={() => scrollTo("book-appointment")}
              className="px-8 py-3.5 bg-white dark:bg-gray-900 text-blue-700 font-bold rounded-2xl shadow-xl dark:shadow-none hover:scale-105 transition-transform text-base">Book an Appointment</button>
          </div>
        </div>

        {/* Login Card */}
        <div className="flex w-full lg:w-1/2 items-center justify-center p-8 bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-8 w-full max-w-lg border border-gray-100 dark:border-gray-700">
            <div className="text-center mb-8">
              <h2 className="text-3xl font-bold text-gray-800 dark:text-gray-100">Doctors & Staff Login</h2>
              <p className="text-gray-400 dark:text-gray-500 text-sm mt-1">Sign in to access your dashboard</p>
            </div>
            <form className="space-y-5" onSubmit={submit}>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Email Address</label>
                <input type="email" className={`${inp} border-gray-300`} placeholder="Enter your email"
                  value={email} onChange={e => { setEmail(e.target.value); setErr(null); }} disabled={loading} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Password</label>
                <div className="relative">
                  <input type={showPassword ? "text" : "password"} className={`${inp} border-gray-300 pr-11`}
                    placeholder="Enter your password" value={password}
                    onChange={e => { setPassword(e.target.value); setErr(null); }} disabled={loading} />
                  <button type="button" onClick={() => setShowPassword(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:text-gray-300 text-lg" tabIndex={-1}>
                    {showPassword ? "🙈" : "👁️"}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-end text-sm">
                <button type="button" onClick={() => setShowForgot(true)}
                  className="text-blue-600 hover:text-blue-800 font-semibold transition-colors">Forgot password?</button>
              </div>
              {err && (
                <div className={`px-4 py-3 rounded-xl text-sm flex items-start gap-2 border
                  ${err.includes("disabled") ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-red-50 border-red-200 text-red-700"}`}>
                  <span className="flex-shrink-0 mt-0.5">{err.includes("disabled") ? "⚠️" : "⚠"}</span>
                  <span>{err}</span>
                </div>
              )}
              <button type="submit" disabled={loading}
                className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold rounded-xl flex items-center justify-center gap-2">
                {loading && <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                {loading ? "Signing in…" : "Sign In →"}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* ── Book Appointment ── */}
      <section id="book-appointment" className="py-20 bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 relative overflow-hidden">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-10 left-10 w-72 h-72 bg-white dark:bg-gray-900 rounded-full blur-3xl" />
          <div className="absolute bottom-10 right-10 w-96 h-96 bg-indigo-300 rounded-full blur-3xl" />
        </div>
        <div className="container mx-auto px-6 relative z-10">
          <div className="text-center mb-12">
            <span className="inline-block bg-white dark:bg-gray-900/20 text-white text-xs font-bold uppercase tracking-widest px-4 py-2 rounded-full mb-4 backdrop-blur-sm border border-white/30">
              Secure Online Booking
            </span>
            <h2 className="text-4xl md:text-5xl font-black text-white mb-4">Book an Appointment</h2>
            <p className="text-blue-100 text-lg max-w-2xl mx-auto">Schedule your visit, reserve the right ward/bed, and pay securely via Razorpay. Get an instant PDF receipt!</p>
          </div>

          <div className="max-w-2xl mx-auto">
            <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-2xl overflow-hidden">
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-gray-800 dark:to-gray-800 px-8 py-6 border-b border-gray-100 dark:border-gray-700">
                <h3 className="text-xl font-black text-gray-900 dark:text-gray-100">Patient Appointment Form</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Fill in your details and pick a convenient time · Pay securely via Razorpay</p>
              </div>

              <form className="p-8 space-y-5" onSubmit={handleBookNow}>

                {/* Name + Phone */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Full Name <span className="text-red-500">*</span></label>
                    <input className={formErrors.patientName ? inpErr : `${inp} border-gray-200 dark:border-gray-700`}
                      placeholder="e.g. Ramesh Sharma" value={form.patientName}
                      onChange={e => { setForm(f => ({ ...f, patientName: e.target.value })); setFormErrors(x => ({ ...x, patientName: "" })); }} />
                    {formErrors.patientName && <p className="text-red-500 text-xs mt-1">⚠ {formErrors.patientName}</p>}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Mobile Number <span className="text-red-500">*</span></label>
                    <input className={formErrors.patientPhone ? inpErr : `${inp} border-gray-200 dark:border-gray-700`}
                      placeholder="e.g. 9876543210" value={form.patientPhone} maxLength={10}
                      onChange={e => { const v = e.target.value.replace(/\D/g, ''); setForm(f => ({ ...f, patientPhone: v })); setFormErrors(x => ({ ...x, patientPhone: "" })); }} />
                    {formErrors.patientPhone && <p className="text-red-500 text-xs mt-1">⚠ {formErrors.patientPhone}</p>}
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">10-digit Indian mobile number</p>
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Preferred Date & Time <span className="text-red-500">*</span></label>
                  <input type="datetime-local" className={formErrors.scheduledAt ? inpErr : `${inp} border-gray-200 dark:border-gray-700`}
                    value={form.scheduledAt} min={new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16)}
                    onChange={e => { setForm(f => ({ ...f, scheduledAt: e.target.value })); setFormErrors(x => ({ ...x, scheduledAt: "" })); }} />
                  {formErrors.scheduledAt && <p className="text-red-500 text-xs mt-1">⚠ {formErrors.scheduledAt}</p>}
                  {form.scheduledAt && !formErrors.scheduledAt && (
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
                      {new Date(form.scheduledAt).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                      {" · "}{new Date(form.scheduledAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  )}
                </div>

                {/* Doctor picker */}
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Select Doctor <span className="text-red-500">*</span></label>
                  {selectedDoctor ? (
                    <div className={`flex items-center gap-3 p-4 rounded-2xl border-2 cursor-pointer
                      ${form.scheduledAt && !isDoctorAvailable(selectedDoctor, form.scheduledAt).ok ? "border-red-300 bg-red-50" : "border-blue-300 bg-blue-50"}`}
                      onClick={() => setShowDoctorPicker(true)}>
                      <div className="w-12 h-12 rounded-xl bg-white dark:bg-gray-900 flex items-center justify-center text-2xl shadow-sm dark:shadow-none dark:shadow-none flex-shrink-0">{getSpecIcon(selectedDoctor.specialization)}</div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-gray-900 dark:text-gray-100">Dr. {selectedDoctor.name}</p>
                        <p className="text-xs text-blue-600 font-semibold">{selectedDoctor.specialization}</p>
                        <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          Rs. {Number(selectedDoctor.consultationFee).toFixed(0)} consultation fee
                        </span>
                        {form.scheduledAt && (
                          <p className={`text-xs mt-0.5 font-semibold ${isDoctorAvailable(selectedDoctor, form.scheduledAt).ok ? "text-emerald-600" : "text-red-500"}`}>
                            {isDoctorAvailable(selectedDoctor, form.scheduledAt).ok ? "✓ Available on selected date" : isDoctorAvailable(selectedDoctor, form.scheduledAt).reason}
                          </p>
                        )}
                      </div>
                      <button type="button" className="text-xs text-blue-600 font-semibold bg-white dark:bg-gray-900 px-3 py-1.5 rounded-lg border border-blue-200 hover:bg-blue-50 flex-shrink-0">Change</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setShowDoctorPicker(true)} disabled={doctorsLoading}
                      className={`w-full p-4 rounded-2xl border-2 border-dashed transition-all text-left flex items-center gap-3
                        ${formErrors.doctorId ? "border-red-300 bg-red-50" : "border-gray-300 bg-gray-50 dark:bg-gray-800 hover:border-blue-400 hover:bg-blue-50"}`}>
                      <div className="w-12 h-12 rounded-xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-2xl flex-shrink-0">{doctorsLoading ? "⏳" : "👨‍⚕️"}</div>
                      <div>
                        <p className="font-semibold text-gray-600 dark:text-gray-300">{doctorsLoading ? "Loading doctors…" : "Click to choose a doctor"}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{doctors.length > 0 ? `${doctors.length} specialist(s) available` : "See all available specialists"}</p>
                      </div>
                      {!doctorsLoading && <span className="ml-auto text-blue-500 text-lg">→</span>}
                    </button>
                  )}
                  {formErrors.doctorId && <p className="text-red-500 text-xs mt-1">⚠ {formErrors.doctorId}</p>}
                </div>

                {/* ── Bed Type Selector ── */}
                <BedTypeSelector
                  value={form.bedType}
                  onChange={v => setForm(f => ({ ...f, bedType: v }))}
                  error={formErrors.bedType}
                />

                {/* Reason */}
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Reason for Visit</label>
                  <textarea className={`${inp} border-gray-200 dark:border-gray-700 resize-none`} rows={2}
                    placeholder="Briefly describe your symptoms or reason (optional)"
                    value={form.reason} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} />
                </div>

                {bookingError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm flex items-start gap-2">
                    <span className="flex-shrink-0 mt-0.5">⚠</span><span>{bookingError}</span>
                  </div>
                )}

                {/* Fee summary */}
                {selectedDoctor && (
                  <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-4 space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-600 dark:text-gray-300">Consultation Fee</span>
                      <span className="font-semibold text-gray-800 dark:text-gray-100">Rs. {Number(selectedDoctor.consultationFee).toFixed(0)}</span>
                    </div>
                    {selectedBedOpt.surcharge > 0 && (
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-gray-600 dark:text-gray-300">{selectedBedOpt.icon} {selectedBedOpt.label}</span>
                        <span className="font-semibold text-gray-800 dark:text-gray-100">+ Rs. {selectedBedOpt.surcharge}</span>
                      </div>
                    )}
                    <div className="h-px bg-emerald-200" />
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-bold text-gray-700">Total</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">Paid securely via Razorpay</p>
                      </div>
                      <p className="text-2xl font-black text-emerald-700">Rs. {totalFee.toFixed(0)}</p>
                    </div>
                  </div>
                )}

                <button type="submit"
                  className="w-full py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black rounded-2xl text-base flex items-center justify-center gap-2 shadow-lg shadow-blue-200 transition-all hover:shadow-xl dark:shadow-none hover:scale-[1.02]">
                  {selectedDoctor
                    ? `Proceed to Pay Rs. ${totalFee.toFixed(0)}`
                    : "Book Appointment"}
                </button>
                <div className="flex items-center justify-center gap-4 text-xs text-gray-400 dark:text-gray-500">
                  <span>🔒 Razorpay Secured</span><span>·</span><span>📄 Instant PDF Receipt</span><span>·</span><span>✅ Instant Confirmation</span>
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* ── About ── */}
      <section id="about" className="py-20 bg-white dark:bg-gray-900">
        <div className="container mx-auto px-6">
          <h2 className="text-4xl font-bold text-gray-800 dark:text-gray-100 mb-6 text-center">About Meera Multispecialty Hospital</h2>
          <p className="text-lg text-gray-600 dark:text-gray-300 text-center mb-12 max-w-3xl mx-auto">Established with a vision to provide comprehensive healthcare services with compassion and excellence.</p>
          <div className="grid md:grid-cols-3 gap-8">
            {[
              { icon: "🏥", title: "2+ Years of Excellence", desc: "Serving the community with dedication and advanced medical care since 2023." },
              { icon: "👨‍⚕️", title: "Expert Medical Team", desc: "Board-certified specialists and experienced healthcare professionals." },
              { icon: "⚡", title: "24/7 Emergency Care", desc: "Round-the-clock emergency services with state-of-the-art equipment." },
            ].map(c => (
              <div key={c.title} className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-lg hover:shadow-xl transition-all border border-gray-100 dark:border-gray-700 text-center">
                <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center text-blue-600 dark:text-blue-300 text-xl mb-4 mx-auto">{c.icon}</div>
                <h3 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-3">{c.title}</h3>
                <p className="text-gray-600 dark:text-gray-300">{c.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Services ── */}
      <section id="services" className="py-20 bg-gradient-to-br from-gray-50 to-blue-50 dark:from-gray-900 dark:to-gray-800">
        <div className="container mx-auto px-6">
          <h2 className="text-4xl font-bold text-gray-800 dark:text-gray-100 mb-6 text-center">Our Medical Services</h2>
          <p className="text-lg text-gray-600 dark:text-gray-300 text-center mb-12 max-w-3xl mx-auto">Comprehensive healthcare across multiple specialties.</p>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {[
              { icon: "❤️", title: "Cardiology",  description: "Advanced cardiac care.",   services: ["Cardiac Catheterization","Angioplasty","Heart Surgery","ECG"] },
              { icon: "🧠", title: "Neurology",   description: "Brain and spine care.",    services: ["Brain Surgery","Stroke Treatment","Epilepsy","Rehabilitation"] },
              { icon: "🦴", title: "Orthopedics", description: "Bone and joint care.",     services: ["Joint Replacement","Arthroscopy","Trauma Care","Sports Medicine"] },
              { icon: "👶", title: "Pediatrics",  description: "Children's healthcare.",   services: ["Newborn Care","Pediatric Surgery","Vaccination","Development"] },
              { icon: "👩‍⚕️", title: "Gynecology",description: "Women's healthcare.",    services: ["Maternity Care","Fertility","Surgery","Screenings"] },
              { icon: "🔬", title: "Diagnostics", description: "Advanced diagnostics.",    services: ["MRI & CT Scans","Laboratory","Digital X-Ray","Pathology"] },
            ].map((s, i) => (
              <div key={i} className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-lg hover:shadow-xl transition-all border border-gray-100 dark:border-gray-700">
                <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center text-blue-600 dark:text-blue-300 text-xl mb-4">{s.icon}</div>
                <h3 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-3">{s.title}</h3>
                <p className="text-gray-600 dark:text-gray-300 mb-4 text-sm">{s.description}</p>
                <ul className="text-sm text-gray-500 dark:text-gray-400 space-y-1">{s.services.map((item,idx)=><li key={idx}>• {item}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Contact ── */}
      <section id="contact" className="py-20 bg-gray-800 text-white">
        <div className="container mx-auto px-6">
          <h2 className="text-4xl font-bold text-white mb-6 text-center">Contact Us</h2>
          <p className="text-lg text-gray-300 text-center mb-12 max-w-3xl mx-auto">Get in touch for appointments, inquiries, or emergency services.</p>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8 mb-16">
            {[
              { icon: "📍", color: "bg-blue-600",   title: "Hospital Address", content: "Infrornt of morya ganpati mandir\nNear yatimkhana New RTO\noffice to, Road, Ramwadi,\nSolapur, Maharashtra 413001" },
              { icon: "📞", color: "bg-green-600",  title: "Phone Numbers",    content: "Main: +91-20-2567-8900\nEmergency: +91-20-2567-8911\nAppointments: +91-20-2567-8922" },
              { icon: "📧", color: "bg-purple-600", title: "Email",            content: "General: info@meerahospital.com\nAppointments: appointments@meerahospital.com" },
            ].map(c => (
              <div key={c.title} className="bg-gray-700 p-8 rounded-xl">
                <div className={`w-12 h-12 ${c.color} rounded-lg flex items-center justify-center text-white text-xl mb-4`}>{c.icon}</div>
                <h3 className="text-xl font-bold mb-3">{c.title}</h3>
                <p className="text-gray-300 whitespace-pre-line text-sm leading-relaxed">{c.content}</p>
              </div>
            ))}
          </div>
          <div className="mb-16 rounded-xl overflow-hidden shadow-lg border border-gray-700">
            <iframe
              title="Hospital Location"
              src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d950.5066480803182!2d75.89003206111778!3d17.64889951126707!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3bc5d108903ad649%3A0x76684fd16ed04454!2sMeera%20Hospital!5e0!3m2!1sen!2sin!4v1781863556250!5m2!1sen!2sin"
              width="100%"
              height="350"
              style={{ border: 0 }}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>

          <div className="grid md:grid-cols-2 gap-12">
            <div className="bg-gray-700 p-8 rounded-xl">
              <h3 className="text-2xl font-bold mb-6">Send us a Message</h3>
              {contactSuccess && (
                <div className="mb-4 bg-emerald-500/20 border border-emerald-400 text-emerald-300 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
                  <span>✓</span> Message sent! We will get back to you shortly.
                </div>
              )}
              {contactErrors._general && (
                <div className="mb-4 bg-red-500/20 border border-red-400 text-red-300 px-4 py-3 rounded-xl text-sm">
                  ⚠ {contactErrors._general}
                </div>
              )}
              <form className="space-y-4" onSubmit={handleContactSubmit}>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <input type="text" placeholder="First Name *"
                      className={contactErrors.firstName ? cInpE : cInp}
                      value={contactForm.firstName}
                      onChange={e => { setContactForm({...contactForm, firstName: e.target.value}); setContactErrors(x=>({...x,firstName:''})); }} />
                    {contactErrors.firstName && <p className="text-red-400 text-xs mt-1">⚠ {contactErrors.firstName}</p>}
                  </div>
                  <div>
                    <input type="text" placeholder="Last Name *"
                      className={contactErrors.lastName ? cInpE : cInp}
                      value={contactForm.lastName}
                      onChange={e => { setContactForm({...contactForm, lastName: e.target.value}); setContactErrors(x=>({...x,lastName:''})); }} />
                    {contactErrors.lastName && <p className="text-red-400 text-xs mt-1">⚠ {contactErrors.lastName}</p>}
                  </div>
                </div>
                <div>
                  <input type="email" placeholder="Email Address *"
                    className={contactErrors.email ? cInpE : cInp}
                    value={contactForm.email}
                    onChange={e => { setContactForm({...contactForm, email: e.target.value}); setContactErrors(x=>({...x,email:''})); }} />
                  {contactErrors.email && <p className="text-red-400 text-xs mt-1">⚠ {contactErrors.email}</p>}
                </div>
                <div>
                  <input type="tel" placeholder="Phone Number (optional)"
                    className={contactErrors.phone ? cInpE : cInp}
                    value={contactForm.phone} maxLength={13}
                    onChange={e => { const v=e.target.value.replace(/[^\d+\s\-()]/g,''); setContactForm({...contactForm, phone: v}); setContactErrors(x=>({...x,phone:''})); }} />
                  {contactErrors.phone && <p className="text-red-400 text-xs mt-1">⚠ {contactErrors.phone}</p>}
                </div>
                <div>
                  <select className={contactErrors.department ? `${cInpE} cursor-pointer` : `${cInp} cursor-pointer`}
                    value={contactForm.department}
                    onChange={e => { setContactForm({...contactForm, department: e.target.value}); setContactErrors(x=>({...x,department:''})); }}>
                    <option value="">Select Department *</option>
                    <option value="general">General Inquiry</option>
                    <option value="appointment">Appointment Request</option>
                    <option value="emergency">Emergency</option>
                    <option value="billing">Billing</option>
                    <option value="feedback">Feedback</option>
                  </select>
                  {contactErrors.department && <p className="text-red-400 text-xs mt-1">⚠ {contactErrors.department}</p>}
                </div>
                <div>
                  <textarea placeholder="Your Message (min. 10 characters) *" rows={4}
                    className={contactErrors.message ? `${cInpE} resize-none` : `${cInp} resize-none`}
                    value={contactForm.message}
                    onChange={e => { setContactForm({...contactForm, message: e.target.value}); setContactErrors(x=>({...x,message:''})); }} />
                  {contactErrors.message && <p className="text-red-400 text-xs mt-1">⚠ {contactErrors.message}</p>}
                </div>
                <button type="submit" disabled={contactSubmitting}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2">
                  {contactSubmitting && <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                  {contactSubmitting ? "Sending…" : "Send Message"}
                </button>
              </form>
            </div>

            <div className="space-y-8">
              <div className="bg-gray-700 p-8 rounded-xl">
                <h3 className="text-2xl font-bold mb-6">Hospital Hours</h3>
                <div className="space-y-3 text-sm">
                  {[["Emergency Services","24/7","text-green-400"],["OPD Timings","8:00 AM - 8:00 PM","text-white"],["Pharmacy","24 Hours","text-white"],["Laboratory","6:00 AM - 10:00 PM","text-white"]].map(([label,val,cls])=>(
                    <div key={label as string} className="flex justify-between"><span>{label}</span><span className={`font-semibold ${cls}`}>{val}</span></div>
                  ))}
                </div>
              </div>
              <div className="bg-gray-700 p-8 rounded-xl">
                <h3 className="text-2xl font-bold mb-4">Emergency</h3>
                <p className="text-2xl font-bold text-red-400">+91-20-2567-8911</p>
                <p className="text-sm mt-2">Ambulance: <span className="font-bold">108</span></p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="bg-gray-900 text-gray-400 dark:text-gray-500 py-12">
        <div className="container mx-auto px-6">
          <div className="grid md:grid-cols-4 gap-8">
            <div><h4 className="text-white font-bold text-lg mb-4">Meera Multispecialty Hospital</h4><p className="text-sm">Your trusted healthcare partner.</p></div>
            <div>
              <h5 className="text-white font-semibold mb-4">Quick Links</h5>
              <ul className="space-y-2 text-sm">
                <li><button onClick={() => scrollTo("about")} className="hover:text-white transition">About Us</button></li>
                <li><button onClick={() => scrollTo("services")} className="hover:text-white transition">Services</button></li>
                <li><button onClick={() => scrollTo("book-appointment")} className="hover:text-white transition">Book Appointment</button></li>
                <li><button onClick={() => scrollTo("contact")} className="hover:text-white transition">Contact</button></li>
              </ul>
            </div>
            <div>
              <h5 className="text-white font-semibold mb-4">Patient Services</h5>
              <ul className="space-y-2 text-sm">
                <li><button onClick={() => scrollTo("book-appointment")} className="hover:text-white transition">Book Appointment</button></li>
                <li><a href="#" className="hover:text-white transition">Patient Portal</a></li>
                <li><a href="#" className="hover:text-white transition">Health Packages</a></li>
                <li><a href="#" className="hover:text-white transition">Insurance</a></li>
              </ul>
            </div>
            <div>
              <h5 className="text-white font-semibold mb-4">Emergency</h5>
              <p className="text-lg font-bold text-red-400">+91-20-2567-8911</p>
              <p className="text-sm mt-2">Ambulance: 108</p>
            </div>
          </div>
          <div className="border-t border-gray-800 mt-8 pt-8 text-center text-sm">
            <p>&copy; 2025 Meera Multispecialty Hospital. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
