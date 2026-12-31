import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Fail-loud guard against posts that build without their text.
 *
 * Astro's glob loader catches a Markdown rendering error, logs it and stores
 * the entry without HTML, so the build stays green and the page ships with a
 * title, a FAQ and nothing in between. That is how twelve post pages went out
 * empty in December 2026: Chromium crashed while drawing Mermaid diagrams
 * under ARM emulation, inside the Docker build that no test looks at.
 *
 * Runs as a part of `pnpm build`, so it covers every build, the Docker one too.
 */
const DIST_CLIENT_DIR = resolve(process.cwd(), "dist/client");
const POST_ROOTS: ReadonlyArray<string> = ["blog", "en/blog"];

/** The wrapper PostLayout puts around the rendered Markdown. */
const POST_BODY = /<div\b[^>]*\bclass="[^"]*\bpost__body\b[^"]*"[^>]*>/;
const EMPTY_POST_BODY = new RegExp(`${POST_BODY.source}\\s*</div>`);

const htmlFilesUnder = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
};

export const findEmptyPostBodies = async (
  distClientDir: string = DIST_CLIENT_DIR,
): Promise<{ readonly checked: number; readonly issues: readonly string[] }> => {
  const files = (
    await Promise.all(POST_ROOTS.map((root) => htmlFilesUnder(join(distClientDir, root))))
  ).flat();
  const pages = await Promise.all(
    files.map(async (file) => ({
      page: relative(distClientDir, file).split(sep).join("/"),
      html: await readFile(file, "utf8"),
    })),
  );

  // Legacy redirects live under the same folders and have no post body.
  const posts = pages.filter(({ html }) => POST_BODY.test(html));
  // No post at all means the guard went blind, e.g. the class was renamed.
  if (posts.length === 0) {
    return { checked: 0, issues: [`no post page found under ${distClientDir}, nothing checked`] };
  }

  return {
    checked: posts.length,
    issues: posts
      .filter(({ html }) => EMPTY_POST_BODY.test(html))
      .map(({ page }) => `${page}: the post has no text`),
  };
};

const run = async (): Promise<number> => {
  const { checked, issues } = await findEmptyPostBodies();
  for (const issue of issues) {
    console.error(`[post-bodies] ${issue}`);
  }
  if (issues.length > 0) {
    console.error(`[post-bodies] look for "Error rendering" in the build log above`);
    return 1;
  }
  process.stdout.write(`[post-bodies] ${checked} post pages have text\n`);
  return 0;
};

const entrypoint = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (entrypoint === import.meta.url) {
  process.exitCode = await run();
}
