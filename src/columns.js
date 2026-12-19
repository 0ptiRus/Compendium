const key = "compendium.columnWeights.v1";
const minimum = 112;
const equal = () => [1 / 3, 1 / 3, 1 / 3];
let weights = equal();
let observer;
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (
    Array.isArray(saved) &&
    saved.length === 3 &&
    saved.every((x) => Number.isFinite(x) && x >= 0) &&
    Math.abs(saved.reduce((a, b) => a + b) - 1) < 1e-6
  )
    weights = saved;
} catch {
  /* Storage is optional for layout preferences. */
}

export function resizeColumns(table, t) {
  const heads = [...table.tHead.rows[0].cells];
  const fields = heads.slice(1, 4);
  const scroll = table.parentElement;
  const space = () =>
    Math.max(520, scroll.clientWidth) -
    heads[0].offsetWidth -
    heads[4].offsetWidth -
    3 * minimum;
  const handles = [];
  function paint(save = false) {
    const room = space();
    fields.forEach((head, i) => {
      head.style.width = `${minimum + weights[i] * room}px`;
    });
    handles.forEach((handle, i) => {
      handle.setAttribute("aria-valuenow", Math.round(weights[i] * 100));
      handle.setAttribute(
        "aria-valuemax",
        Math.round((weights[i] + weights[i + 1]) * 100),
      );
    });
    if (save)
      try {
        localStorage.setItem(key, JSON.stringify(weights));
      } catch {
        /* In-memory only. */
      }
  }
  for (const i of [0, 1]) {
    const grip = document.createElement("span");
    handles.push(grip);
    grip.className = "grip";
    grip.tabIndex = 0;
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-orientation", "vertical");
    grip.setAttribute("aria-valuemin", "0");
    grip.setAttribute(
      "aria-label",
      `${fields[i].textContent} / ${fields[i + 1].textContent}`,
    );
    grip.title = t(
      "Перетащите границу · двойной щелчок — равные столбцы",
      "Drag to resize · double-click for equal columns",
    );
    fields[i].append(grip);
    function move(initial, dx, save) {
      const sum = initial[i] + initial[i + 1];
      weights[i] = Math.min(sum, Math.max(0, initial[i] + dx / space()));
      weights[i + 1] = sum - weights[i];
      paint(save);
    }
    let drag = null;
    grip.onpointerdown = (e) => {
      if (e.button !== 0 || drag) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, initial: weights.slice() };
      grip.classList.add("moving");
    };
    grip.onpointermove = (e) => {
      if (drag?.id === e.pointerId)
        move(drag.initial, e.clientX - drag.x, false);
    };
    grip.onlostpointercapture = () => {
      drag = null;
      grip.classList.remove("moving");
      paint(true);
    };
    const reset = () => {
      weights = equal();
      paint(true);
    };
    grip.ondblclick = reset;
    grip.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === "Home") reset();
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft")
        move(
          weights.slice(),
          (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 32 : 8),
          true,
        );
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
  }
  observer?.disconnect();
  observer = new ResizeObserver(() => paint());
  observer.observe(scroll);
  paint();
}
