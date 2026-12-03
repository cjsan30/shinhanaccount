import { Sentences } from './Sentences';
type ToastProps = { message: string | null; action?: { label: string; onClick: () => void } };
export function Toast({ message, action }: ToastProps) {
  if (!message) return null;
  return <div className={`toast${action ? ' toast--action' : ''}`} role="status"><Sentences text={message} />{action && <button type="button" className="toast__action" onClick={action.onClick}>{action.label}</button>}</div>;
}
