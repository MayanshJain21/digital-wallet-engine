export default async function stopContainers(): Promise<void> {
  await Promise.all((globalThis.testContainers ?? []).map((container) => container.stop()));
}
