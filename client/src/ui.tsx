import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { api } from './api'

export function notify(message: string) {
  window.dispatchEvent(new CustomEvent('remote-notice', { detail: message }))
}
export function report(error: unknown) {
  notify(
    error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
      ? error.message
      : '连接失败，请检查本地服务',
  )
}
export async function send(path: string, name: string) {
  try {
    const result = await api<{ device: string }>(path, 'POST')
    notify(result.device + ' 已模拟发送「' + name + '」')
  } catch (error) {
    report(error)
  }
}
export function Notice() {
  const [message, setMessage] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer: number
    function show(event: Event) {
      setMessage((event as CustomEvent<string>).detail)
      ref.current?.showPopover()
      window.clearTimeout(timer)
      timer = window.setTimeout(() => ref.current?.hidePopover(), 2200)
    }
    window.addEventListener('remote-notice', show)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('remote-notice', show)
    }
  }, [])
  return (
    <div className="notice" popover="manual" role="status" ref={ref}>
      {message}
    </div>
  )
}

export function Dialog({
  title,
  close,
  busy,
  children,
  back,
  className = '',
}: {
  title: string
  close: () => void
  busy?: boolean
  children: ReactNode
  back?: ReactNode
  className?: string
}) {
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    // The server renders an open dialog. Upgrade it to a modal after hydration.
    if (node.open) node.close()
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      open
      className={'panel ' + className}
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="panel-title">
        {back}
        <h2 id={id}>{title}</h2>
        <button className="icon" aria-label="关闭" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Popover({
  label,
  trigger,
  children,
  className,
}: {
  label: string
  trigger: ReactNode
  children: ReactNode
  className: string
}) {
  const id = useId()
  const content = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  function position() {
    const el = content.current!
    if (!el.matches(':popover-open')) return
    const rect = triggerRef.current!.getBoundingClientRect()
    el.style.left = Math.max(8, rect.right - el.offsetWidth) + 'px'
    el.style.top =
      Math.max(
        8,
        rect.bottom + el.offsetHeight + 12 > window.innerHeight
          ? rect.top - el.offsetHeight - 6
          : rect.bottom + 6,
      ) + 'px'
  }
  return (
    <>
      <button
        className={className}
        ref={triggerRef}
        aria-label={label}
        popoverTarget={id}
        onClick={() =>
          requestAnimationFrame(() => {
            if (content.current) position()
          })
        }
      >
        {trigger}
      </button>
      <div
        id={id}
        ref={content}
        popover="auto"
        className="flyout"
        onToggle={position}
        onClick={() => content.current?.hidePopover()}
      >
        {children}
      </div>
    </>
  )
}
