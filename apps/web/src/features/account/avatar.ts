/**
 * Turns a chosen photo into a small square-ish JPEG data URL (at most 512 px on its longest
 * side), so phone photos of any size fit the 1 MB limit. The server checks the bytes again.
 */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|heic|heif|gif)$/.test(file.type) && file.type !== '') {
    throw new Error('Choose a photo (PNG, JPEG or WebP).');
  }
  if (file.size > 25 * 1024 * 1024)
    throw new Error('That photo is too large. Choose one under 25 MB.');
  // A data: URL rather than a blob: one, which the app's Content Security Policy allows.
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("That file couldn't be read."));
    reader.readAsDataURL(file);
  });
  {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file couldn't be opened as a photo."));
      el.src = url;
    });
    const max = 512;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("This browser can't prepare the photo.");
    ctx.fillStyle = '#101827';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.86);
  }
}
