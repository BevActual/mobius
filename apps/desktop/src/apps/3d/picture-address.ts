/** A picture worked out here, as an address an image can show: the app's own window refuses pictures at `blob:` ones (img-src in interface_files.rs). */
export const addressOf = (blob: Blob): Promise<string> => new Promise((done, fail) => {
  const f = new FileReader();
  f.onload = () => done(f.result as string); f.onerror = () => fail(new Error('The picture could not be read.'));
  f.readAsDataURL(blob);
});
