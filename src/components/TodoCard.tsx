import { useNavigate } from 'react-router-dom'
import { ToolIcon } from './ToolIcon'
import type { TodoRef } from '../lib/crypto/core'
import { todoLine, todoMore } from '../lib/todo'

/** Message « reste à prendre » : toute la carte ouvre le pense-bête, pour cocher ce qu'on prend */
export function TodoCard({ todo, conv }: { todo: TodoRef; conv: string }) {
  const nav = useNavigate()
  return (
    <button className="debt-card todo-card" onClick={() => nav(`/notes/${todo.l}`, { state: { from: `/c/${conv}`, root: `/c/${conv}` } })}
      aria-label={`Ouvrir le pense-bête ${todo.n}`}>
      <span className="debt-head"><ToolIcon kind="notes" size={16} /><b>{todo.n}</b><span aria-hidden>›</span></span>
      <small>Reste à prendre</small>
      <span className="todo-items">{todo.i.map((i, k) => <span key={k}>{todoLine(i)}</span>)}</span>
      {todo.r > 0 && <small>{todoMore(todo.r)}</small>}
    </button>
  )
}
