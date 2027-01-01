/** One part of the streets, by way of the host: from this computer, or fetched and kept there. Who shows the map hears whether it could be had. */
export const reach = new Set<(reached: boolean) => void>();
export async function tileBytes(z: number, x: number, y: number): Promise<Uint8Array<ArrayBuffer>> {
  const got = await window.mobius.maps?.tile(z, x, y);
  reach.forEach((h) => h(!!got?.ok));
  if (!got?.ok) throw new Error(got?.message ?? 'Maps is not available.');
  const raw = atob(got.base64), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
