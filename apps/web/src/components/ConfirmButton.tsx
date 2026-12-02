import { useEffect, useState, type ComponentProps } from 'react';
import { Button } from './ui/button';

/** Two-step button for actions that can't be undone: the first click asks, the second acts. */
export function ConfirmButton({
  onConfirm,
  confirmLabel = 'Click again to confirm',
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'onClick'> & { onConfirm: () => void; confirmLabel?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <Button
      {...props}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? confirmLabel : children}
    </Button>
  );
}
