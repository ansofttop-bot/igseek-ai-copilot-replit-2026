export async function downloadBrowserFile(name: string, source: string | undefined, content?: string): Promise<void> {
  let blob: Blob;
  if (typeof content === "string") {
    blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  } else if (source) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
    blob = await response.blob();
  } else {
    throw new Error("File content is unavailable");
  }

  downloadBrowserBlob(name, blob);
}

export function downloadBrowserBlob(name: string, blob: Blob): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = name || "download";
  anchor.rel = "noopener";
  anchor.style.position = "fixed";
  anchor.style.left = "-10000px";
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  }, 1500);
}
