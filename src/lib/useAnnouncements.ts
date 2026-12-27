import { useCallback, useEffect, useState } from 'react'
import { supabase, liveChannel } from './supabase'
import { useMe } from './auth'
import { useOnResume } from './network'
import { cachedAnnouncements, fetchAnnouncements, type Announcement } from './announcements'

/** Mes annonces (cache d'abord), rechargées en direct et au retour dans l'appli */
export function useAnnouncements() {
  const me = useMe()
  const [list, setList] = useState<Announcement[]>(cachedAnnouncements)
  const [loaded, setLoaded] = useState(false)
  const load = useCallback(async () => {
    if (!me) return
    const l = await fetchAnnouncements(me)
    if (l) setList(l)
    setLoaded(true)
  }, [me])
  useOnResume(load)
  useEffect(() => {
    load()
    const ch = liveChannel('announcements')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_recipients', filter: `user_id=eq.${me}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, me])
  return { list, loaded }
}
