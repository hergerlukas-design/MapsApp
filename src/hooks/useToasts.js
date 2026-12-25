import { useCallback, useState } from 'react';

let nextId = 0;

export const useToasts = () => {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, kind = 'info') => {
    nextId += 1;
    const id = nextId;
    // The same message twice in a row carries no extra information
    setToasts((list) => [...list.filter((x) => x.message !== message), { id, message, kind }].slice(-3));
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 5000);
  }, []);
  return [toasts, push];
};
