// Stream this reader with the inventory. No package manager, network query,
// install or filesystem timestamps. Only a commit time leaves the machine.
import { execFileSync as packageExec } from 'node:child_process';

const dependencyRecords = [
  [['package-lock.json','npm-shrinkwrap.json','pnpm-lock.yaml','yarn.lock','bun.lock','bun.lockb'],['package.json']],
  [['Package.resolved'],['Package.swift']],
  [['Podfile.lock'],['Podfile']],
  [['deno.lock'],['deno.json','deno.jsonc']],
  [['uv.lock','poetry.lock','Pipfile.lock'],['pyproject.toml','Pipfile']],
  [['Cargo.lock'],['Cargo.toml']],
  [['go.sum'],['go.mod']],
  [['Gemfile.lock'],['Gemfile']],
  [['composer.lock'],['composer.json']],
  [['pubspec.lock'],['pubspec.yaml']],
  [['gradle.lockfile','libs.versions.toml'],['build.gradle','build.gradle.kts']],
];

// A root lockfile can cover a whole workspace. Ignore package.json version
// bumps and script edits when the package manager tracks a lockfile.
export function packagePaths(paths) {
  const files = paths.filter(path => !/(^|\/)(node_modules|vendor|Pods|\.build)\//i.test(path));
  const records = new Map();
  for (const path of files) {
    const name = path.split('/').at(-1);
    if (!records.has(name)) records.set(name,[]);
    records.get(name).push(path);
  }
  const matching = names => names.flatMap(name => records.get(name) || []);
  const selected = files.filter(path => /(^|\/)requirements([.-][\w-]+)?\.txt$/i.test(path));
  for (const [locks,manifests] of dependencyRecords) {
    const locked = matching(locks);
    selected.push(...(locked.length ? locked : matching(manifests)));
  }
  return selected;
}

export function packageTime(git, deadline = Date.now()+1500) {
  function read(args) {
    const timeout = Math.min(1200, deadline - Date.now());
    if (timeout <= 0) throw new Error('Package history budget reached');
    return packageExec('git', ['--no-pager','--no-optional-locks','--no-replace-objects',
      '--literal-pathspecs','--git-dir='+git,'-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',...args], {
      encoding:'utf8',timeout,maxBuffer:8*1024*1024,stdio:['ignore','pipe','ignore'],
      env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0'},
    });
  }
  try {
    const paths = packagePaths(read(['ls-tree','-rz','--name-only','HEAD']).split('\0'));
    if (!paths.length) return 0;
    const seconds = Number(read(['log','-1','--no-ext-diff','--no-textconv','--format=%ct','HEAD','--',...paths]));
    return Number.isSafeInteger(seconds) && seconds > 0 ? seconds * 1000 : 0;
  } catch {
    // An unborn, unavailable or very large repository must not block counts.
    return 0;
  }
}
