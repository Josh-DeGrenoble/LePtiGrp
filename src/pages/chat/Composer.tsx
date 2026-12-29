// Morceau du chat (src/pages/Chat.tsx), sorti pour garder des fichiers lisibles
import { ask, notify } from '../../components/Dialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { errMsg, type Member } from '../../lib/supabase'
import { queueMessage, readCache, writeCache } from '../../lib/network'
import { partIndex } from '../../lib/longText'
import { spaceBlock } from '../../lib/usage'
import { Avatar } from '../../components/Avatar'
import { IconClose, IconSend, IconCamera, IconImage, IconTrash, IconClock, IconReply, IconClip, IconMic } from '../../components/Icons'
import { Sheet } from '../../components/Sheet'
import { ScheduleSheet } from '../../components/ScheduleSheet'
import { scheduleMessage, useScheduled, cancelScheduled, rescheduleMessage, sendScheduledNow, whenLabel, type Scheduled } from '../../lib/scheduled'
import { useLongPress } from '../../components/useLongPress'
import { PhotoEditor } from '../../components/PhotoEditor'
import { uploadPhoto, uploadVideo, uploadChatFile, uploadVoice, orientedPhoto, isVideoFile, HD_MAX } from '../../lib/media'
import { VoiceRecorder } from '../../components/VoiceRecorder'
import type { Voice } from '../../lib/voice'
import { AttachSheet, type Attach } from '../../components/AttachSheet'
import { useDecrypted, type ReplyRef } from '../../lib/e2ee'
import { renderMentions, Quote } from './Line'

export function Composer({ convId, members, me, canMentionAll, reply, replyName, onCancelReply, onTyping }: {
  convId: string; members: Member[]; me: string; canMentionAll: boolean
  reply: ReplyRef | null; replyName: string; onCancelReply: () => void
  /** « En train d'écrire… » : true à chaque frappe, false quand le champ est vidé ou le message envoyé */
  onTyping?: (typing: boolean) => void
}) {
  // Brouillon gardé par conversation (survit à une mise à jour de l'appli ou à un changement de page)
  const [text, setText] = useState(() => readCache<string>(`draft:${convId}`, ''))
  useEffect(() => {
    const t = setTimeout(() => { try { if (text) writeCache(`draft:${convId}`, text); else localStorage.removeItem(`cache:draft:${convId}`) } catch { /* rien */ } }, 300)
    return () => clearTimeout(t)
  }, [text, convId])
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (reply) input.current?.focus() }, [reply])
  const others = useMemo(() => members.filter((m) => m.user_id !== me && m.profiles), [members, me])

  // Suggestions quand le mot sous le curseur commence par @ (n'importe où dans le message, même collé à un mot :
  // certains claviers Android ne mettent pas d'espace) ; caret = position du curseur
  const [caret, setCaret] = useState<number | null>(null)
  const before = text.slice(0, caret ?? text.length)
  const query = /@([^\s@]*)$/.exec(before)?.[1]
  const suggestions = query === undefined ? [] : [
    ...(canMentionAll && 'tous'.startsWith(query.toLowerCase()) ? [{ id: '*', name: 'tous' }] : []),
    ...others.map((m) => ({ id: m.user_id, name: m.profiles!.display_name }))
      .filter((s) => s.name.toLowerCase().startsWith(query.toLowerCase())),
  ]

  const pick = (name: string) => {
    const at = before.replace(/@([^\s@]*)$/, `@${name} `)
    setText(at + text.slice(before.length))
    setCaret(at.length)
    requestAnimationFrame(() => { const el = input.current; if (el) { el.focus(); el.setSelectionRange(at.length, at.length) } })
  }

  const [file, setFile] = useState<Blob | null>(null)
  const [attach, setAttach] = useState<Attach | null>(null)
  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f) }
  // Galerie : une seule photo = éditeur (dessin, texte) ; plusieurs photos ou une vidéo = feuille d'envoi
  const pickMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fs = [...(e.target.files ?? [])].slice(0, 30); e.target.value = ''
    if (fs.length === 1 && !isVideoFile(fs[0])) setFile(fs[0])
    else if (fs.length) setAttach({ kind: 'media', files: fs })
  }
  const pickDoc = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setAttach({ kind: 'file', files: [f] }) }
  const mentionsOf = (t: string) => ({ mentions: others.filter((m) => t.includes(`@${m.profiles!.display_name}`)).map((m) => m.user_id), mention_all: canMentionAll && /(^|\s)@tous\b/.test(t) })
  // Chaque photo / vidéo / fichier = un message (chiffré puis envoyé) ; la légende va dans le message s'il n'y en a
  // qu'un, sinon dans un message texte à la suite (les photos restent groupées en grille)
  const sendAttach = async (a: Attach, caption: string, progress: (i: number, pct?: number, slow?: boolean) => void, snap: boolean, hd: boolean) => {
    const full = await spaceBlock(true)
    if (full) { notify(full); return }
    const one = a.files.length === 1
    let first = true
    for (const [i, f] of a.files.entries()) {
      progress(i)
      const client_id = crypto.randomUUID()
      const text = one ? caption : ''
      const base = { conversation_id: convId, author_id: me, content: text, ...mentionsOf(text), client_id, ...(first && reply ? { reply } : {}), ...(snap && a.kind === 'media' ? { snap } : {}) }
      try {
        if (a.kind === 'file') queueMessage({ ...base, file: await uploadChatFile(convId, client_id, f) })
        else if (isVideoFile(f)) queueMessage({ ...base, photo: await uploadVideo(convId, client_id, f, (p, slow) => progress(i, p, slow), hd) })
        else queueMessage({ ...base, photo: await uploadPhoto(convId, client_id, await orientedPhoto(f, 0, hd ? HD_MAX : undefined), hd) })
        first = false
      } catch (e) { notify(`${a.files.length > 1 ? `${f.name} : ` : ''}${errMsg(e)}`) }
    }
    if (!one && caption.trim() && !first) queueMessage({ conversation_id: convId, author_id: me, content: caption.trim(), ...mentionsOf(caption) })
    if (!first) onCancelReply()
    setAttach(null)
  }
  // Photo : chiffrée puis envoyée tout de suite dans Storage ; le message (avec sa clé) suit le chemin habituel
  const sendPhoto = async (canvas: HTMLCanvasElement, caption: string, snap: boolean, hd: boolean) => {
    const full = await spaceBlock(true)
    if (full) throw new Error(full)
    const client_id = crypto.randomUUID()
    const photo = await uploadPhoto(convId, client_id, canvas, hd)
    const mentions = others.filter((m) => caption.includes(`@${m.profiles!.display_name}`)).map((m) => m.user_id)
    queueMessage({ conversation_id: convId, author_id: me, content: caption, mentions, mention_all: canMentionAll && /(^|\s)@tous\b/.test(caption), photo, client_id, ...(reply ? { reply } : {}), ...(snap ? { snap } : {}) })
    setFile(null); onCancelReply()
  }

  // Message vocal : la barre d'enregistrement prend la place de la zone de saisie ; en cas d'échec, l'enregistrement est gardé
  const [recording, setRecording] = useState(false)
  const lastSend = useRef(0)
  const startVoice = () => {
    if (Date.now() - lastSend.current < 700) return  // double appui sur Envoyer : le micro vient de prendre sa place
    onTyping?.(false)
    setRecording(true)
  }
  const sendVoice = async (v: Voice) => {
    const full = await spaceBlock(true)
    if (full) throw new Error(full)
    const client_id = crypto.randomUUID()
    const file = await uploadVoice(convId, client_id, v)
    queueMessage({ conversation_id: convId, author_id: me, content: '', mentions: [], mention_all: false, file, client_id, ...(reply ? { reply } : {}) })
    setRecording(false); onCancelReply()
  }

  // Anti double envoi : le champ est vidé tout de suite (avant la vérification de place, qui peut attendre le
  // réseau) et un verrou ignore les appuis suivants ; si l'envoi est bloqué, le texte revient dans le champ
  const sendLock = useRef(false)
  const send = async () => {
    const content = text.trim()
    if (!content || sendLock.current) return
    sendLock.current = true
    lastSend.current = Date.now()
    const replyTo = reply
    setText(''); onTyping?.(false)
    input.current?.focus()
    try {
      const full = await spaceBlock(false)
      if (full) { setText((t) => t || content); notify(full); return }
      const mentions = others.filter((m) => content.includes(`@${m.profiles!.display_name}`)).map((m) => m.user_id)
      // Le message part dans la file d'attente : envoyé tout de suite, ou au retour du réseau
      queueMessage({ conversation_id: convId, author_id: me, content, mentions, mention_all: canMentionAll && /(^|\s)@tous\b/.test(content), ...(replyTo ? { reply: replyTo } : {}) })
      onCancelReply()
      try { localStorage.removeItem(`cache:draft:${convId}`) } catch { /* rien */ }
    } finally { sendLock.current = false }
  }

  // Appui long sur Envoyer : programmer l'envoi (chiffré maintenant, envoyé par le serveur à l'heure dite)
  const [scheduling, setScheduling] = useState(false)
  const sendPress = useLongPress(() => { if (text.trim()) setScheduling(true) }, () => send())
  const schedLock = useRef(false)
  const schedule = async (at: Date) => {
    const content = text.trim()
    if (!content || schedLock.current) return
    schedLock.current = true
    try {
      await scheduleMessage({ conversation_id: convId, author_id: me, content, ...mentionsOf(content), ...(reply ? { reply } : {}) }, at)
    } catch (e) { return notify(errMsg(e)) } finally { schedLock.current = false }
    setScheduling(false); setText(''); onCancelReply(); onTyping?.(false)
    try { localStorage.removeItem(`cache:draft:${convId}`) } catch { /* rien */ }
    scheduled.reload()
  }
  const scheduled = useScheduled(convId)
  const [schedOpen, setSchedOpen] = useState(false)

  return (
    <div className="composer-wrap">
      {scheduled.list.length > 0 && <button className="sched-bar pop-in" onClick={() => setSchedOpen(true)}>
        <IconClock size={16} /><span>{firsts(scheduled.list).length > 1 ? `${firsts(scheduled.list).length} messages programmés` : 'Message programmé'} · {whenLabel(scheduled.list[0].send_at)}</span>
      </button>}
      <ScheduleSheet open={scheduling} onClose={() => setScheduling(false)} preview={text.trim()} onPick={schedule} />
      <ScheduledList open={schedOpen} onClose={() => setSchedOpen(false)} list={scheduled.list} names={new Map(members.map((m) => [m.user_id, m.profiles?.display_name ?? '?']))} />
      {suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((s) => (
            <button key={s.id} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s.name)}>
              {s.id === '*' ? <b>@tous</b> : <><Avatar name={s.name} size={24} /> {s.name}</>}
            </button>
          ))}
        </div>
      )}
      {reply && <div className="reply-bar pop-in">
        <IconReply size={18} /><Quote r={reply} name={replyName} />
        <button className="icon-btn" onClick={onCancelReply} aria-label="Annuler la réponse"><IconClose size={18} /></button>
      </div>}
      {file && <PhotoEditor file={file} onCancel={() => setFile(null)} onSend={sendPhoto} />}
      <AttachSheet attach={attach} onClose={() => setAttach(null)} onSend={sendAttach} />
      {recording ? <VoiceRecorder onClose={() => setRecording(false)} onSend={sendVoice} /> : <div className="composer">
        {!text && <>
          <label className="icon-btn composer-media" aria-label="Prendre une photo"><IconCamera />
            <input type="file" accept="image/*" capture="environment" hidden onChange={pickFile} /></label>
          <label className="icon-btn composer-media" aria-label="Choisir des photos ou une vidéo"><IconImage />
            <input type="file" accept="image/*,video/*" multiple hidden onChange={pickMedia} /></label>
          {/* aucun type image dans accept : sinon Chrome Android propose d'abord appareil photo / galerie au lieu de « Fichiers » */}
          <label className="icon-btn composer-media" aria-label="Joindre un fichier (PDF, billet…)"><IconClip size={22} />
            <input type="file" accept="application/pdf,.pdf,application/vnd.apple.pkpass,.pkpass,text/plain,.txt" hidden onChange={pickDoc} /></label>
        </>}
        <textarea ref={input} rows={1} placeholder="Message…" value={text}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); onTyping?.(!!e.target.value.trim()) }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send() } }} />
        {!text.trim() ? <button key="mic" className="send" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={startVoice}
          aria-label="Enregistrer un message vocal"><IconMic /></button>
        : <button key="send" className="send" {...sendPress} onPointerDown={(e) => { e.preventDefault(); sendPress.onPointerDown(e) }} onMouseDown={(e) => e.preventDefault()}
          aria-label="Envoyer (appui long : programmer)"><IconSend /></button>}
      </div>}
    </div>
  )
}

const firsts = (list: Scheduled[]) => list.filter((s) => partIndex(s.client_id) === 1)

/** Mes messages programmés dans la conv : envoyer maintenant, changer l'heure, supprimer */
export function ScheduledList({ open, onClose, list, names }: { open: boolean; onClose: () => void; list: Scheduled[]; names: Map<string, string> }) {
  const plainOf = useDecrypted(list)
  const [moving, setMoving] = useState<Scheduled | null>(null)
  useEffect(() => { if (open && !list.length) onClose() }, [open, list.length, onClose])
  // message séparé en morceaux : une seule ligne, chaque action vaut pour tous (dans l'ordre)
  const each = async (s: Scheduled, fn: (x: Scheduled) => Promise<unknown>) => {
    const all = list.filter((x) => x === s || plainOf(x)?.part?.g === s.client_id).sort((a, b) => partIndex(a.client_id) - partIndex(b.client_id))
    for (const x of all) await fn(x)
  }
  const run = async (fn: () => Promise<unknown>) => { try { await fn() } catch (e) { notify(errMsg(e)) } }
  return <>
    <Sheet open={open && !moving} onClose={onClose} title="Messages programmés">
      <div className="sched-list">
        {firsts(list).map((s) => {
          const p = plainOf(s)
          return <div key={s.id} className="sched-item">
            <div className="sched-when"><IconClock size={15} /> {whenLabel(s.send_at)}</div>
            <div className="sched-text">{!p ? '🔒 Déchiffrement…' : p.text ? renderMentions(p.text, names) : '…'}</div>
            <div className="sched-actions">
              <button onClick={() => run(() => each(s, sendScheduledNow))}><IconSend size={16} /> Envoyer</button>
              <button onClick={() => setMoving(s)}><IconClock size={16} /> Heure</button>
              <button className="danger" onClick={async () => { if (await ask('Supprimer ce message programmé ?')) run(() => each(s, cancelScheduled)) }}><IconTrash size={16} /></button>
            </div>
          </div>
        })}
      </div>
    </Sheet>
    <ScheduleSheet open={!!moving} onClose={() => setMoving(null)} action="Déplacer" initial={moving?.send_at}
      preview={moving ? plainOf(moving)?.text : undefined}
      onPick={async (d) => { if (moving) await run(() => each(moving, (x) => rescheduleMessage(x, d))); setMoving(null) }} />
  </>
}
