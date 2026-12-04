/**
 * 教程配图和短视频。文件名写在 Markdown 里，例如 ![库位](locations.png)。
 * 缺文件就不当图片画出来，正文仍然完整。
 */
const files = import.meta.glob('./media/*.{png,jpg,jpeg,webp,gif,mp4,webm}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export function mediaUrl(file: string): string | undefined {
  if (!/^[\w.-]+$/.test(file)) return undefined;
  return files[`./media/${file}`];
}

export function isVideo(file: string): boolean {
  return /\.(mp4|webm)$/i.test(file);
}
