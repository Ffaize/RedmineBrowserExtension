/**
 * Мінімальний клієнт GitLab REST API v4: лише пошук відкритих merge requests.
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

  /** Відкриті MR у межах scope, де в гілці або заголовку є номер задачі. */
  async openMergeRequests(scope: GitLabScope, issueId: number): Promise<MergeRequest[]> {
    const q = new URLSearchParams({ state: 'opened', scope, per_page: '100', search: String(issueId), in: 'title' });
    const [byTitle, recent] = await Promise.all([
      this.get<MergeRequest[]>(`/merge_requests?${q}`),
      // Пошук GitLab не дивиться в назву гілки — додатково беремо останні відкриті й фільтруємо самі
      this.get<MergeRequest[]>(`/merge_requests?${new URLSearchParams({ state: 'opened', scope, per_page: '100' })}`),
    ]);
    const seen = new Set<string>();
    return [...byTitle, ...recent].filter((mr) => {
      if (seen.has(mr.web_url) || !mrMatchesIssue(mr, issueId)) return false;
      seen.add(mr.web_url);
      return true;
    });
  }
}

/** Номер задачі окремим числом у гілці (`feature/58666-x`) або заголовку (`Feature #58666 - ...`). */
export function mrMatchesIssue(mr: Pick<MergeRequest, 'title' | 'source_branch'>, issueId: number): boolean {
  const re = new RegExp(`(^|\\D)${issueId}(\\D|$)`);
  return re.test(mr.source_branch) || re.test(mr.title);
}
