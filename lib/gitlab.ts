/**
 * Мінімальний клієнт GitLab REST API v4: пошук merge requests, коментарі, мої події.
 * fetch передається ззовні (для тестів).
 */
import { RedmineError, type FetchFn } from './redmine';
import { tr } from './i18n';

export type GitLabScope = 'created_by_me' | 'assigned_to_me' | 'all';

export interface GitLabSettings {
  /** Нормалізований URL без кінцевого `/`, напр. https://gitlab.example.com */
  url: string;
  /** Personal access token (read_api) */
  token: string;
  /** Чиї MR шукати */
  scope: GitLabScope;
}

export interface MergeRequest {
  iid: number;
  title: string;
  source_branch: string;
  web_url: string;
  /** opened | merged | closed | locked */
  state: string;
  project_id: number;
  /** Кількість коментарів людей (без системних) */
  user_notes_count: number;
}

/** Які MR підставляються в «посилання на MR». */
const LINKED_STATES = ['opened', 'merged'];

/** Коментар у MR (`/projects/:id/merge_requests/:iid/notes`). */
export interface MrNote {
  id: number;
  created_at: string;
  system: boolean;
  author: { username: string };
  resolvable?: boolean;
  resolved?: boolean;
}

export class GitLabError extends RedmineError {}

export function isGitLabConfigured(g: GitLabSettings): boolean {
  return g.url !== '' && g.token !== '';
}

export class GitLabClient {
  private readonly base: string;

  constructor(url: string, private readonly token: string, private readonly fetchFn: FetchFn = (i, init) => fetch(i, init)) {
    if (!url || !token) throw new GitLabError('notConfigured', tr('GitLab не налаштовано: вкажіть адресу і токен у налаштуваннях тасок'));
    this.base = url.replace(/\/+$/, '');
  }

  private async get<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base}/api/v4${path}`, {
        method: 'GET',
        headers: { 'PRIVATE-TOKEN': this.token, Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
      });
    } catch (e) {
      throw new GitLabError('network', tr('Немає з\'єднання з GitLab{0}', e instanceof Error ? `: ${e.message}` : ''));
    }
    if (res.status === 401) throw new GitLabError('auth', tr('GitLab: невірний токен'), 401);
    if (res.status === 403) throw new GitLabError('forbidden', tr('GitLab: токену бракує прав (потрібен read_api)'), 403);
    if (!res.ok) throw new GitLabError('http', tr('Помилка GitLab: HTTP {0}', res.status), res.status);
    try {
      return (await res.json()) as T;
    } catch {
      throw new GitLabError('http', tr('GitLab повернув не JSON — перевірте адресу'));
    }
  }

  async currentUser(): Promise<{ username: string; name: string }> {
    return this.get('/user');
  }

  /** Останні відкриті MR у межах scope (до 100). */
  async allOpenMergeRequests(scope: GitLabScope): Promise<MergeRequest[]> {
    return this.get(`/merge_requests?${new URLSearchParams({ state: 'opened', scope, per_page: '100' })}`);
  }

  /** Мої події після дати (`after` — не включно, YYYY-MM-DD), до 100 останніх. */
  async myEvents(after: string): Promise<GitLabEvent[]> {
    return this.get(`/events?${new URLSearchParams({ after, per_page: '100' })}`);
  }

  /** Мої MR (будь-який стан), оновлені після моменту (ISO). */
  async myMergeRequestsUpdatedAfter(updatedAfter: string): Promise<MergeRequest[]> {
    return this.get(`/merge_requests?${new URLSearchParams({ scope: 'created_by_me', state: 'all', updated_after: updatedAfter, per_page: '100' })}`);
  }

  /** Коментарі людей у MR (системні відкидаються), до 100 останніх. */
  async mergeRequestNotes(projectId: number, iid: number): Promise<MrNote[]> {
    const q = new URLSearchParams({ per_page: '100', sort: 'desc' });
    const list = await this.get<MrNote[]>(`/projects/${projectId}/merge_requests/${iid}/notes?${q}`);
    return list.filter((n) => !n.system);
  }

  /**
   * Відкриті й змерджені MR у межах scope, де в гілці або заголовку є номер задачі
   * (на рев’ю задача часто йде, коли MR уже змерджено). Закриті без мерджу — ні.
   */
  async issueMergeRequests(scope: GitLabScope, issueId: number): Promise<MergeRequest[]> {
    const q = new URLSearchParams({ state: 'all', scope, per_page: '100', search: String(issueId), in: 'title' });
    const [byTitle, recent] = await Promise.all([
      this.get<MergeRequest[]>(`/merge_requests?${q}`),
      // Пошук GitLab не дивиться в назву гілки — додатково беремо останні й фільтруємо самі
      this.get<MergeRequest[]>(`/merge_requests?${new URLSearchParams({ state: 'all', scope, per_page: '100' })}`),
    ]);
    const seen = new Set<string>();
    return [...byTitle, ...recent].filter((mr) => {
      if (seen.has(mr.web_url) || !LINKED_STATES.includes(mr.state) || !mrMatchesIssue(mr, issueId)) return false;
      seen.add(mr.web_url);
      return true;
    });
  }
}

/** Подія користувача (`/events`): push, коментар, апрув тощо. */
export interface GitLabEvent {
  action_name: string;
  created_at: string;
  target_type: string | null;
  target_title: string | null;
  push_data?: { ref: string | null; commit_title: string | null } | null;
}

/** Номери задач `#58666` у тексті (від 3 цифр). */
export function issueIdsInText(text: string | null | undefined): number[] {
  return [...(text ?? '').matchAll(/#(\d{3,})\b/g)].map((m) => Number(m[1]));
}

/** Номер задачі окремим сегментом у назві гілки: `feature/58666-fix`, `58666_x`. */
export function issueIdsInBranch(ref: string | null | undefined): number[] {
  return [...(ref ?? '').matchAll(/(?:^|[/_-])(\d{3,})(?=$|[/_-])/g)].map((m) => Number(m[1]));
}

/**
 * Задачі, над якими працював: мої push (гілка + заголовок коміту), мої дії в MR
 * (коментарі, апруви, відкриття — за заголовком MR) і мої MR, оновлені за день. Без дублів, у порядку появи.
 */
export function workedIssueIds(events: readonly GitLabEvent[], mrs: readonly Pick<MergeRequest, 'title' | 'source_branch'>[]): number[] {
  const ids: number[] = [];
  for (const e of events) {
    if (e.push_data) ids.push(...issueIdsInBranch(e.push_data.ref), ...issueIdsInText(e.push_data.commit_title));
    ids.push(...issueIdsInText(e.target_title));
  }
  for (const mr of mrs) ids.push(...issueIdsInText(mr.title), ...issueIdsInBranch(mr.source_branch));
  return [...new Set(ids)];
}

/** Номер задачі окремим числом у гілці (`feature/58666-x`) або заголовку (`Feature #58666 - ...`). */
export function mrMatchesIssue(mr: Pick<MergeRequest, 'title' | 'source_branch'>, issueId: number): boolean {
  const re = new RegExp(`(^|\\D)${issueId}(\\D|$)`);
  return re.test(mr.source_branch) || re.test(mr.title);
}
