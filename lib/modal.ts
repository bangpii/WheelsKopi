import type { MouseEvent } from "react";

export function isBackdropClick(event: MouseEvent<HTMLElement>) {
  return event.target === event.currentTarget;
}

export function closeOnBackdrop(onClose: () => void) {
  return (event: MouseEvent<HTMLElement>) => {
    if (isBackdropClick(event)) onClose();
  };
}
