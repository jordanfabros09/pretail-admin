import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { ShieldX } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Spinner } from './ui/States'
import Button from './ui/Button'

/**
 * Wraps every private page. This is a convenience for the user interface;
 * the REAL protection is Row Level Security in the database.
 */
export default function ProtectedRoute() {
  const { configured, loading, session, isAdmin, needsMfa, recovery, signOut } = useAuth()
  const location = useLocation()

  if (!configured) return <Navigate to="/login" replace />
  if (loading) return <div className="flex h-full items-center justify-center"><Spinner label="Checking your session…" /></div>
  if (recovery) return <Navigate to="/reset-password" replace />
  if (!session || needsMfa) return <Navigate to="/login" replace state={{ from: location.pathname }} />

  if (!isAdmin) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-danger-soft text-danger"><ShieldX size={22} /></div>
        <h1 className="text-[20px] text-ink">Access restricted</h1>
        <p className="max-w-sm text-[13px] text-ink-muted">
          Your account isn’t set up as a Super Admin, or it has been deactivated. Contact the account owner.
        </p>
        <Button onClick={signOut}>Sign out</Button>
      </div>
    )
  }
  return <Outlet />
}
