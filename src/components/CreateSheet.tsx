import { useState, type ReactNode } from 'react'
import { FullSheet } from './FullSheet'
import { useReminderForm } from './useReminderForm'

export type CreateKind = 'event' | 'reminder'
const KINDS: { k: CreateKind; label: string }[] = [{ k: 'event', label: 'Événement' }, { k: 'reminder', label: 'Rappel perso' }]

/**
 * Écran de création du calendrier : « Événement | Rappel perso » tout en haut.
 * Passer de l'un à l'autre ne perd rien de ce qui est saisi.
 */
export function CreateSheet({ start, day, convId, event, onClose }: {
  start: CreateKind; day?: string | null; convId?: string | null
  event: { body: ReactNode; action: { label: string; onClick: () => void; disabled?: boolean }; busy: boolean }
  /** `reminderTyped` : un rappel est commencé mais pas créé */
  onClose: (reminderTyped: boolean) => void
}) {
  const [kind, setKind] = useState(start)
  const reminder = useReminderForm({ active: kind === 'reminder', convId, day })
  return (
    <FullSheet open onClose={() => onClose(reminder.dirty)} title={kind === 'event' ? 'Nouvel événement' : 'Nouveau rappel'} autoFocus
      action={kind === 'event' ? event.action : reminder.action}
      head={<div className="segmented create-kind" role="group" aria-label="Que créer ?">
        {KINDS.map(({ k, label }) => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} disabled={event.busy}
          onClick={() => setKind(k)}>{label}</button>)}
      </div>}>
      {kind === 'event' ? event.body : reminder.body}
    </FullSheet>
  )
}
