export type Project = { owner: string; name: string };

/** Only the front page of a project: github.com/owner/name. Every address we use is built again from these two words. */
export function readLink(text: string): Project | null {
  const m = text.trim().match(/^(?:https:\/\/)?(?:www\.)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100})\/?$/i);
  const name = m?.[2]!.replace(/\.git$/i, '');
  return m && name && !/^\.+$/.test(name) ? { owner: m[1]!, name } : null;
}
