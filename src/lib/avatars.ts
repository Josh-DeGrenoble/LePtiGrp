import { supabase } from './supabase'
import { ACCENTS, appColor } from './accent'

// Avatars tirés au hasard à la création d'un compte : liste identique à random_avatar() dans supabase/random-avatar.sql
const EMOJIS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐧', '🐨', '🦉', '🐢', '🐝', '🦖', '👾', '🤖', '👻', '🌵', '🍕', '🎸', '🚀', '⚡']
const BGS = ['#fde68a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#ddd6fe', '#fed7aa', '#a5f3fc', '#fecaca']
export const PRESET_AVATARS = EMOJIS.map((e, i) => `emoji:${e}:${BGS[i % BGS.length]}`)

/** Mélange une couleur avec du blanc (part = part de la couleur) */
function tint(hex: string, part: number) {
  const n = parseInt(hex.slice(1), 16)
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * part + 255 * (1 - part)))
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** Fonds des logos : les 14 couleurs de l'appli en clair (pastel), puis en vif */
export const AVATAR_BGS = [
  ...ACCENTS.map((c) => tint(c, 0.32)),
  ...ACCENTS.map(appColor),
]
export const DEFAULT_BG = AVATAR_BGS[2]

/** Logos par catégorie */
export const LOGO_CATEGORIES: { key: string; label: string; emojis: string[] }[] = [
  { key: 'animals', label: '🐾 Animaux', emojis: ['🦊', '🐼', '🐸', '🦁', '🐯', '🐻', '🐨', '🐶', '🐱', '🐰', '🐭', '🐹', '🐮', '🐷', '🐵', '🐔', '🐧', '🦉', '🦆', '🦅', '🦩', '🦜', '🐺', '🐗', '🐴', '🦄', '🦓', '🦒', '🐘', '🦛', '🦘', '🦥', '🦦', '🦔', '🐿️', '🐢', '🦎', '🐍', '🦖', '🐉', '🐙', '🦑', '🦀', '🐳', '🐬', '🦈', '🐠', '🐝', '🐞', '🦋', '🐌', '🐾'] },
  { key: 'food', label: '🍕 Bouffe', emojis: ['🍕', '🍔', '🍟', '🌭', '🌮', '🌯', '🥙', '🥪', '🥗', '🍝', '🍜', '🍲', '🍛', '🍣', '🍱', '🥟', '🍤', '🍗', '🍖', '🥩', '🥓', '🍳', '🧀', '🥖', '🥐', '🥨', '🥞', '🧇', '🫕', '🍩', '🍪', '🎂', '🍰', '🧁', '🍫', '🍬', '🍿', '🍦', '🍉', '🍓', '🍒', '🍑', '🍍', '🍌', '🥑', '🌶️', '🥕', '🍄'] },
  { key: 'drinks', label: '🍺 Boissons', emojis: ['🍺', '🍻', '🍷', '🥂', '🍾', '🍸', '🍹', '🥃', '🍶', '🧉', '☕', '🍵', '🧋', '🥤', '🧃', '🥛', '🧊', '🍼'] },
  { key: 'sports', label: '⚽ Sports', emojis: ['⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🥏', '🏓', '🏸', '🏒', '⛳', '🎱', '🎳', '🥊', '🥋', '🤺', '🏋️', '🤸', '🧘', '🏃', '🚴', '🏊', '🤽', '🚣', '🧗', '🏄', '🎿', '⛷️', '🏂', '⛸️', '🛹', '🛼', '🎣', '🏇', '🏎️', '🎯', '🏁', '🏆', '🥇'] },
  { key: 'holidays', label: '🏖️ Vacances', emojis: ['🏖️', '🏝️', '🌴', '⛱️', '🌞', '🕶️', '🩴', '👙', '🐚', '🤿', '🏕️', '⛺', '🏔️', '🗻', '🌋', '🏞️', '🌅', '🗼', '🗽', '🏰', '🎡', '🎢', '✈️', '🚗', '🚐', '🚂', '⛵', '🚤', '🛳️', '🧳', '🗺️', '🧭', '📸', '🎒'] },
  { key: 'party', label: '🎉 Fête', emojis: ['🎉', '🎊', '🥳', '🎈', '🎁', '🎂', '🎄', '🎅', '🎃', '🐣', '💍', '👑', '💃', '🕺', '🪩', '🎆', '🎇', '🎭', '🤡', '🍾'] },
  { key: 'hobbies', label: '🎮 Loisirs', emojis: ['🎮', '🕹️', '🎲', '♟️', '🧩', '🃏', '🎸', '🎹', '🥁', '🎤', '🎧', '🎷', '🎺', '🎻', '🎬', '🍿', '📚', '🎨', '📷', '🧶', '🪴', '🛠️', '🏍️', '🚲'] },
  { key: 'nature', label: '🌈 Nature', emojis: ['🌵', '🌲', '🌳', '🌸', '🌻', '🌹', '🌷', '🍀', '🍁', '🍂', '🌾', '🌈', '☀️', '🌙', '⭐', '⚡', '🔥', '❄️', '⛄', '🌊', '🌍', '🪐'] },
  { key: 'life', label: '🏠 Quotidien', emojis: ['🏠', '🏡', '👨‍👩‍👧‍👦', '👶', '🐕', '🛒', '🧺', '🧹', '🛋️', '🔑', '💡', '🧸', '💼', '💻', '🎓', '🏫', '📝', '📅', '💰', '💸', '🚌', '🏥', '⛪', '🏢'] },
  { key: 'fun', label: '😎 Délires', emojis: ['😎', '🤪', '🤠', '🥸', '😈', '👻', '💀', '👽', '👾', '🤖', '🙈', '💩', '🦸', '🧙', '🧛', '🧟', '🥷', '🏴‍☠️', '🚀', '💎', '❤️', '🔥', '💯', '✨'] },
]

/** "emoji:🦊:#fde68a" → { emoji, bg } */
export function parseEmojiAvatar(url: string | null | undefined) {
  if (!url?.startsWith('emoji:')) return null
  const [, emoji, bg] = url.split(':')
  return { emoji, bg }
}
export const emojiAvatar = (emoji: string, bg: string) => `emoji:${emoji}:${bg}`

/** Envoie une image recadrée dans Storage et renvoie son URL publique */
export async function uploadAvatar(uid: string, blob: Blob) {
  const path = `${uid}/${Date.now()}.jpg`
  const { error } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
}
