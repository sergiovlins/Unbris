export interface ToastMessage {
  id: number;
  text: string;
  kind: "ok" | "error";
}

export default function Toasts({ items }: { items: ToastMessage[] }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
    </div>
  );
}
