/**
 * Типізований клієнт Redmine REST API.
 * Не залежить від browser API — fetch передається ззовні (для тестів).
 */
import type {
  ActivitiesResponse, Activity, CurrentUserResponse, IdName, Issue, IssueResponse, IssueStatus, IssueStatusesResponse,
  IssuesResponse, IssueUpdate, MembershipsResponse, PrioritiesResponse, ProjectResponse,
  RedmineErrorsResponse, RedmineUser, RedmineVersion, TimeEntriesResponse, TimeEntry, TimeEntryCreate,
  TimeEntryCreateResponse, TimeEntryUpdate, Tracker, TrackersResponse, VersionsResponse,
} from '../types/redmine';
import type { ISODate } from './dates';
import { tr } from './i18n';

export type RedmineErrorKind =
  | 'notConfigured' | 'auth' | 'forbidden' | 'notFound' | 'network' | 'validation' | 'http';

export class RedmineError extends Error {
  readonly kind: RedmineErrorKind;
  readonly status?: number;
  readonly details: string[];

  constructor(kind: RedmineErrorKind, message: string, status?: number, details: string[] = []) {
    super(message);
    this.name = 'RedmineError';
    this.kind = kind;
    this.status = status;
    this.details = details;
  }
}

export class NotConfiguredError extends RedmineError {
  constructor() {
    super('notConfigured', tr('Розширення не налаштовано: вкажіть адресу Redmine і API-ключ'));
  }
}

export class AuthError extends RedmineError {
  constructor() {
    super('auth', tr('Невірний API-ключ'), 401);
  }
}

export class ForbiddenError extends RedmineError {
  constructor() {
    super('forbidden', tr('Немає доступу або REST API вимкнено'), 403);
  }
}

export class NotFoundError extends RedmineError {
  constructor(what = tr('Ресурс')) {
    super('notFound', tr('{0} не знайдено (404)', what), 404);
  }
}

export class NetworkError extends RedmineError {
  constructor(cause?: string) {
    super('network', tr('Немає з\'єднання з Redmine{0}', cause ? `: ${cause}` : ''));
  }
}

export class ValidationError extends RedmineError {
  constructor(details: string[]) {
    super('validation', details.length ? details.join('; ') : tr('Redmine відхилив запис'), 422, details);
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof RedmineError) return e.message;
  if (e instanceof Error) return e.message;
  return tr('Невідома помилка');
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface IssueQuery {
  ids?: number[];
  /** Прямі дочірні цих задач */
  parentIds?: number[];
  /** Додати зв'язки (include=relations) */
  relations?: boolean;
  subjectContains?: string;
  trackerId?: number;
  projectId?: string;
  assignedToMe?: boolean;
  authorMe?: boolean;
  updatedFrom?: ISODate;
  /** true — будь-який статус */
  anyStatus?: boolean;
  limit?: number;
}

const PAGE = 100;

export class RedmineClient {
  private readonly base: string;
  private readonly apiKey: string;
  private readonly fetchFn: FetchFn;

  constructor(url: string, apiKey: string, fetchFn: FetchFn = (i, init) => fetch(i, init)) {
    if (!url || !apiKey) throw new NotConfiguredError();
    this.base = url.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.fetchFn = fetchFn;
  }

  issueUrl(id: number): string {
    return `${this.base}/issues/${id}`;
  }

  private async request<T>(method: string, path: string, body?: unknown, notFoundWhat?: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base}${path}`, {
        method,
        headers: {
          'X-Redmine-API-Key': this.apiKey,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'omit',
        cache: 'no-store',
      });
    } catch (e) {
      throw new NetworkError(e instanceof Error ? e.message : undefined);
    }
    if (res.status === 401) throw new AuthError();
    if (res.status === 403) throw new ForbiddenError();
    if (res.status === 404) throw new NotFoundError(notFoundWhat);
    if (res.status === 422) {
      let details: string[] = [];
      try {
        const data = (await res.json()) as Partial<RedmineErrorsResponse>;
        if (Array.isArray(data.errors)) details = data.errors.map(String);
      } catch {
        /* порожня відповідь */
      }
      throw new ValidationError(details);
    }
    if (!res.ok) throw new RedmineError('http', tr('Помилка Redmine: HTTP {0}', res.status), res.status);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (text.trim() === '') return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new RedmineError('http', tr('Redmine повернув не JSON — перевірте адресу'));
    }
  }

  async currentUser(): Promise<RedmineUser> {
    const r = await this.request<CurrentUserResponse>('GET', '/users/current.json');
    return r.user;
  }

  /** Усі свої записи за період з пагінацією по total_count. */
  async timeEntries(from: ISODate, to: ISODate): Promise<TimeEntry[]> {
    const out: TimeEntry[] = [];
    let offset = 0;
    for (;;) {
      const q = new URLSearchParams({
        user_id: 'me', from, to, limit: String(PAGE), offset: String(offset),
      });
      const r = await this.request<TimeEntriesResponse>('GET', `/time_entries.json?${q}`);
      out.push(...r.time_entries);
      offset += r.time_entries.length;
      if (r.time_entries.length === 0 || offset >= r.total_count) break;
    }
    return out;
  }

  async createTimeEntry(entry: TimeEntryCreate): Promise<TimeEntry> {
    const r = await this.request<TimeEntryCreateResponse>('POST', '/time_entries.json', { time_entry: entry });
    return r.time_entry;
  }

  async updateTimeEntry(id: number, patch: TimeEntryUpdate): Promise<void> {
    await this.request<undefined>('PUT', `/time_entries/${id}.json`, { time_entry: patch }, tr('Запис'));
  }

  async deleteTimeEntry(id: number): Promise<void> {
    await this.request<undefined>('DELETE', `/time_entries/${id}.json`, undefined, tr('Запис'));
  }

  async activities(): Promise<Activity[]> {
    const r = await this.request<ActivitiesResponse>('GET', '/enumerations/time_entry_activities.json');
    return r.time_entry_activities.filter((a) => a.active !== false);
  }

  async trackers(): Promise<Tracker[]> {
    const r = await this.request<TrackersResponse>('GET', '/trackers.json');
    return r.trackers;
  }

  /** allowedStatuses — додати переходи, дозволені воркфлоу (Redmine 5+; старіші поле просто не віддають). */
  async issue(id: number, allowedStatuses = false): Promise<Issue> {
    const q = allowedStatuses ? '?include=allowed_statuses' : '';
    const r = await this.request<IssueResponse>('GET', `/issues/${id}.json${q}`, undefined, tr('Задачу #{0}', id));
    return r.issue;
  }

  /** Задача з історією змін і коментарів. */
  async issueHistory(id: number): Promise<Issue> {
    const r = await this.request<IssueResponse>('GET', `/issues/${id}.json?include=journals`, undefined, tr('Задачу #{0}', id));
    return r.issue;
  }

  /** Кастомні поля задач, увімкнені в проєкті (доступно без прав адміна). */
  async projectCustomFields(projectId: number): Promise<IdName[]> {
    const r = await this.request<ProjectResponse>('GET', `/projects/${projectId}.json?include=issue_custom_fields`, undefined, tr('Проєкт'));
    return r.project.issue_custom_fields ?? [];
  }

  async issues(query: IssueQuery): Promise<Issue[]> {
    return (await this.issuesPage(query, 0)).issues;
  }

  /** Те саме, але всі сторінки. */
  async allIssues(query: IssueQuery): Promise<Issue[]> {
    const out: Issue[] = [];
    for (;;) {
      const r = await this.issuesPage({ ...query, limit: PAGE }, out.length);
      out.push(...r.issues);
      if (r.issues.length === 0 || out.length >= r.total_count) return out;
    }
  }

  private issuesPage(query: IssueQuery, offset: number): Promise<IssuesResponse> {
    const q = new URLSearchParams();
    q.set('limit', String(Math.min(query.limit ?? 25, PAGE)));
    q.set('sort', 'updated_on:desc');
    if (query.anyStatus !== false) q.set('status_id', '*');
    if (offset > 0) q.set('offset', String(offset));
    if (query.ids?.length) q.set('issue_id', query.ids.join(','));
    if (query.parentIds?.length) q.set('parent_id', query.parentIds.join(','));
    if (query.relations) q.set('include', 'relations');
    if (query.subjectContains) q.set('subject', `~${query.subjectContains}`);
    if (query.trackerId) q.set('tracker_id', String(query.trackerId));
    if (query.projectId) q.set('project_id', query.projectId);
    if (query.assignedToMe) q.set('assigned_to_id', 'me');
    if (query.authorMe) q.set('author_id', 'me');
    if (query.updatedFrom) q.set('updated_on', `>=${query.updatedFrom}`);
    return this.request<IssuesResponse>('GET', `/issues.json?${q}`);
  }

  /** Усі відкриті задачі, призначені на мене, з пагінацією. */
  async myOpenIssues(): Promise<Issue[]> {
    const out: Issue[] = [];
    let offset = 0;
    for (;;) {
      const q = new URLSearchParams({
        assigned_to_id: 'me', status_id: 'open', sort: 'updated_on:desc', limit: String(PAGE), offset: String(offset),
      });
      const r = await this.request<IssuesResponse>('GET', `/issues.json?${q}`);
      out.push(...r.issues);
      offset += r.issues.length;
      if (r.issues.length === 0 || offset >= r.total_count) break;
    }
    return out;
  }

  async updateIssue(id: number, update: IssueUpdate): Promise<void> {
    await this.request<undefined>('PUT', `/issues/${id}.json`, { issue: update }, tr('Задачу #{0}', id));
  }

  async issueStatuses(): Promise<IssueStatus[]> {
    const r = await this.request<IssueStatusesResponse>('GET', '/issue_statuses.json');
    return r.issue_statuses;
  }

  async priorities(): Promise<IdName[]> {
    const r = await this.request<PrioritiesResponse>('GET', '/enumerations/issue_priorities.json');
    return r.issue_priorities;
  }

  /** Учасники проєкту (лише користувачі, без груп). */
  async projectMembers(projectId: number | string): Promise<IdName[]> {
    const out: IdName[] = [];
    let offset = 0;
    for (;;) {
      const q = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      const r = await this.request<MembershipsResponse>(
        'GET', `/projects/${encodeURIComponent(String(projectId))}/memberships.json?${q}`, undefined, tr('Проєкт'),
      );
      for (const m of r.memberships) if (m.user) out.push(m.user);
      offset += r.memberships.length;
      if (r.memberships.length === 0 || offset >= r.total_count) break;
    }
    return out;
  }

  async projectVersions(projectId: string): Promise<RedmineVersion[]> {
    const r = await this.request<VersionsResponse>(
      'GET', `/projects/${encodeURIComponent(projectId)}/versions.json`, undefined, tr('Проєкт'),
    );
    return r.versions;
  }
}
