// compat-shim(after v0.40.0): historical audit rows are immutable.
const previous = "koala.";
const current = "secondfire.";

export function auditAction(action: string) {
  return action.startsWith(previous) ? current + action.slice(previous.length) : action;
}

export function auditActionFilter(action: string) {
  const name = auditAction(action);
  return name.startsWith(current) ? { in: [name, previous + name.slice(current.length)] } : name;
}
