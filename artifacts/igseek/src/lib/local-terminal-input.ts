import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// For opted-in development processes only. Match the VM input convention
// without printing data in a command or writing it into the user's workspace.
export async function temporaryInput(text: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "igseek-input-"));
  const file = path.join(dir, "input.txt");
  const dispose = () => fs.rm(dir, {recursive:true,force:true}).catch(()=>{});
  try {
    await fs.writeFile(file, text, {mode:0o600,flag:"wx"});
    return {file,dispose};
  } catch (error) {
    await dispose();
    throw error;
  }
}
