import React, { useEffect, useState, useRef } from 'react'
import { api } from '../api'
import { DashboardSkeleton } from '../components/Skeleton'

type Doctor = {
  id: number
  user: { id: number; email: string; fullName: string; enabled: boolean }
  specialization?: string
  phone?: string
  consultationFee?: number
}
type Receptionist = { id: number; email: string; fullName: string; enabled: boolean }
type DashboardStats = {
  totalDoctors: number; totalReceptionists: number; totalPatients: number
  totalAppointments: number; totalVisits: number; todayAppointments: number
  pendingAppointments: number; completedAppointments: number
}
type ContactMsg = {
  id: number; firstName: string; lastName: string; email: string
  phone?: string; department?: string; message: string; read: boolean; createdAt: string
}
type Toast = { id: number; message: string; type: 'success' | 'error' | 'info' }

function extractError(err: unknown): string {
  if (err && typeof err === 'object' && 'response' in err) {
    const res = (err as any).response
    if (res?.data?.message) return res.data.message
    if (res?.status === 403) return 'You do not have permission for this action'
    if (res?.status === 404) return 'Resource not found'
    if (res?.status === 409) return 'A conflict occurred — email may already be in use'
    if (res?.status === 400) return 'Invalid request — check the form fields'
  }
  return err instanceof Error ? err.message : 'An unexpected error occurred'
}

function ToastContainer({ toasts, remove }: { toasts: Toast[]; remove: (id: number) => void }) {
  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id}
          className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl dark:shadow-none text-sm font-medium pointer-events-auto min-w-[260px] max-w-xs
            ${t.type==='success'?'bg-emerald-600 text-white':t.type==='error'?'bg-red-600 text-white':'bg-slate-700 text-white'}`}>
          <span className="text-base flex-shrink-0">{t.type==='success'?'✓':t.type==='error'?'✕':'ℹ'}</span>
          <span className="flex-1">{t.message}</span>
          <button onClick={() => remove(t.id)} className="opacity-70 hover:opacity-100 text-lg leading-none">×</button>
        </div>
      ))}
    </div>
  )
}

function ConfirmDialog({ open, title, message, confirmLabel='Confirm', danger=true, onConfirm, onCancel }: {
  open: boolean; title: string; message: string; confirmLabel?: string; danger?: boolean
  onConfirm: () => void; onCancel: () => void
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl dark:shadow-none p-6 max-w-sm w-full border border-gray-100 dark:border-gray-700">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center text-2xl mb-4 ${danger?'bg-red-100':'bg-amber-100'}`}>
          {danger ? '🗑️' : '⚠️'}
        </div>
        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-1">{title}</h3>
        <p className="text-gray-500 dark:text-gray-400 dark:text-gray-500 text-sm mb-6 leading-relaxed">{message}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 px-4 py-2 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800 font-medium text-sm">Cancel</button>
          <button onClick={onConfirm}
            className={`flex-1 px-4 py-2 rounded-xl text-white font-semibold text-sm ${danger?'bg-red-600 hover:bg-red-700':'bg-amber-500 hover:bg-amber-600'}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function StatCard({ label, value, icon, color, sub }: { label: string; value: number|string; icon: string; color: string; sub?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-2xl p-5 text-white ${color} shadow-lg`}>
      <div className="absolute right-3 top-3 text-4xl opacity-20 select-none">{icon}</div>
      <p className="text-xs font-semibold uppercase tracking-widest opacity-80 mb-1">{label}</p>
      <p className="text-3xl font-black">{value}</p>
      {sub && <p className="text-xs opacity-70 mt-1">{sub}</p>}
    </div>
  )
}

function Spin({ className='w-4 h-4' }: { className?: string }) {
  return <div className={`${className} border-2 border-current border-t-transparent rounded-full animate-spin flex-shrink-0`} />
}

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [receptionists, setReceptionists] = useState<Receptionist[]>([])
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [messages, setMessages] = useState<ContactMsg[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<Record<string, boolean>>({})

  const [doctorForm, setDoctorForm] = useState({ email:'', fullName:'', password:'', specialization:'', phone:'', consultationFee:'' })
  const [editingDoctor, setEditingDoctor] = useState<Doctor | null>(null)
  const doctorFormRef = useRef<HTMLDivElement>(null)

  const [recForm, setRecForm] = useState({ email:'', fullName:'', password:'', enabled:true })
  const [editingRec, setEditingRec] = useState<Receptionist | null>(null)
  const recFormRef = useRef<HTMLDivElement>(null)

  const [dialog, setDialog] = useState<{
    open:boolean; title:string; message:string; confirmLabel:string; danger:boolean; onConfirm:()=>void
  }>({ open:false, title:'', message:'', confirmLabel:'Confirm', danger:true, onConfirm:()=>{} })

  const [toasts, setToasts] = useState<Toast[]>([])
  const nextToastId = useRef(0)
  const [docSearch, setDocSearch] = useState('')
  const [recSearch, setRecSearch] = useState('')

  function showToast(message: string, type: Toast['type']='success') {
    const id = ++nextToastId.current
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000)
  }
  const startBusy = (k: string) => setBusy(b => ({ ...b, [k]: true }))
  const stopBusy  = (k: string) => setBusy(b => { const n={...b}; delete n[k]; return n })

  useEffect(() => { loadAll() }, [])

  async function loadAll() {
    setLoading(true)
    try {
      const [dRes, rRes, sRes, mRes] = await Promise.all([
        api.get('/admin/doctors'),
        api.get('/admin/receptionists'),
        api.get('/admin/dashboard/stats'),
        api.get('/admin/messages'),
      ])
      setDoctors(dRes.data)
      setReceptionists(rRes.data)
      setStats(sRes.data)
      setMessages(mRes.data ?? [])
    } catch (err) {
      showToast(extractError(err), 'error')
    } finally {
      setLoading(false)
    }
  }

  function openConfirm(opts: { title:string; message:string; confirmLabel?:string; danger?:boolean; onConfirm:()=>void }) {
    setDialog({ open:true, title:opts.title, message:opts.message, confirmLabel:opts.confirmLabel??'Confirm',
      danger:opts.danger??true, onConfirm:() => { setDialog(d=>({...d,open:false})); opts.onConfirm() } })
  }
  const closeDialog = () => setDialog(d => ({ ...d, open:false }))

  // ── Doctor actions ────────────────────────────────────────────────────────
  async function submitDoctor(e: React.FormEvent) {
    e.preventDefault(); const k='doctorForm'; startBusy(k)
    try {
      if (editingDoctor) {
        await api.put(`/admin/doctors/${editingDoctor.id}`, {
          email:doctorForm.email, fullName:doctorForm.fullName, specialization:doctorForm.specialization,
          phone:doctorForm.phone, consultationFee:doctorForm.consultationFee?Number(doctorForm.consultationFee):null
        })
        showToast(`Dr. ${doctorForm.fullName} updated`); resetDoctorForm()
      } else {
        await api.post('/admin/doctors', { ...doctorForm, consultationFee:doctorForm.consultationFee?Number(doctorForm.consultationFee):null })
        showToast(`Dr. ${doctorForm.fullName} added`)
        setDoctorForm({ email:'', fullName:'', password:'', specialization:'', phone:'', consultationFee:'' })
      }
      await loadAll()
    } catch (err) { showToast(extractError(err),'error') } finally { stopBusy(k) }
  }

  function editDoctor(doc: Doctor) {
    setEditingDoctor(doc)
    setDoctorForm({ email:doc.user.email, fullName:doc.user.fullName, password:'',
      specialization:doc.specialization??'', phone:doc.phone??'',
      consultationFee:doc.consultationFee!=null?String(doc.consultationFee):'' })
    setActiveTab('doctors')
    setTimeout(() => doctorFormRef.current?.scrollIntoView({behavior:'smooth',block:'start'}), 60)
  }
  const resetDoctorForm = () => { setEditingDoctor(null); setDoctorForm({email:'',fullName:'',password:'',specialization:'',phone:'',consultationFee:''}) }

  async function doToggleDoctor(doc: Doctor) {
    const k=`toggleDoc_${doc.id}`; startBusy(k)
    try {
      await api.put(`/admin/users/${doc.user.id}/toggle-status`)
      showToast(`Dr. ${doc.user.fullName} ${doc.user.enabled?'disabled':'enabled'}`)
      await loadAll()
    } catch (err) { showToast(extractError(err),'error') } finally { stopBusy(k) }
  }

  async function doDeleteDoctor(doc: Doctor) {
    const k=`deleteDoc_${doc.id}`; startBusy(k)
    try {
      await api.delete(`/admin/doctors/${doc.id}`)
      showToast(`Dr. ${doc.user.fullName} deleted`)
      if (editingDoctor?.id===doc.id) resetDoctorForm()
      await loadAll()
    } catch (err) { showToast(extractError(err),'error') } finally { stopBusy(k) }
  }

  // ── Receptionist actions ──────────────────────────────────────────────────
  async function submitRec(e: React.FormEvent) {
    e.preventDefault(); const k='recForm'; startBusy(k)
    try {
      if (editingRec) {
        await api.put(`/admin/receptionists/${editingRec.id}`,{fullName:recForm.fullName,email:recForm.email,enabled:recForm.enabled})
        showToast(`${recForm.fullName} updated`); resetRecForm()
      } else {
        await api.post('/admin/receptionists',{email:recForm.email,fullName:recForm.fullName,password:recForm.password})
        showToast(`${recForm.fullName} added`)
        setRecForm({email:'',fullName:'',password:'',enabled:true})
      }
      await loadAll()
    } catch (err) { showToast(extractError(err),'error') } finally { stopBusy(k) }
  }

  function editRec(rec: Receptionist) {
    setEditingRec(rec); setRecForm({email:rec.email,fullName:rec.fullName,password:'',enabled:rec.enabled})
    setActiveTab('receptionists')
    setTimeout(() => recFormRef.current?.scrollIntoView({behavior:'smooth',block:'start'}),60)
  }
  const resetRecForm = () => { setEditingRec(null); setRecForm({email:'',fullName:'',password:'',enabled:true}) }

  async function doToggleRec(rec: Receptionist) {
    const k=`toggleRec_${rec.id}`; startBusy(k)
    try {
      await api.put(`/admin/users/${rec.id}/toggle-status`)
      showToast(`${rec.fullName} ${rec.enabled?'disabled':'enabled'}`)
      await loadAll()
    } catch (err) { showToast(extractError(err),'error') } finally { stopBusy(k) }
  }

  async function doDeleteRec(rec: Receptionist) {
    const k=`deleteRec_${rec.id}`; startBusy(k)
    try {
      await api.delete(`/admin/receptionists/${rec.id}`)
      showToast(`${rec.fullName} deleted`)
      if (editingRec?.id===rec.id) resetRecForm()
      await loadAll()
    } catch (err) { showToast(extractError(err),'error') } finally { stopBusy(k) }
  }

  const filteredDocs = doctors.filter(d =>
    [d.user.fullName,d.user.email,d.specialization??''].some(f=>f.toLowerCase().includes(docSearch.toLowerCase())))
  const filteredRecs = receptionists.filter(r =>
    [r.fullName,r.email].some(f=>f.toLowerCase().includes(recSearch.toLowerCase())))

  const inp = `w-full px-4 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all`
  const unreadCount = messages.filter(m => !m.read).length

  const tabs = [
    { key:'dashboard',     label:'📊 Dashboard' },
    { key:'doctors',       label:'👨‍⚕️ Doctors' },
    { key:'receptionists', label:'👩‍💼 Receptionists' },
    { key:'users',         label:'👥 All Users' },
    { key:'messages',      label:`💬 Messages${unreadCount>0?` (${unreadCount})`:''}` },
  ]

  if (loading) return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="skeleton h-7 w-48 mb-2 rounded" />
          <div className="skeleton h-4 w-72 rounded" />
        </div>
        <div className="skeleton h-9 w-24 rounded-xl" />
      </div>
      <div className="skeleton h-12 w-full rounded-2xl" />
      <DashboardSkeleton statCount={4} />
    </div>
  )

  return (
    <>
      <ToastContainer toasts={toasts} remove={id=>setToasts(t=>t.filter(x=>x.id!==id))} />
      <ConfirmDialog open={dialog.open} title={dialog.title} message={dialog.message}
        confirmLabel={dialog.confirmLabel} danger={dialog.danger}
        onConfirm={dialog.onConfirm} onCancel={closeDialog} />

      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-gray-900 dark:text-gray-100 tracking-tight">Admin Dashboard</h1>
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-0.5">Meera Multispecialty Hospital — Control Panel</p>
          </div>
          <button onClick={loadAll}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800 shadow-sm dark:shadow-none">
            ↻ Refresh
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 bg-gray-100 dark:bg-gray-700 p-1 rounded-2xl flex-wrap">
          {tabs.map(tab => (
            <button key={tab.key} onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-200
                ${activeTab===tab.key
                  ? 'bg-white dark:bg-gray-900 text-blue-700 shadow-sm dark:shadow-none'
                  : tab.key==='messages' && unreadCount>0
                    ? 'text-blue-600 hover:text-blue-700 font-bold'
                    : 'text-gray-500 dark:text-gray-400 dark:text-gray-500 hover:text-gray-700'}`}>
              {tab.label}
            </button>
          ))}
        </div>

        {/* ══ DASHBOARD ══ */}
        {activeTab==='dashboard' && stats && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatCard label="Doctors"       value={stats.totalDoctors}       icon="👨‍⚕️" color="bg-gradient-to-br from-blue-600 to-blue-700" />
              <StatCard label="Receptionists" value={stats.totalReceptionists} icon="👩‍💼" color="bg-gradient-to-br from-violet-600 to-violet-700" />
              <StatCard label="Patients"      value={stats.totalPatients}      icon="🧑‍🤝‍🧑" color="bg-gradient-to-br from-teal-600 to-teal-700" />
              <StatCard label="Total Visits"  value={stats.totalVisits}        icon="🏥" color="bg-gradient-to-br from-indigo-600 to-indigo-700" />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatCard label="Appointments"  value={stats.totalAppointments}     icon="📅" color="bg-gradient-to-br from-orange-500 to-orange-600" />
              <StatCard label="Today"         value={stats.todayAppointments}     icon="📋" color="bg-gradient-to-br from-sky-500 to-sky-600" sub="today's appointments" />
              <StatCard label="Pending"       value={stats.pendingAppointments}   icon="⏳" color="bg-gradient-to-br from-amber-500 to-amber-600" />
              <StatCard label="Completed"     value={stats.completedAppointments} icon="✅" color="bg-gradient-to-br from-emerald-600 to-emerald-700" />
            </div>
            {unreadCount > 0 && (
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white text-lg">💬</div>
                  <div>
                    <p className="font-bold text-blue-800">{unreadCount} unread message{unreadCount>1?'s':''} from website</p>
                    <p className="text-xs text-blue-500">New contact form submissions are waiting</p>
                  </div>
                </div>
                <button onClick={() => setActiveTab('messages')}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors">
                  View Messages →
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
                <div className="px-5 py-4 border-b flex items-center justify-between">
                  <h3 className="font-bold text-gray-800 dark:text-gray-100 text-sm">Medical Staff</h3>
                  <button onClick={() => setActiveTab('doctors')} className="text-xs text-blue-600 hover:underline font-semibold">Manage →</button>
                </div>
                {doctors.slice(0,6).map(d => (
                  <div key={d.id} className="px-5 py-3 flex items-center justify-between border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold">{d.user.fullName.charAt(0)}</div>
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">Dr. {d.user.fullName}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">{d.specialization||'General'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {d.consultationFee!=null && <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">Rs.{d.consultationFee}</span>}
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${d.user.enabled?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-700'}`}>
                        {d.user.enabled?'Active':'Inactive'}
                      </span>
                    </div>
                  </div>
                ))}
                {!doctors.length && <div className="py-8 text-center text-gray-400 dark:text-gray-500 text-sm">No doctors yet</div>}
              </div>
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
                <div className="px-5 py-4 border-b flex items-center justify-between">
                  <h3 className="font-bold text-gray-800 dark:text-gray-100 text-sm">Reception Staff</h3>
                  <button onClick={() => setActiveTab('receptionists')} className="text-xs text-violet-600 hover:underline font-semibold">Manage →</button>
                </div>
                {receptionists.slice(0,6).map(r => (
                  <div key={r.id} className="px-5 py-3 flex items-center justify-between border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center text-xs font-bold">{r.fullName.charAt(0)}</div>
                      <div><p className="text-sm font-medium text-gray-800 dark:text-gray-100">{r.fullName}</p><p className="text-xs text-gray-400 dark:text-gray-500">{r.email}</p></div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.enabled?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-700'}`}>{r.enabled?'Active':'Inactive'}</span>
                  </div>
                ))}
                {!receptionists.length && <div className="py-8 text-center text-gray-400 dark:text-gray-500 text-sm">No receptionists yet</div>}
              </div>
            </div>
          </div>
        )}

        {/* ══ DOCTORS ══ */}
        {activeTab==='doctors' && (
          <div className="space-y-5">
            <div ref={doctorFormRef} className={`bg-white dark:bg-gray-900 rounded-2xl border shadow-sm dark:shadow-none overflow-hidden ${editingDoctor?'border-blue-300 ring-2 ring-blue-100':'border-gray-100 dark:border-gray-700'}`}>
              <div className={`px-6 py-4 border-b flex items-center justify-between ${editingDoctor?'bg-blue-50 border-blue-100':'bg-gray-50 dark:bg-gray-800'}`}>
                <div>
                  <h2 className="font-bold text-gray-800 dark:text-gray-100">{editingDoctor?`✏️ Editing Dr. ${editingDoctor.user.fullName}`:'➕ Add New Doctor'}</h2>
                  {editingDoctor && <p className="text-xs text-blue-500 mt-0.5">Doctor ID #{editingDoctor.id}</p>}
                </div>
                {editingDoctor && <button onClick={resetDoctorForm} className="text-sm text-gray-500 dark:text-gray-400 dark:text-gray-500 hover:text-gray-700 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-white dark:bg-gray-900">✕ Cancel</button>}
              </div>
              <form className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4" onSubmit={submitDoctor}>
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Full Name *</label>
                  <input className={inp} placeholder="Dr. Jane Smith" value={doctorForm.fullName} onChange={e=>setDoctorForm(f=>({...f,fullName:e.target.value}))} required /></div>
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Email *</label>
                  <input className={inp} type="email" placeholder="doctor@hospital.com" value={doctorForm.email} onChange={e=>setDoctorForm(f=>({...f,email:e.target.value}))} required /></div>
                {!editingDoctor && (
                  <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Password *</label>
                    <input className={inp} type="password" placeholder="Min. 8 characters" value={doctorForm.password} onChange={e=>setDoctorForm(f=>({...f,password:e.target.value}))} required /></div>
                )}
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Specialization *</label>
                  <input className={inp} placeholder="e.g. Cardiology" value={doctorForm.specialization} onChange={e=>setDoctorForm(f=>({...f,specialization:e.target.value}))} required /></div>
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Phone *</label>
                  <input className={inp} placeholder="+91 98765 43210" value={doctorForm.phone} onChange={e=>setDoctorForm(f=>({...f,phone:e.target.value}))} required /></div>
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Consultation Fee (Rs.) *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500 font-semibold text-sm">Rs.</span>
                    <input className={`${inp} pl-8`} type="number" min="0" step="50" placeholder="e.g. 500"
                      value={doctorForm.consultationFee} onChange={e=>setDoctorForm(f=>({...f,consultationFee:e.target.value}))} required />
                  </div></div>
                <div className="md:col-span-2 flex justify-end">
                  <button type="submit" disabled={!!busy.doctorForm}
                    className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-sm">
                    {busy.doctorForm && <Spin />}{editingDoctor?'Save Changes':'Add Doctor'}
                  </button>
                </div>
              </form>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
              <div className="px-6 py-4 border-b flex items-center justify-between gap-4">
                <h2 className="font-bold text-gray-800 dark:text-gray-100">Doctors <span className="text-gray-400 dark:text-gray-500 font-normal text-sm">({filteredDocs.length})</span></h2>
                <input className="w-56 px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                  placeholder="🔍 Search doctors…" value={docSearch} onChange={e=>setDocSearch(e.target.value)} />
              </div>
              {filteredDocs.length===0
                ? <div className="py-12 text-center text-gray-400 dark:text-gray-500"><p className="text-4xl mb-2">👨‍⚕️</p><p className="font-medium">No doctors found</p></div>
                : <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr className="bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400 dark:text-gray-500 text-xs uppercase tracking-wider">
                      <th className="px-6 py-3 text-left font-semibold">Doctor</th>
                      <th className="px-4 py-3 text-left font-semibold">Specialization</th>
                      <th className="px-4 py-3 text-left font-semibold">Phone</th>
                      <th className="px-4 py-3 text-left font-semibold">Fee</th>
                      <th className="px-4 py-3 text-left font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr></thead>
                    <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
                      {filteredDocs.map(doc => (
                        <tr key={doc.id} className={`hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800 transition-colors ${editingDoctor?.id===doc.id?'bg-blue-50':''}`}>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${doc.user.enabled?'bg-blue-100 text-blue-700':'bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500'}`}>{doc.user.fullName.charAt(0)}</div>
                              <div><p className="font-semibold text-gray-900 dark:text-gray-100">Dr. {doc.user.fullName}</p><p className="text-xs text-gray-400 dark:text-gray-500">{doc.user.email}</p></div>
                            </div>
                          </td>
                          <td className="px-4 py-4 text-gray-600 dark:text-gray-300">{doc.specialization||'—'}</td>
                          <td className="px-4 py-4 text-gray-600 dark:text-gray-300">{doc.phone||'—'}</td>
                          <td className="px-4 py-4">{doc.consultationFee!=null?<span className="font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg text-xs border border-emerald-100">Rs.{doc.consultationFee}</span>:<span className="text-gray-400 dark:text-gray-500 text-xs">—</span>}</td>
                          <td className="px-4 py-4">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${doc.user.enabled?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-700'}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${doc.user.enabled?'bg-emerald-500':'bg-red-500'}`}/>
                              {doc.user.enabled?'Active':'Inactive'}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => editDoctor(doc)} className="px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50 rounded-lg border border-blue-100 hover:border-blue-300">✏️ Edit</button>
                              <button onClick={() => openConfirm({ title:`${doc.user.enabled?'Disable':'Enable'} Dr. ${doc.user.fullName}`, message:`Dr. ${doc.user.fullName} will ${doc.user.enabled?'lose':'regain'} access.`, confirmLabel:doc.user.enabled?'Disable':'Enable', danger:doc.user.enabled, onConfirm:()=>doToggleDoctor(doc) })}
                                disabled={!!busy[`toggleDoc_${doc.id}`]}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 disabled:opacity-40 ${doc.user.enabled?'text-amber-600 border-amber-100 hover:bg-amber-50':'text-emerald-600 border-emerald-100 hover:bg-emerald-50'}`}>
                                {busy[`toggleDoc_${doc.id}`]?<Spin className="w-3 h-3"/>:doc.user.enabled?'🔒 Disable':'🔓 Enable'}
                              </button>
                              <button onClick={() => openConfirm({ title:'Delete Doctor', message:`Permanently delete Dr. ${doc.user.fullName}? This cannot be undone.`, confirmLabel:'Delete', danger:true, onConfirm:()=>doDeleteDoctor(doc) })}
                                disabled={!!busy[`deleteDoc_${doc.id}`]}
                                className="px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-lg border border-red-100 hover:border-red-300 flex items-center gap-1.5 disabled:opacity-40">
                                {busy[`deleteDoc_${doc.id}`]?<Spin className="w-3 h-3"/>:'🗑️ Delete'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
              }
            </div>
          </div>
        )}

        {/* ══ RECEPTIONISTS ══ */}
        {activeTab==='receptionists' && (
          <div className="space-y-5">
            <div ref={recFormRef} className={`bg-white dark:bg-gray-900 rounded-2xl border shadow-sm dark:shadow-none overflow-hidden ${editingRec?'border-violet-300 ring-2 ring-violet-100':'border-gray-100 dark:border-gray-700'}`}>
              <div className={`px-6 py-4 border-b flex items-center justify-between ${editingRec?'bg-violet-50 border-violet-100':'bg-gray-50 dark:bg-gray-800'}`}>
                <div>
                  <h2 className="font-bold text-gray-800 dark:text-gray-100">{editingRec?`✏️ Editing ${editingRec.fullName}`:'➕ Add New Receptionist'}</h2>
                  {editingRec && <p className="text-xs text-violet-500 mt-0.5">ID #{editingRec.id}</p>}
                </div>
                {editingRec && <button onClick={resetRecForm} className="text-sm text-gray-500 dark:text-gray-400 dark:text-gray-500 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-white dark:bg-gray-900">✕ Cancel</button>}
              </div>
              <form className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4" onSubmit={submitRec}>
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Full Name *</label>
                  <input className={inp} placeholder="Jane Doe" value={recForm.fullName} onChange={e=>setRecForm(f=>({...f,fullName:e.target.value}))} required /></div>
                <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Email *</label>
                  <input className={inp} type="email" placeholder="reception@hospital.com" value={recForm.email} onChange={e=>setRecForm(f=>({...f,email:e.target.value}))} required /></div>
                {!editingRec?(
                  <div><label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1.5 uppercase tracking-wide">Password *</label>
                    <input className={inp} type="password" placeholder="Min. 8 characters" value={recForm.password} onChange={e=>setRecForm(f=>({...f,password:e.target.value}))} required /></div>
                ):(
                  <div className="flex items-center gap-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700">
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input type="checkbox" className="sr-only peer" checked={recForm.enabled} onChange={e=>setRecForm(f=>({...f,enabled:e.target.checked}))} />
                      <div className="w-11 h-6 bg-gray-300 rounded-full peer peer-checked:bg-violet-600 relative after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white dark:bg-gray-900 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full" />
                    </label>
                    <div>
                      <p className="text-sm font-semibold text-gray-700">{recForm.enabled?'Account Active':'Account Disabled'}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">{recForm.enabled?'User can log in':'Login is blocked'}</p>
                    </div>
                  </div>
                )}
                <div className="md:col-span-2 flex justify-end">
                  <button type="submit" disabled={!!busy.recForm}
                    className="flex items-center gap-2 px-6 py-2.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-semibold rounded-xl text-sm">
                    {busy.recForm && <Spin />}{editingRec?'Save Changes':'Add Receptionist'}
                  </button>
                </div>
              </form>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
              <div className="px-6 py-4 border-b flex items-center justify-between gap-4">
                <h2 className="font-bold text-gray-800 dark:text-gray-100">Receptionists <span className="text-gray-400 dark:text-gray-500 font-normal text-sm">({filteredRecs.length})</span></h2>
                <input className="w-56 px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
                  placeholder="🔍 Search…" value={recSearch} onChange={e=>setRecSearch(e.target.value)} />
              </div>
              {filteredRecs.length===0
                ? <div className="py-12 text-center text-gray-400 dark:text-gray-500"><p className="text-4xl mb-2">👩‍💼</p><p className="font-medium">No receptionists found</p></div>
                : <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr className="bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400 dark:text-gray-500 text-xs uppercase tracking-wider">
                      <th className="px-6 py-3 text-left font-semibold">Name</th>
                      <th className="px-4 py-3 text-left font-semibold">Email</th>
                      <th className="px-4 py-3 text-left font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr></thead>
                    <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
                      {filteredRecs.map(rec=>(
                        <tr key={rec.id} className={`hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800 ${editingRec?.id===rec.id?'bg-violet-50':''}`}>
                          <td className="px-6 py-4"><div className="flex items-center gap-3"><div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold ${rec.enabled?'bg-violet-100 text-violet-700':'bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500'}`}>{rec.fullName.charAt(0)}</div><span className="font-semibold text-gray-900 dark:text-gray-100">{rec.fullName}</span></div></td>
                          <td className="px-4 py-4 text-gray-500 dark:text-gray-400 dark:text-gray-500">{rec.email}</td>
                          <td className="px-4 py-4"><span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${rec.enabled?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-700'}`}><span className={`w-1.5 h-1.5 rounded-full ${rec.enabled?'bg-emerald-500':'bg-red-500'}`}/>{rec.enabled?'Active':'Inactive'}</span></td>
                          <td className="px-4 py-4"><div className="flex items-center justify-end gap-2">
                            <button onClick={() => editRec(rec)} className="px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50 rounded-lg border border-blue-100">✏️ Edit</button>
                            <button onClick={() => openConfirm({ title:`${rec.enabled?'Disable':'Enable'} ${rec.fullName}`, message:`${rec.fullName} will ${rec.enabled?'lose':'regain'} access.`, confirmLabel:rec.enabled?'Disable':'Enable', danger:rec.enabled, onConfirm:()=>doToggleRec(rec) })}
                              disabled={!!busy[`toggleRec_${rec.id}`]}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 disabled:opacity-40 ${rec.enabled?'text-amber-600 border-amber-100 hover:bg-amber-50':'text-emerald-600 border-emerald-100 hover:bg-emerald-50'}`}>
                              {busy[`toggleRec_${rec.id}`]?<Spin className="w-3 h-3"/>:rec.enabled?'🔒 Disable':'🔓 Enable'}
                            </button>
                            <button onClick={() => openConfirm({ title:'Delete Receptionist', message:`Delete ${rec.fullName}? This cannot be undone.`, confirmLabel:'Delete', danger:true, onConfirm:()=>doDeleteRec(rec) })}
                              disabled={!!busy[`deleteRec_${rec.id}`]}
                              className="px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-lg border border-red-100 flex items-center gap-1.5 disabled:opacity-40">
                              {busy[`deleteRec_${rec.id}`]?<Spin className="w-3 h-3"/>:'🗑️ Delete'}
                            </button>
                          </div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
              }
            </div>
          </div>
        )}

        {/* ══ ALL USERS ══ */}
        {activeTab==='users' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 text-center"><div className="text-2xl font-black text-blue-700">{doctors.length}</div><div className="text-xs text-blue-500 font-medium mt-0.5">Doctors</div></div>
              <div className="bg-violet-50 border border-violet-100 rounded-2xl p-4 text-center"><div className="text-2xl font-black text-violet-700">{receptionists.length}</div><div className="text-xs text-violet-500 font-medium mt-0.5">Receptionists</div></div>
              <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 text-center"><div className="text-2xl font-black text-emerald-700">{doctors.filter(d=>d.user.enabled).length+receptionists.filter(r=>r.enabled).length}</div><div className="text-xs text-emerald-500 font-medium mt-0.5">Active Accounts</div></div>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
              <div className="px-6 py-3 bg-blue-50 border-b border-blue-100 flex justify-between items-center">
                <h3 className="font-bold text-blue-800 text-sm">👨‍⚕️ Medical Staff ({doctors.length})</h3>
                <button onClick={() => setActiveTab('doctors')} className="text-xs text-blue-600 font-semibold hover:underline">Manage →</button>
              </div>
              {doctors.map(d=>(
                <div key={d.id} className="px-6 py-3 flex items-center justify-between border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center text-xs font-bold">{d.user.fullName.charAt(0)}</div>
                    <div><p className="font-semibold text-sm text-gray-900 dark:text-gray-100">Dr. {d.user.fullName}</p><p className="text-xs text-gray-400 dark:text-gray-500">{d.user.email} · {d.specialization||'General'}</p></div>
                  </div>
                  <div className="flex items-center gap-2">
                    {d.consultationFee!=null&&<span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">Rs.{d.consultationFee}</span>}
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${d.user.enabled?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-700'}`}>{d.user.enabled?'Active':'Inactive'}</span>
                    <button onClick={() => editDoctor(d)} className="text-xs text-blue-600 hover:underline font-medium">Edit</button>
                  </div>
                </div>
              ))}
              {!doctors.length && <div className="py-6 text-center text-gray-400 dark:text-gray-500 text-sm">No doctors</div>}
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
              <div className="px-6 py-3 bg-violet-50 border-b border-violet-100 flex justify-between items-center">
                <h3 className="font-bold text-violet-800 text-sm">👩‍💼 Reception Staff ({receptionists.length})</h3>
                <button onClick={() => setActiveTab('receptionists')} className="text-xs text-violet-600 font-semibold hover:underline">Manage →</button>
              </div>
              {receptionists.map(r=>(
                <div key={r.id} className="px-6 py-3 flex items-center justify-between border-b last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-violet-100 text-violet-700 rounded-full flex items-center justify-center text-xs font-bold">{r.fullName.charAt(0)}</div>
                    <div><p className="font-semibold text-sm text-gray-900 dark:text-gray-100">{r.fullName}</p><p className="text-xs text-gray-400 dark:text-gray-500">{r.email}</p></div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${r.enabled?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-700'}`}>{r.enabled?'Active':'Inactive'}</span>
                    <button onClick={() => editRec(r)} className="text-xs text-violet-600 hover:underline font-medium">Edit</button>
                  </div>
                </div>
              ))}
              {!receptionists.length && <div className="py-6 text-center text-gray-400 dark:text-gray-500 text-sm">No receptionists</div>}
            </div>
          </div>
        )}

        {/* ══ MESSAGES ══ */}
        {activeTab==='messages' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-none overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h2 className="font-bold text-gray-800 dark:text-gray-100">Contact Messages</h2>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Messages submitted via the hospital website contact form</p>
                </div>
                <div className="flex gap-2 items-center">
                  {unreadCount > 0 && (
                    <span className="bg-red-500 text-white text-xs font-bold px-2.5 py-1 rounded-full">
                      {unreadCount} unread
                    </span>
                  )}
                  <button onClick={loadAll}
                    className="px-3 py-1.5 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 text-gray-600 dark:text-gray-300 text-xs font-semibold rounded-lg">
                    ↻ Refresh
                  </button>
                </div>
              </div>

              {messages.length === 0 ? (
                <div className="py-16 text-center text-gray-400 dark:text-gray-500">
                  <p className="text-5xl mb-3">💬</p>
                  <p className="font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500">No messages yet</p>
                  <p className="text-sm mt-1">Messages from the website contact form will appear here</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50 dark:divide-gray-700">
                  {messages.map(msg => (
                    <div key={msg.id}
                      className={`px-6 py-5 transition-colors ${!msg.read ? 'bg-blue-50/40 border-l-4 border-l-blue-500' : 'hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-800'}`}>
                      <div className="flex items-start gap-4">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 mt-0.5
                          ${!msg.read ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 dark:text-gray-500'}`}>
                          {msg.firstName.charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3 flex-wrap mb-1">
                            <span className="font-bold text-gray-900 dark:text-gray-100">{msg.firstName} {msg.lastName}</span>
                            {!msg.read && <span className="text-[10px] bg-blue-600 text-white font-bold px-2 py-0.5 rounded-full uppercase tracking-wide">New</span>}
                            {msg.department && (
                              <span className="text-xs bg-purple-50 text-purple-700 border border-purple-100 px-2 py-0.5 rounded-full font-medium capitalize">
                                {msg.department}
                              </span>
                            )}
                            <span className="text-xs text-gray-400 dark:text-gray-500 ml-auto">
                              {new Date(msg.createdAt).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}
                              {' · '}{new Date(msg.createdAt).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}
                            </span>
                          </div>
                          <div className="flex gap-4 text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-2.5 flex-wrap">
                            <span>📧 {msg.email}</span>
                            {msg.phone && <span>📞 {msg.phone}</span>}
                          </div>
                          <p className="text-sm text-gray-700 leading-relaxed bg-white dark:bg-gray-900 rounded-xl px-4 py-3 border border-gray-100 dark:border-gray-700">
                            {msg.message}
                          </p>
                        </div>
                        <div className="flex gap-2 flex-shrink-0 flex-col">
                          {!msg.read && (
                            <button
                              onClick={async () => {
                                try { await api.put(`/admin/messages/${msg.id}/read`); showToast('Marked as read'); await loadAll(); }
                                catch (err) { showToast(extractError(err),'error'); }
                              }}
                              className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap">
                              ✓ Mark Read
                            </button>
                          )}
                          <button
                            onClick={() => openConfirm({
                              title:'Delete Message',
                              message:`Delete message from ${msg.firstName} ${msg.lastName}? This cannot be undone.`,
                              confirmLabel:'Delete', danger:true,
                              onConfirm: async () => {
                                try { await api.delete(`/admin/messages/${msg.id}`); showToast('Message deleted','info'); await loadAll(); }
                                catch (err) { showToast(extractError(err),'error'); }
                              }
                            })}
                            className="px-3 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg">
                            🗑️ Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
