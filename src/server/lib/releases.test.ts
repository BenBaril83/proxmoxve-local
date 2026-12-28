// @vitest-environment node
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  type GitHubRelease,
  UPDATE_REPO_NAME,
  UPDATE_REPO_OWNER,
  isInstallableTag,
  publishedReleases,
  versionFromTag,
} from "./releases";

const release = (over: Partial<GitHubRelease>): GitHubRelease => ({
  tag_name: "v1.0.0",
  name: "",
  published_at: "2026-01-01T00:00:00Z",
  html_url: "",
  body: "",
  prerelease: false,
  draft: false,
  ...over,
});

describe("update source", () => {
  it.each(["update.sh", "update-engine.sh", "pre-release-updater.sh"])(
    "%s uses the same repository as the app",
    (file) => {
      const text = readFileSync(join(process.cwd(), file), "utf8");
      expect(text).toContain(`REPO_OWNER="${UPDATE_REPO_OWNER}"`);
      expect(text).toContain(`REPO_NAME="${UPDATE_REPO_NAME}"`);
      expect(text).not.toContain("community-scripts/ProxmoxVE-Local");
    },
  );
});

describe("publishedReleases", () => {
  it("drops drafts and sorts newest first", () => {
    const tags = publishedReleases([
      release({ tag_name: "v1.0.0" }),
      release({ tag_name: "v3.0.0", draft: true, published_at: null }),
      release({ tag_name: "v2.0.0", published_at: "2026-02-01T00:00:00Z" }),
    ]).map((r) => r.tag_name);
    expect(tags).toEqual(["v2.0.0", "v1.0.0"]);
  });
});

describe("tags", () => {
  it("strips only a leading v", () => {
    expect(versionFromTag("v1.2.0-dev")).toBe("1.2.0-dev");
    expect(versionFromTag("1.2.0-dev")).toBe("1.2.0-dev");
  });
  it("rejects tags that are unsafe or that the updater ignores", () => {
    expect(isInstallableTag("v1.2.3-fork.1")).toBe(true);
    for (const tag of ["1.2.3", "v1 --x", "v1;id", "v../x", "v"])
      expect(isInstallableTag(tag)).toBe(false);
  });
});
