/** Questions a running task asks before doing something set to "Ask first". */
export interface Approval {
  title: string;
  description: string;
  answer: (approved: boolean) => void;
}

let queue: Approval[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const approvals = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  current: () => queue[0],
  ask(item: Approval) {
    queue = [...queue, item];
    emit();
  },
  settle(item: Approval, approved: boolean) {
    if (!queue.includes(item)) return;
    queue = queue.filter((x) => x !== item);
    item.answer(approved);
    emit();
  },
};
