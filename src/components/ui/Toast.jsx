import { createContext, useCallback, useContext, useState } from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'
import { cn } from '../../lib/cn'

const ToastContext = createContext(null)
export const useToast = () => useContext(ToastContext)

const STYLES = {
  success: { icon: CheckCircle2, chip: 'bg-success-soft text-success' },
  error: { icon: AlertCircle, chip: 'bg-danger-soft text-danger' },
  info: { icon: Info, chip: 'bg-brand-soft text-brand' },
}

// Usage: const toast = useToast();  toast.success('Saved', 'Details…')
export function ToastProvider({ children }) {
  const [items, setItems] = useState([])

  const remove = useCallback((id) => setItems((list) => list.filter((t) => t.id !== id)), [])
  const push = useCallback((type, title, message) => {
    const id = crypto.randomUUID()
    setItems((list) => [...list, { id, type, title, message }])
    setTimeout(() => remove(id), 5000)
  }, [remove])

  const api = {
    success: (t, m) => push('success', t, m),
    error: (t, m) => push('error', t, m),
    info: (t, m) => push('info', t, m),
  }

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {items.map((t) => {
          const s = STYLES[t.type]
          return (
            <div key={t.id} className="pointer-events-auto flex items-start gap-3 rounded-card border border-line bg-white p-3 shadow-modal">
              <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', s.chip)}><s.icon size={16} /></div>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold text-ink">{t.title}</p>
                {t.message && <p className="text-[11px] text-ink-muted">{t.message}</p>}
              </div>
              <button onClick={() => remove(t.id)} aria-label="Dismiss" className="text-ink-faint hover:text-ink"><X size={14} /></button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
