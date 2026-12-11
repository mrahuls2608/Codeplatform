import { realpath } from 'node:fs/promises';
import path from 'node:path';

/**
 * Ubuntu's Java keeps its security settings under /etc, outside the sandbox. Mount only
 * that folder, read-only, the way deploy/judge-trial.sh does. Temurin needs nothing.
 */
export async function javaSettingsDirs(javaHome: string | null): Promise<string[]> {
  if (!javaHome) return [];
  try {
    const file = await realpath(path.join(javaHome, 'conf/security/java.security'));
    if (!file.startsWith('/etc/')) return [];
    return [file.split('/').slice(0, 3).join('/')];
  } catch {
    return [];
  }
}
