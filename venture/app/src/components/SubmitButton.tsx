'use client';
import { useFormStatus } from 'react-dom';

/** Submit button with a pending label. The form still works without JavaScript. */
export function SubmitButton({ children, pendingText, className = 'btn btn-primary' }: { children: React.ReactNode; pendingText: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending}>
      {pending ? pendingText : children}
    </button>
  );
}
