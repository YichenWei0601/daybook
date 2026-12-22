import { execFile } from 'node:child_process';
import { appT } from '@daily/core';

function tr(lang: string | undefined, key: string, vars?: Record<string, string | number>): string {
  return appT(lang || 'en', key, vars);
}

export interface GitExecResult {
  ok: boolean;
  code: number | string;
  stdout: string;
  stderr: string;
}

export interface GitChange {
  path: string;
  status: string;
}

export interface GitState {
  isRepo: boolean;
  branch: string;
  remoteName: string;
  remoteUrl: string;
  upstream: string | null;
  hasIdentity: boolean;
  userName: string;
  userEmail: string;
  changes: GitChange[];
  changeCount: number;
  ahead: number;
  behind: number;
  hasCommits: boolean;
  lastCommit: { hash: string; subject: string; date: string } | null;
  pagesUrl: string | null;
  githubRepo: { owner: string; repo: string } | null;
}

export interface UploadResult {
  ok: boolean;
  code:
    | 'pushed'
    | 'clean'
    | 'no-remote'
    | 'no-identity'
    | 'commit-failed'
    | 'non-fast-forward'
    | 'pull-failed'
    | 'push-failed'
    | 'not-repo'
    | 'error';
  message: string;
  details?: string;
  committed?: boolean;
  pushed?: boolean;
  git?: GitState;
}

export interface SetupResult {
  ok: boolean;
  message: string;
  git?: GitState;
}

export function emptyGitState(): GitState {
  return {
    isRepo: false,
    branch: '',
    remoteName: '',
    remoteUrl: '',
    upstream: null,
    hasIdentity: false,
    userName: '',
    userEmail: '',
    changes: [],
    changeCount: 0,
    ahead: 0,
    behind: 0,
    hasCommits: false,
    lastCommit: null,
    pagesUrl: null,
    githubRepo: null,
  };
}

function git(cwd: string, args: string[], timeout = 30000): Promise<GitExecResult> {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      {
        cwd,
        timeout,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes',
          LC_ALL: 'C',
          LANG: 'C',
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          const code = typeof (error as NodeJS.ErrnoException).code === 'number'
            ? ((error as NodeJS.ErrnoException).code as unknown as number)
            : (error as NodeJS.ErrnoException).code || 1;
          const killed = (error as { killed?: boolean }).killed;
          const message = killed
            ? `${stderr || ''}\nThe operation timed out after ${Math.round(timeout / 1000)}s. Check your network or Git credentials and try again.`
            : stderr || error.message;
          resolve({ ok: false, code, stdout: String(stdout || ''), stderr: String(message || '') });
          return;
        }
        resolve({ ok: true, code: 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    );
  });
}

export function parseGitHubRemote(remoteUrl: string): { owner: string; repo: string } | null {
  const value = String(remoteUrl || '').trim();
  if (!value) return null;
  const match = /^(?:(?:https?|ssh|git):\/\/)?(?:[^@/\s]+@)?github\.com[:/]([^/\s]+)\/([^/\s]+?)\/?$/i.exec(
    value
  );
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  if (!owner || !repo) return null;
  return { owner, repo };
}

export function derivePagesUrl(remoteUrl: string): string | null {
  const gh = parseGitHubRemote(remoteUrl);
  if (!gh) return null;
  if (gh.repo.toLowerCase() === `${gh.owner.toLowerCase()}.github.io`) {
    return `https://${gh.owner}.github.io/`;
  }
  return `https://${gh.owner}.github.io/${gh.repo}/`;
}

function parsePorcelainStatus(output: string): GitChange[] {
  const changes: GitChange[] = [];
  for (const rawLine of output.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (!line || line.startsWith('## ')) continue;
    const status = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(' -> ')) filePath = filePath.split(' -> ').pop() || filePath;
    if (filePath.startsWith('"') && filePath.endsWith('"')) filePath = filePath.slice(1, -1);
    if (filePath) changes.push({ path: filePath, status: status.trim() || '?' });
  }
  return changes;
}

export async function getGitState(repoRoot: string): Promise<GitState> {
  const state = emptyGitState();
  if (!repoRoot) return state;

  const inside = await git(repoRoot, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout.trim() !== 'true') return state;
  state.isRepo = true;

  const [branchRes, remoteListRes, statusRes, nameRes, emailRes, headRes] = await Promise.all([
    git(repoRoot, ['symbolic-ref', '--short', 'HEAD']),
    git(repoRoot, ['remote']),
    git(repoRoot, ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '-uall']),
    git(repoRoot, ['config', '--get', 'user.name']),
    git(repoRoot, ['config', '--get', 'user.email']),
    git(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']),
  ]);

  if (branchRes.ok) {
    state.branch = branchRes.stdout.trim();
  } else {
    const fallback = await git(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
    state.branch = fallback.ok ? fallback.stdout.trim() : '';
  }

  const remotes = remoteListRes.ok
    ? remoteListRes.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  state.remoteName = remotes.includes('origin') ? 'origin' : remotes[0] || '';
  if (state.remoteName) {
    // Read the configured URL directly so git `insteadOf` rewrites do not hide it.
    const urlRes = await git(repoRoot, ['config', '--get', `remote.${state.remoteName}.url`]);
    if (urlRes.ok) state.remoteUrl = urlRes.stdout.trim();
  }
  state.githubRepo = parseGitHubRemote(state.remoteUrl);
  state.pagesUrl = derivePagesUrl(state.remoteUrl);

  state.userName = nameRes.ok ? nameRes.stdout.trim() : '';
  state.userEmail = emailRes.ok ? emailRes.stdout.trim() : '';
  state.hasIdentity = Boolean(state.userName && state.userEmail);

  state.changes = statusRes.ok ? parsePorcelainStatus(statusRes.stdout) : [];
  state.changeCount = state.changes.length;
  state.hasCommits = headRes.ok && Boolean(headRes.stdout.trim());

  if (state.hasCommits) {
    const upstreamRes = await git(repoRoot, [
      'rev-parse',
      '--abbrev-ref',
      '--symbolic-full-name',
      '@{u}',
    ]);
    if (upstreamRes.ok) {
      state.upstream = upstreamRes.stdout.trim();
      const counts = await git(repoRoot, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
      if (counts.ok) {
        const [ahead, behind] = counts.stdout.trim().split(/\s+/).map((n) => Number(n) || 0);
        state.ahead = ahead || 0;
        state.behind = behind || 0;
      }
    }
    const logRes = await git(repoRoot, ['log', '-1', '--format=%h%x00%s%x00%cI']);
    if (logRes.ok) {
      const [hash, subject, date] = logRes.stdout.replace(/\n$/, '').split('\0');
      if (hash) state.lastCommit = { hash, subject: subject || '', date: date || '' };
    }
  }

  return state;
}

export function validateSetupInput(
  input: {
    name?: string;
    email?: string;
    remoteUrl?: string;
  },
  lang: string = 'en'
): { ok: true; name: string; email: string; remoteUrl: string } | { ok: false; message: string } {
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim();
  const remoteUrl = String(input.remoteUrl || '').trim();
  if (!name) return { ok: false, message: tr(lang, 'git.validation.name') };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: tr(lang, 'git.validation.email') };
  }
  if (!parseGitHubRemote(remoteUrl)) {
    return {
      ok: false,
      message: tr(lang, 'git.validation.remote'),
    };
  }
  return { ok: true, name, email, remoteUrl };
}

export async function setupGit(
  repoRoot: string,
  input: { name?: string; email?: string; remoteUrl?: string },
  lang: string = 'en'
): Promise<SetupResult> {
  const validated = validateSetupInput(input, lang);
  if (!validated.ok) return { ok: false, message: validated.message };

  const inside = await git(repoRoot, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout.trim() !== 'true') {
    const init = await git(repoRoot, ['init', '-b', 'main']);
    if (!init.ok) {
      return {
        ok: false,
        message: tr(lang, 'git.setup.initFailed', { details: init.stderr || init.stdout }),
      };
    }
  }

  const setName = await git(repoRoot, ['config', '--local', 'user.name', validated.name]);
  if (!setName.ok) {
    return { ok: false, message: tr(lang, 'git.setup.nameFailed', { details: setName.stderr }) };
  }
  const setEmail = await git(repoRoot, ['config', '--local', 'user.email', validated.email]);
  if (!setEmail.ok) {
    return { ok: false, message: tr(lang, 'git.setup.emailFailed', { details: setEmail.stderr }) };
  }

  const currentRemote = await git(repoRoot, ['remote', 'get-url', 'origin']);
  const remoteResult = currentRemote.ok
    ? await git(repoRoot, ['remote', 'set-url', 'origin', validated.remoteUrl])
    : await git(repoRoot, ['remote', 'add', 'origin', validated.remoteUrl]);
  if (!remoteResult.ok) {
    return {
      ok: false,
      message: tr(lang, 'git.setup.remoteFailed', { details: remoteResult.stderr || remoteResult.stdout }),
    };
  }

  const currentBranch = await git(repoRoot, ['symbolic-ref', '--short', 'HEAD']);
  const hasCommits = await git(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (!hasCommits.ok && (!currentBranch.ok || currentBranch.stdout.trim() !== 'main')) {
    await git(repoRoot, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  }

  return { ok: true, message: tr(lang, 'git.setup.saved'), git: await getGitState(repoRoot) };
}

function localDateString(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function buildCommitMessage(repoRoot: string, isFirstCommit: boolean): Promise<string> {
  if (isFirstCommit) return 'Journal: initialize Daybook site and entries';
  const diff = await git(repoRoot, ['-c', 'core.quotePath=false', 'diff', '--cached', '--name-status']);
  if (!diff.ok) return `Journal: update ${localDateString()}`;
  const lines = diff.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const postChanges: { status: string; slug: string }[] = [];
  for (const line of lines) {
    const parts = line.split('\t');
    const status = (parts[0] || '').charAt(0).toUpperCase();
    const rawPath = parts[parts.length - 1] || '';
    const match = /^content\/posts\/(.+)\.md$/.exec(rawPath);
    if (match) postChanges.push({ status, slug: match[1] });
  }
  if (!postChanges.length) return `Journal: update site content ${localDateString()}`;

  const dates = [
    ...new Set(
      postChanges
        .map((item) => (/^\d{4}-\d{2}-\d{2}/.exec(item.slug) || [])[0])
        .filter(Boolean) as string[]
    ),
  ].sort((a, b) => b.localeCompare(a));
  const allAdded = postChanges.every((item) => item.status === 'A');
  const allDeleted = postChanges.every((item) => item.status === 'D');
  const verb = allAdded ? 'add' : allDeleted ? 'delete' : 'update';
  if (dates.length === 1 && postChanges.length === 1) return `Journal: ${verb} ${dates[0]}`;
  if (dates.length === 1) return `Journal: ${verb} ${dates[0]} (${postChanges.length} entries)`;
  if (dates.length > 1) return `Journal: ${verb} ${dates[0]} and ${postChanges.length - 1} more`;
  return `Journal: ${verb} ${postChanges[0].slug}`;
}

function summarizeFailure(output: string): string {
  const lines = output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(-8).join('\n') || output.trim();
}

export async function uploadChanges(
  repoRoot: string,
  options: { pullRebase?: boolean; lang?: string } = {}
): Promise<UploadResult> {
  const lang = options.lang || 'en';
  const initial = await getGitState(repoRoot);
  if (!initial.isRepo) {
    return { ok: false, code: 'not-repo', message: tr(lang, 'git.upload.notRepo'), git: initial };
  }
  if (!initial.remoteUrl) {
    return {
      ok: false,
      code: 'no-remote',
      message: tr(lang, 'git.upload.noRemote'),
      git: initial,
    };
  }
  if (!initial.hasIdentity) {
    return {
      ok: false,
      code: 'no-identity',
      message: tr(lang, 'git.upload.noIdentity'),
      git: initial,
    };
  }

  // Before the first commit, publish the whole project (site + workflow + content).
  // Afterwards, the upload button only stages the user's journal content.
  const addArgs = initial.hasCommits ? ['add', '-A', '--', 'content'] : ['add', '-A'];
  const add = await git(repoRoot, addArgs, 30000);
  if (!add.ok) {
    return {
      ok: false,
      code: 'error',
      message: tr(lang, 'git.upload.stageFailed'),
      details: summarizeFailure(add.stderr || add.stdout),
      git: await getGitState(repoRoot),
    };
  }

  const hasStaged = await git(repoRoot, ['diff', '--cached', '--quiet']);
  let committed = false;
  if (!hasStaged.ok) {
    const message = await buildCommitMessage(repoRoot, !initial.hasCommits);
    const commit = await git(repoRoot, ['commit', '-m', message], 30000);
    if (!commit.ok) {
      return {
        ok: false,
        code: 'commit-failed',
        message: tr(lang, 'git.upload.commitFailed'),
        details: summarizeFailure(`${commit.stderr}\n${commit.stdout}`),
        git: await getGitState(repoRoot),
      };
    }
    committed = true;
  }

  let state = await getGitState(repoRoot);
  if (!committed && state.ahead === 0 && !(state.behind > 0)) {
    return { ok: true, code: 'clean', message: tr(lang, 'git.upload.clean'), git: state };
  }

  const remote = initial.remoteName || 'origin';
  const pushArgs = state.upstream ? ['push'] : ['push', '-u', remote, 'HEAD'];
  let push = await git(repoRoot, pushArgs, 90000);

  if (!push.ok && options.pullRebase) {
    const pull = await git(repoRoot, ['pull', '--rebase', '--autostash', remote, state.branch], 90000);
    if (!pull.ok) {
      await git(repoRoot, ['rebase', '--abort'], 15000);
      return {
        ok: false,
        code: 'pull-failed',
        message: tr(lang, 'git.upload.pullFailed'),
        details: summarizeFailure(`${pull.stderr}\n${pull.stdout}`),
        committed,
        git: await getGitState(repoRoot),
      };
    }
    state = await getGitState(repoRoot);
    push = await git(repoRoot, state.upstream ? ['push'] : pushArgs, 90000);
  }

  if (!push.ok) {
    const output = `${push.stderr}\n${push.stdout}`;
    const isNonFastForward = /\[rejected\]|non-fast-forward|fetch first|failed to push some refs/i.test(output);
    return {
      ok: false,
      code: isNonFastForward ? 'non-fast-forward' : 'push-failed',
      message: isNonFastForward
        ? tr(lang, 'git.upload.nonFastForward')
        : tr(lang, 'git.upload.pushFailed'),
      details: summarizeFailure(output),
      committed,
      git: await getGitState(repoRoot),
    };
  }

  return {
    ok: true,
    code: 'pushed',
    message: committed ? tr(lang, 'git.upload.committedAndPushed') : tr(lang, 'git.upload.pushed'),
    committed,
    pushed: true,
    git: await getGitState(repoRoot),
  };
}
