import { useNavigate } from 'react-router-dom'
import { ToolIcon } from './ToolIcon'
import type { TodoRef } from '../lib/crypto/core'
import { todoLine, todoMore } from '../lib/todo'
import { useLiveTodo } from '../lib/todoLive'

/** Message « reste à prendre », à jour en direct avec le pense-bête : toute la carte ouvre le pense-bête, pour cocher ce qu'on prend */
export function TodoCard({ todo: sent, conv, at }: { todo: TodoRef; conv: string; at: string }) {
  const nav = useNavigate()
  const live = useLiveTodo(sent.l, at)
  const done = !!live && !live.todo && !live.gone
  const todo = live?.todo ?? sent
  return (
    <button className="debt-card todo-card" onClick={() => nav(`/notes/${todo.l}`, { state: { from: `/c/${conv}`, root: `/c/${conv}` } })}
      aria-label={`Ouvrir le pense-bête ${todo.n}`}>
      <span className="debt-head"><ToolIcon kind="notes" size={16} /><b>{todo.n}</b><span aria-hidden>›</span></span>
      {done ? <span>✓ Plus rien à prendre</span> : <>
        <small>{live?.gone ? "Pense-bête supprimé ou plus partagé. Il restait à prendre" : 'Reste à prendre'}</small>
        <span className="todo-items">{todo.i.map((i, k) => <span key={k}>{todoLine(i)}</span>)}</span>
        {todo.r > 0 && <small>{todoMore(todo.r)}</small>}
      </>}
    </button>
  )
}
