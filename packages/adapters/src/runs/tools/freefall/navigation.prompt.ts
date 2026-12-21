export function navigationTask(labels: string[]) {
  return `Visit these document sections in order using one press #N per link. Stop after the last section. Sections: ${JSON.stringify(labels)}`;
}
