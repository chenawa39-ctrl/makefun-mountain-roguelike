// Keyboard input: arrows and hjkl move, letters act, Enter starts, ? helps.
// Returns a queue of pressed keys; the main loop drains one per frame.
export function createInput() {
  const queue = [];
  const MOVES = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    k: [0, -1], j: [0, 1], h: [-1, 0], l: [1, 0],
  };
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    const key = event.key;
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      event.preventDefault();
    }
    queue.push(key.length === 1 ? key.toLowerCase() : key);
  });
  return {
    take() {
      return queue.splice(0, queue.length);
    },
    moveOf(key) {
      return MOVES[key] ?? null;
    },
  };
}
