// The repo's own conventions, held by a test and not by a paragraph (docs/verification.md: hold each
// rule in the cheapest layer that can hold it). Each of these was prose in AGENTS.md or in the
// verification skill, and review was its only reader. A failure says what to do.
//
//   - where agent instructions and skills live
//   - the shape of a verify-court-feel feature file, and that its commands exist
//   - every asset and runtime library has a line in CREDITS.md
//   - a link in the docs leads somewhere
//   - the tests ESLint still lets cast to `any` are the ones that do
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8');

/** every file git tracks, with its mode (120000 is a symlink) */
const tracked: { mode: string; file: string }[] = execFileSync('git', ['ls-files', '-s'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [meta, file] = line.split('\t');
    return { mode: meta.split(' ')[0], file };
  })
  // a file deleted in the working tree and not yet committed is on its way out
  .filter(({ file }) => fs.existsSync(path.join(root, file)) || fs.lstatSync(path.join(root, file), { throwIfNoEntry: false }));
const files = tracked.map((t) => t.file);

const SKILLS = '.agents/skills/';
const FEATURES = `${SKILLS}verify-court-feel/features/`;

describe('agent instructions live in one place every coding agent reads', () => {
  it('project instructions are AGENTS.md at the root, not a tool’s own file', () => {
    const own = [
      /(^|\/)CLAUDE(\.local)?\.md$/,
      /(^|\/)GEMINI\.md$/,
      /(^|\/)\.cursorrules$/,
      /^\.cursor\//,
      /(^|\/)\.windsurfrules$/,
      /(^|\/)\.clinerules$/,
      /^\.github\/copilot-instructions\.md$/,
      /.\/AGENTS\.md$/,
    ];
    const found = files.filter((file) => own.some((pattern) => pattern.test(file)));
    expect(found, `Move what these say into the root AGENTS.md and delete them: one file, read by every agent.`).toEqual([]);
  });

  it('a skill is .agents/skills/<name>/SKILL.md, named as its folder, and says when to use it', () => {
    const folders = [...new Set(files.filter((f) => f.startsWith(SKILLS)).map((f) => f.slice(SKILLS.length).split('/')[0]))];
    for (const name of folders) {
      const file = `${SKILLS}${name}/SKILL.md`;
      // a folder of helpers with no SKILL.md is no skill: nothing registers it, and nothing is asked of it
      if (!files.includes(file)) {
        expect(
          files.filter((f) => f.startsWith(`${SKILLS}${name}/`) && f.endsWith('.md')),
          `${SKILLS}${name}/ has pages but no SKILL.md to register them`,
        ).toEqual([]);
        continue;
      }
      const front = /^---\n([\s\S]*?)\n---\n/.exec(read(file))?.[1] ?? '';
      expect(/^name: (.+)$/m.exec(front)?.[1], `${file}: the front matter's name is the folder's name`).toBe(name);
      expect(
        /^description: \S.{40,}$/m.test(front),
        `${file}: the front matter's description says what the skill does and when to use it`,
      ).toBe(true);
    }
  });

  it('.claude/skills is a link to .agents/skills, and no tool’s directory holds a skill of its own', () => {
    const link = tracked.find((t) => t.file === '.claude/skills');
    expect(link?.mode, '.claude/skills is a symlink (git mode 120000), so Claude Code registers the same skills').toBe('120000');
    expect(fs.readlinkSync(path.join(root, '.claude/skills'))).toBe('../.agents/skills');
    const real = files.filter((f) => f.startsWith('.claude/') && f !== '.claude/skills' && f !== '.claude/settings.json');
    expect(real, 'Put it under .agents/ and link to it only if the tool cannot read it there.').toEqual([]);
  });
});

describe('a verify-court-feel feature file is a recipe every reader can run', () => {
  const index = files.includes(`${FEATURES}README.md`) ? read(`${FEATURES}README.md`) : '';
  const features = files.filter((f) => f.startsWith(FEATURES) && f.endsWith('.md') && !f.endsWith('/README.md'));
  /** the commands the helper has, read from its own help */
  const commands = new Set(
    execFileSync('node', [path.join(root, SKILLS, 'verify-court-feel/court.mjs'), 'help'], { encoding: 'utf8' })
      .split('\n')
      .filter((line) => /^ {2}[a-z]/.test(line))
      .flatMap((line) => [line.trim().split(/[ <[]/)[0], ...[...line.matchAll(/ \/ ([a-z]+) /g)].map((m) => m[1])]),
  );

  it('the helper lists its commands', () => {
    expect([...commands]).toEqual(expect.arrayContaining(['launch', 'doctor', 'stop', 'open', 'step', 'state', 'keyup']));
  });

  const SECTIONS = ['Sub-features', 'How to get to it (user POV)', 'Driving it with court.mjs', 'Gotchas'];
  it.each(features)('%s', (file) => {
    const text = read(file);
    const lines = text.split('\n');
    expect(lines[0], 'it starts with an H1: the feature’s name').toMatch(/^# \S/);
    expect(lines[1], 'a blank line after the title').toBe('');
    expect(lines[2], 'then one paragraph that says what the player sees').toMatch(/^[A-Z]/);
    expect(
      lines.filter((l) => l.startsWith('## ')).map((l) => l.slice(3)),
      `exactly these four H2 sections, in this order: ${SECTIONS.join(' | ')}`,
    ).toEqual(SECTIONS);
    const [ids, , driving] = text.split(/^## .*$/m).slice(1);
    expect(
      ids
        .trim()
        .split('\n')
        .every((l) => /^- `[a-z0-9-]+` \S/.test(l)),
      'Sub-features: one line each, "- `short-id` what it does"',
    ).toBe(true);
    expect(driving.trim(), '"Driving it with court.mjs" starts with "Preconditions:"').toMatch(/^Preconditions:/);
    const unknown = [...text.matchAll(/`court ([a-z]+)/g)].map((m) => m[1]).filter((c) => !commands.has(c));
    expect([...new Set(unknown)], '`court <command>`: a command the helper does not have (court.mjs help lists them)').toEqual([]);
    const name = path.basename(file);
    expect(index, `features/README.md links to it under "Features": [..](./${name})`).toContain(`(./${name})`);
  });

  it('the index names no feature file that is not there', () => {
    const linked = [...index.matchAll(/\]\(\.\/([a-z-]+\.md)\)/g)].map((m) => `${FEATURES}${m[1]}`);
    expect(linked.filter((f) => !features.includes(f))).toEqual([]);
  });
});

describe('everything shipped is credited (CREDITS.md)', () => {
  const credits = read('CREDITS.md');

  it('an art, audio, model or font file has a line in CREDITS.md', () => {
    // docs/screenshots/ are frames of the game itself. Everything else is generated by code (docs/adr/0001).
    const asset = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp3|wav|ogg|flac|m4a|mp4|webm|glb|gltf|fbx|obj|bin|hdr|exr|ktx2|ttf|otf|woff2?)$/i;
    const uncredited = files.filter((f) => asset.test(f) && !f.startsWith('docs/screenshots/') && !credits.includes(f));
    expect(
      uncredited,
      'An asset is the owner’s call: ask first. It needs an MIT-compatible licence and a line in CREDITS.md that names the file, its source and its licence.',
    ).toEqual([]);
  });

  it('a library the game ships with has a line in CREDITS.md', () => {
    const libraries = credits.slice(credits.indexOf('## Libraries')).toLowerCase();
    const shipped = Object.keys(JSON.parse(read('package.json')).dependencies ?? {});
    const uncredited = shipped.filter((name) => !libraries.includes(name.toLowerCase().replace(/^@/, '')));
    expect(
      uncredited,
      'A new dependency is the owner’s call: ask first. It needs an MIT-compatible licence and a line under "Libraries" in CREDITS.md.',
    ).toEqual([]);
  });
});

describe('a link in the docs leads somewhere', () => {
  const docs = files.filter((f) => f.endsWith('.md'));
  /** a heading as GitHub turns it into an anchor */
  const slug = (heading: string): string =>
    heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replace(/ /g, '-');
  const anchors = (file: string): Set<string> =>
    new Set(
      read(file)
        .replace(/^```[\s\S]*?^```/gm, '')
        .split('\n')
        .filter((l) => /^#{1,6} /.test(l))
        .map((l) => slug(l.replace(/^#+ /, ''))),
    );

  it.each(docs)('%s', (file) => {
    const broken: string[] = [];
    const text = read(file).replace(/^```[\s\S]*?^```/gm, '');
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // https:, mailto:
      const [to, anchor] = target.split('#');
      const dest = to ? path.posix.normalize(path.posix.join(path.posix.dirname(file), to)) : file;
      if (!fs.existsSync(path.join(root, dest))) broken.push(`${target}: there is no ${dest}`);
      else if (anchor && dest.endsWith('.md') && !anchors(dest).has(anchor)) broken.push(`${target}: ${dest} has no heading "#${anchor}"`);
    }
    expect(broken, 'Point the link at what replaced its target, or take it out with the sentence that needed it.').toEqual([]);
  });
});

describe('the tests that may still cast to `any` (eslint.config.js)', () => {
  it('each file on the list still has one: take a file out of the list when its last cast goes', () => {
    const list = /files: \[([^\]]+)\],\s*rules: \{ '@typescript-eslint\/no-explicit-any': 'off' \}/.exec(read('eslint.config.js'));
    const exempt = [...(list?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(exempt.length, 'eslint.config.js lists the test files that may use `any`').toBeGreaterThan(0);
    expect(exempt.filter((file) => !/\bas any\b|: any\b|<any>/.test(read(file)))).toEqual([]);
  });
});
