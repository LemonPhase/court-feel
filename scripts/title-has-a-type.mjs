// A pull request's title starts with its type, and so does the subject of each of its commits:
// `node scripts/title-has-a-type.mjs [--title "<title>"] [--base <branch>]`.
//
// CI runs this on every pull request (docs/verification.md). The checks that treat one kind of
// change differently from another read the kind off the title: a feat or a fix brings a check
// (scripts/brings-a-check.mjs), and every other type has to play like the branch it goes into
// (scripts/same-play-as-base.mjs). A title with no type would be asked nothing by the first and
// held to the wrong thing by the second, so it fails here, with the command that retitles it.
// The rule and its message are in scripts/pull-request.rule.mjs. Exit code 1 when it fails.
import { commitSubjects, fails, flag, pullRequest } from './pull-request.mjs';
import { commitsTitled, titled } from './pull-request.rule.mjs';

const args = process.argv.slice(2);
const base = flag(args, '--base') ?? 'origin/main';
const pr = await pullRequest({ title: flag(args, '--title') });
if (!pr) {
  console.error('This branch has no pull request to read a title from. Give one: node scripts/title-has-a-type.mjs --title "<title>"');
  process.exit(2);
}

console.log("A pull request's title starts with its type (docs/verification.md).");
console.log(`  the pull request: ${pr.title}   (${pr.from})`);
const { type, failures } = titled({ title: pr.title, number: pr.number, runId: process.env.GITHUB_RUN_ID });
// Each commit is one concern, and its subject says which kind (AGENTS.md, Git). When the commits
// cannot be read (GitHub did not answer, or this is not a checkout with the base branch), the
// title alone is judged: a check that cannot look does not fail.
const subjects = await commitSubjects({ number: pr.number, base });
if (subjects) {
  console.log(`  its commits: ${subjects.length}`);
  failures.push(...commitsTitled({ subjects, base }).failures);
} else console.log('  its commits could not be read: only the title is judged');
if (failures.length === 0) {
  console.log(`It is a \`${type}\`${subjects ? ', and every commit says its type' : ''}.`);
  process.exit(0);
}
fails("A pull request's title starts with its type", failures);
process.exit(1);
