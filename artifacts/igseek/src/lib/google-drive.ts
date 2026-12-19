export type DriveFile = { id: string; name: string };

export async function recentDriveFiles(token: string): Promise<DriveFile[]> {
  if (!token) throw new Error("Google Drive sign-in required");
  const params = new URLSearchParams({
    q: "trashed = false", pageSize: "10", orderBy: "modifiedTime desc", fields: "files(id,name)",
  });
  const result = await fetch("https://www.googleapis.com/drive/v3/files?" + params, {
    headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
  });
  if (!result.ok) throw new Error("Google Drive HTTP " + result.status);
  const { files } = await result.json();
  if (!Array.isArray(files)) throw new Error("Invalid Google Drive response");
  return files.filter(file => typeof file?.id === "string" && typeof file?.name === "string")
    .map(({ id, name }) => ({ id, name }));
}
