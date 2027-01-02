/** The bytes that base64 stands for. `Uint8Array.from` with a function calls it for each of them, which for a model of 20 MB holds the window for a second and a half. */
export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64), bytes = new Uint8Array(text.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}
