import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { IconEye, IconEyeOff } from './Icons'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { value: string }

/** Champ mot de passe : la dernière lettre tapée s'affiche un instant (comme sur Android) + bouton œil.
 *  Le champ reste un vrai type=password : le clavier n'apprend pas le mot de passe, les gestionnaires le reconnaissent. */
export function PasswordInput({ value, onChange, className, ...rest }: Props) {
  const [show, setShow] = useState(false)
  const [peek, setPeek] = useState<{ c: string; n: number } | null>(null)
  const prev = useRef(value)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { if (!value) setPeek(null); prev.current = value }, [value])

  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value
    clearTimeout(timer.current)
    if (v.length > prev.current.length) {
      // caractère tapé : celui juste avant le curseur (data peut contenir plusieurs lettres au collage)
      const at = e.target.selectionStart ?? v.length
      const c = (e.nativeEvent as InputEvent).data?.slice(-1) || v[at - 1] || v.at(-1)!
      setPeek((p) => ({ c, n: (p?.n ?? 0) + 1 }))
      timer.current = setTimeout(() => setPeek(null), 1200)
    } else setPeek(null)
    prev.current = v
    onChange?.(e)
  }

  return (
    <div className={`pw-field${className ? ` ${className}` : ''}`}>
      <input {...rest} type={show ? 'text' : 'password'} value={value} onChange={change}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      {peek && !show && <span key={peek.n} className="pw-peek" aria-hidden>{peek.c === ' ' ? '␣' : peek.c}</span>}
      {/* pointerdown sans défaut : le champ garde le focus, le clavier reste ouvert */}
      <button type="button" className="pw-eye" tabIndex={-1} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        onPointerDown={(e) => e.preventDefault()} onClick={() => setShow((s) => !s)}>
        {show ? <IconEyeOff /> : <IconEye />}
      </button>
    </div>
  )
}
