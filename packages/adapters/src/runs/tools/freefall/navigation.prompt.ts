export function screenTask(title: string) {
  return `Navigate the remote desktop to ${JSON.stringify(title)}. Use only a single left click (click X Y) or a navigation key (press up, down, left, right, home, end, pageup, pagedown, tab or esc). Never modify data, confirm, submit or type. Stop if uncertain.`;
}

export function navigationTask(labels: string[]) {
  return `Visit these document sections in order using one press #N per link. Stop after the last section. Sections: ${JSON.stringify(labels)}`;
}
