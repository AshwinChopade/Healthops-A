import React, { useState, useEffect } from 'react'
import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Login from './pages/Login'
import AdminDashboard from './pages/AdminDashboard'
import DoctorDashboard from './pages/DoctorDashboard'
import ReceptionDashboard from './pages/ReceptionDashboard'
import ChatBot from './components/ChatBot'

const Protected: React.FC<{children:React.ReactNode, roles?: string[]}> = ({children, roles}) => {
  const {user} = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <div className="p-8">Not authorized</div>
  return <>{children}</>
}

const Nav: React.FC<{ onLogout: () => void; dark: boolean; onToggleDark: () => void }> = ({ onLogout, dark, onToggleDark }) => {
  const {user, logout} = useAuth()
  const location = useLocation()

  // Login page has its own full-page header; hide the app Nav there
  if (location.pathname === '/login') return null

  function handleLogout() {
    logout()
    onLogout()
  }

  return (
    <div className="flex items-center justify-between px-10 py-5 z-20 bg-white dark:bg-gray-900 shadow border-b border-gray-100 dark:border-gray-700">
      <Link to="/" className="font-bold text-lg text-gray-900 dark:text-gray-100">🏥 HealthOps System</Link>
      <div className="flex gap-4 items-center">
        {user && <span className="text-sm text-gray-600 dark:text-gray-400">{user.fullName} — {user.role}</span>}
        <button
          onClick={onToggleDark}
          className="w-9 h-9 flex items-center justify-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {dark ? '☀️' : '🌙'}
        </button>
        {user
          ? <button className="btn" onClick={handleLogout}>Logout</button>
          : <Link className="btn" to="/login">Login</Link>
        }
      </div>
    </div>
  )
}

const Home: React.FC = () => {
  const {user} = useAuth()
  if (!user) return <Navigate to="/login" />
  if (user.role === 'ADMIN') return <Navigate to="/admin" />
  if (user.role === 'DOCTOR') return <Navigate to="/doctor" />
  return <Navigate to="/reception" />
}

export default function App(){
  const [resetKey, setResetKey] = useState(0)
  const [dark, setDark] = useState(() => localStorage.getItem('healthops_theme') === 'dark')

  useEffect(() => {
    const root = document.documentElement
    if (dark) {
      root.classList.add('dark')
      localStorage.setItem('healthops_theme', 'dark')
    } else {
      root.classList.remove('dark')
      localStorage.setItem('healthops_theme', 'light')
    }
  }, [dark])

  return (
    <AuthProvider>
      <Nav
        onLogout={() => setResetKey(k => k + 1)}
        dark={dark}
        onToggleDark={() => setDark(d => !d)}
      />
      <div className="max-w-6xl mx-auto p-6">
        <Routes>
          <Route path="/" element={<Home/>} />
          <Route path="/login" element={<Login dark={dark} onToggleDark={() => setDark(d => !d)} />} />
          <Route path="/admin" element={<Protected roles={['ADMIN']}><AdminDashboard/></Protected>} />
          <Route path="/doctor" element={<Protected roles={['DOCTOR','ADMIN']}><DoctorDashboard/></Protected>} />
          <Route path="/reception" element={<Protected roles={['RECEPTIONIST','ADMIN']}><ReceptionDashboard/></Protected>} />
        </Routes>
      </div>
      <ChatBot resetKey={resetKey} />
    </AuthProvider>
  )
}
