/**
 * Makes a film's pictures into JPEGs away from the window. A canvas in the window makes its JPEG only when the window
 * has nothing else to do, which while a film plays and is drawn can be a second later; here it is made at once.
 */
const canvas = new OffscreenCanvas(16, 16);
const pen = canvas.getContext('2d');
let turn: Promise<unknown> = Promise.resolve();

self.onmessage = (e: MessageEvent<{ id: number; picture: ImageBitmap; quality: number }>) => {
  const { id, picture, quality } = e.data;
  turn = turn.then(async () => {
    try {
      if (!pen) throw new Error('No canvas here.');
      if (canvas.width !== picture.width || canvas.height !== picture.height) {
        canvas.width = picture.width;
        canvas.height = picture.height;
      }
      // A see-through picture must not show the one before it.
      pen.globalCompositeOperation = 'copy';
      pen.drawImage(picture, 0, 0);
      const jpeg = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
      self.postMessage({ id, jpeg }, { transfer: [jpeg.buffer] });
    } catch (error) {
      self.postMessage({ id, error: String(error) });
    } finally { picture.close(); }
  });
};
