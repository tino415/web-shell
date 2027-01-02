export function belongsToFocusedControl(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey) return false;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  if (isFormField(target)) return !isInMinibuffer(target) && !acceptsOneLine(event, target);
  return isPressingButton(event, target) && (!isInBufferView(target) || takesEnterItself(target));
}

function isFormField(target: Element): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

function acceptsOneLine(event: KeyboardEvent, target: Element): boolean {
  return event.key === "Enter" && target instanceof HTMLInputElement;
}

function isPressingButton(event: KeyboardEvent, target: Element): boolean {
  return target instanceof HTMLButtonElement && (event.key === "Enter" || event.key === " ");
}

function isInMinibuffer(target: Element): boolean {
  return target.closest('[data-testid="minibuffer"], [data-testid="form"]') !== null;
}

function takesEnterItself(target: Element): boolean {
  const selects = target.hasAttribute("aria-pressed");
  return !selects && target.closest("[data-buttons-take-enter]") !== null;
}

function isInBufferView(target: Element): boolean {
  return target.closest('[data-testid="buffer-host"]') !== null;
}
