/**
 * Where this fork gets its updates from. The updater shell scripts hold their
 * own copy of these values; releases.test.ts checks that they all agree.
 */
export const UPDATE_REPO_OWNER = "BenBaril83";
export const UPDATE_REPO_NAME = "proxmoxve-local";
export const UPDATE_REPO = `${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}`;

export interface GitHubRelease {
  tag_name: string;
  name: string;
  published_at: string | null;
  html_url: string;
  body: string;
  prerelease: boolean;
  draft: boolean;
}

/**
 * Published releases, newest first. GitHub also lists drafts when the request
 * carries a token with write access, and a draft can't be installed.
 */
export function publishedReleases(releases: GitHubRelease[]): GitHubRelease[] {
  const time = (r: GitHubRelease) => new Date(r.published_at ?? 0).getTime();
  return releases.filter((r) => !r.draft).sort((a, b) => time(b) - time(a));
}

/** "v1.2.0" -> "1.2.0", matching what the updater writes to VERSION. */
export function versionFromTag(tag: string): string {
  return tag.replace(/^v/, "");
}

/** Only tags of this shape may be passed to the updater as an argument. */
export function isInstallableTag(tag: string): boolean {
  return /^v[0-9A-Za-z][0-9A-Za-z._-]*$/.test(tag);
}
