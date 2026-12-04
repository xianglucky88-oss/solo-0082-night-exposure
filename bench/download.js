function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const downloadReport = value => save(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), 'night-exposure.json');
export const downloadJson = (name, value) => save(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), name);
export const downloadCanvas = (canvas, mode) => canvas.toBlob(blob => { if (blob) save(blob, `night-${mode}.png`); });
