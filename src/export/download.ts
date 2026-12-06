/** Fixed names: nothing derived from the content ever goes into a file name. */
export function fileName(ext: 'png' | 'svg' | 'stl'): string {
  return `relief-qr.${ext}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
